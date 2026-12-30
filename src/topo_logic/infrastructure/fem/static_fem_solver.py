"""Concrete FemSolverPort implementation for multi-loadcase 3D linear static FEM."""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import scipy.sparse as sp
from numpy.typing import NDArray

from topo_logic import __version__
from topo_logic.application.ports.execution import CancellationToken
from topo_logic.domain.exceptions import JobCancelledError, UnderconstrainedModelError
from topo_logic.domain.geometry import ElementType
from topo_logic.domain.results import (
    FemResultSummary,
    LoadCaseFemSummary,
    PreFlightReport,
    SolverTelemetry,
)
from topo_logic.domain.study import FemStudyConfig
from topo_logic.domain.units import UnitSystem
from topo_logic.infrastructure.fem.boundary_conditions import (
    assemble_load_vector,
    build_rigid_body_basis,
    extract_dirichlet_dofs,
    project_out_rigid_body_modes,
    resolve_regions,
    resolve_section_band_dirichlet,
)
from topo_logic.infrastructure.fem.diagnostics import (
    detect_rigid_body_mechanisms,
    run_preflight_diagnostics,
)
from topo_logic.infrastructure.fem.elasticity import (
    assemble_global_stiffness,
    constitutive_matrix_for_material,
)
from topo_logic.infrastructure.fem.linear_solvers import solve_reduced_systems_with_stats
from topo_logic.infrastructure.fem.postprocess import (
    compute_equilibrium_check,
    compute_scientific_stress_strain_fields,
    pack_fem_fields_bundle,
    recover_nodal_stresses,
    recover_unaveraged_peak_von_mises,
    summarize_field,
)
from topo_logic.infrastructure.fem.reactions import recover_reactions_and_equilibrium
from topo_logic.infrastructure.mesh.volume_mesh import deserialize_volume_mesh


class StaticFemSolver:
    """Multi-loadcase 3D linear static elasticity solver implementing FemSolverPort."""

    def run_preflight(
        self,
        *,
        mesh_payload: bytes,
        study: FemStudyConfig,
    ) -> PreFlightReport:
        """Run pre-flight reliability, quality, and rigid-body mechanism diagnostics."""
        mesh = deserialize_volume_mesh(mesh_payload)
        return run_preflight_diagnostics(mesh, study)

    def run_static_analysis(
        self,
        *,
        job_id: str,
        mesh_payload: bytes,
        study: FemStudyConfig,
        cancellation_token: CancellationToken,
        on_progress: Callable[[float, str], None] | None = None,
    ) -> tuple[FemResultSummary, bytes]:
        if cancellation_token.is_cancelled():
            raise JobCancelledError("FEM job cancelled before assembly.")

        mesh = deserialize_volume_mesh(mesh_payload)
        if on_progress is not None:
            on_progress(0.25, "Resolving boundary conditions and loads...")
        resolved_regions = resolve_regions(mesh, study.regions)
        has_band_clamp = bool(study.section_band and study.section_band.fix_lower_cap)
        fixed_dofs, prescribed_vals = extract_dirichlet_dofs(
            mesh,
            resolved_regions,
            study.supports,
            allow_underconstrained=has_band_clamp or study.soft_springs,
            regions=study.regions,
        )
        fixed_dofs, prescribed_vals = resolve_section_band_dirichlet(
            mesh, study.section_band, fixed_dofs, prescribed_vals
        )

        ndof = 3 * len(mesh.nodes)
        fixed_mask = np.zeros(ndof, dtype=bool)
        fixed_mask[fixed_dofs] = True
        free_dofs = np.flatnonzero(~fixed_mask).astype(np.int32)
        apply_soft_springs = bool(study.soft_springs and len(fixed_dofs) < 6)
        if not study.soft_springs:
            n_comp, free_modes, _ = detect_rigid_body_mechanisms(mesh, fixed_dofs)
            if n_comp > 1:
                raise UnderconstrainedModelError(
                    f"Model contains {n_comp} disconnected components (floating islands)."
                )
            if free_modes > 0:
                raise UnderconstrainedModelError(
                    f"Model is underconstrained: detected {free_modes} unrestrained rigid-body "
                    "mode(s) (e.g. collinear supports or free mechanism)."
                )
        q_basis = build_rigid_body_basis(mesh.nodes) if apply_soft_springs else None

        element_scale: NDArray[np.float64] | None = None
        if study.section_band is not None and (
            study.section_band.rigid_upper_cap or study.section_band.rigid_lower_cap
        ):
            ax = {"X": 0, "Y": 1, "Z": 2}[study.section_band.axis.value]
            elem_centers = mesh.nodes[mesh.elements].mean(axis=1)
            element_scale = np.ones(len(mesh.elements), dtype=np.float64)
            if study.section_band.rigid_upper_cap:
                element_scale[elem_centers[:, ax] >= study.section_band.plane2_coord] = (
                    study.section_band.rigid_stiffness_factor
                )
            if study.section_band.rigid_lower_cap:
                element_scale[elem_centers[:, ax] <= study.section_band.plane1_coord] = (
                    study.section_band.rigid_stiffness_factor
                )

        element_d_matrices: NDArray[np.float64] | None = None
        if study.region_materials:
            base_d = constitutive_matrix_for_material(study.material)
            element_d_matrices = np.repeat(base_d[None, :, :], len(mesh.elements), axis=0)
            for rm in study.region_materials:
                reg = resolved_regions.get(rm.region_id)
                if reg is None or len(reg.node_indices) == 0:
                    continue
                node_mask = np.zeros(len(mesh.nodes), dtype=bool)
                node_mask[reg.node_indices] = True
                elem_mask = np.any(node_mask[mesh.elements], axis=1)
                if np.any(elem_mask):
                    element_d_matrices[elem_mask] = constitutive_matrix_for_material(rm.material)

        if on_progress is not None:
            on_progress(0.40, "Assembling global stiffness matrix K...")
        k_global = assemble_global_stiffness(
            mesh,
            study.material,
            element_scale=element_scale,
            h8_formulation=study.h8_formulation,
            element_d_matrices=element_d_matrices,
        )
        k_ff = k_global[free_dofs, :][:, free_dofs].tocsc()
        k_fc = k_global[free_dofs, :][:, fixed_dofs].tocsc()

        if apply_soft_springs:
            diag_k = np.asarray(k_ff.diagonal(), dtype=np.float64)
            pos_diag = diag_k[diag_k > 0.0]
            k_soft = max(1e-12, 1e-6 * float(np.mean(pos_diag))) if len(pos_diag) > 0 else 1e-6
            k_ff_solve = (
                k_ff + sp.diags(np.full(len(free_dofs), k_soft, dtype=np.float64), format="csc")
            ).tocsc()
        else:
            k_ff_solve = k_ff

        has_nonzero_prescribed = bool(np.any(prescribed_vals != 0.0))
        k_fc_uc = (
            np.asarray(k_fc @ prescribed_vals, dtype=np.float64)
            if has_nonzero_prescribed
            else np.zeros(len(free_dofs), dtype=np.float64)
        )

        f_ext_list: list[NDArray[np.float64]] = []
        rhs_list: list[NDArray[np.float64]] = []
        for load_case in study.load_cases:
            if cancellation_token.is_cancelled():
                raise JobCancelledError("FEM job cancelled during load assembly.")
            f_ext = assemble_load_vector(
                mesh, resolved_regions, load_case, material=study.material
            )
            if q_basis is not None:
                f_ext = project_out_rigid_body_modes(f_ext, q_basis)
            f_ext_list.append(f_ext)
            rhs_list.append(f_ext[free_dofs] - k_fc_uc)

        if cancellation_token.is_cancelled():
            raise JobCancelledError("FEM job cancelled before linear solve.")

        if on_progress is not None:
            on_progress(0.60, "Solving linear system K·u = f...")
        u_free_list, solve_stats = solve_reduced_systems_with_stats(
            k_ff_solve, rhs_list, solver_kind=study.solver_kind
        )

        if on_progress is not None:
            on_progress(0.82, "Recovering Von Mises stresses and safety factors...")

        length_unit = "mm" if study.material.unit_system is UnitSystem.MM_N_MPA else "m"
        stress_unit = "MPa" if study.material.unit_system is UnitSystem.MM_N_MPA else "Pa"

        case_summaries: list[LoadCaseFemSummary] = []
        fields_by_case: dict[str, dict[str, NDArray[np.float32]]] = {}
        u_by_case_id: dict[str, NDArray[np.float64]] = {}
        f_by_case_id: dict[str, NDArray[np.float64]] = {}

        def _postprocess_one(
            lc_id: str,
            u_global: NDArray[np.float64],
            f_ext: NDArray[np.float64],
        ) -> None:
            compliance = float(np.dot(u_global, k_global @ u_global))
            u_nodal = u_global.reshape(-1, 3)
            disp_mag = np.linalg.norm(u_nodal, axis=1)

            nodal_stress, nodal_vm = recover_nodal_stresses(
                mesh, study.material, u_global, element_d_matrices=element_d_matrices
            )
            base_d = constitutive_matrix_for_material(study.material)
            sci_fields = compute_scientific_stress_strain_fields(nodal_stress, base_d)
            vm_unavg = recover_unaveraged_peak_von_mises(
                mesh, study.material, u_global, element_d_matrices=element_d_matrices
            )
            eps_stress = 1e-12 * study.material.yield_strength
            sf_iso = study.material.yield_strength / np.maximum(nodal_vm, eps_stress)
            if study.material.orthotropy is not None and study.material.orthotropy.enabled:
                ortho = study.material.orthotropy
                ax_idx = {"X": 0, "Y": 1, "Z": 2}[ortho.layer_axis.value]
                sigma_layer = np.abs(nodal_stress[:, ax_idx])
                yield_perp = study.material.yield_strength * ortho.yield_interlayer_ratio
                sf_layer = yield_perp / np.maximum(sigma_layer, eps_stress)
                safety_factor = np.minimum(sf_iso, sf_layer)
            else:
                safety_factor = sf_iso
            min_sf = float(np.min(safety_factor))

            equilibrium = compute_equilibrium_check(
                mesh, k_global, u_global, f_ext, fixed_dofs
            )
            reactions_report = recover_reactions_and_equilibrium(
                load_case_id=lc_id,
                mesh=mesh,
                k_global=k_global,
                u_global=u_global,
                f_ext=f_ext,
                fixed_dofs=fixed_dofs,
                regions=study.regions,
                resolved_regions=resolved_regions,
                supports=study.supports,
                section_band=study.section_band,
                unit_system=study.material.unit_system,
            )
            case_summaries.append(
                LoadCaseFemSummary(
                    load_case_id=lc_id,
                    compliance=compliance,
                    displacement_stats=summarize_field(disp_mag, length_unit),
                    von_mises_stats=summarize_field(nodal_vm, stress_unit),
                    min_safety_factor=min_sf,
                    equilibrium=equilibrium,
                    reactions=reactions_report,
                )
            )
            fields_by_case[lc_id] = {
                "displacement": np.asarray(u_nodal, dtype=np.float32),
                "displacement_magnitude": np.asarray(disp_mag, dtype=np.float32),
                "von_mises": np.asarray(nodal_vm, dtype=np.float32),
                "von_mises_unaveraged": np.asarray(vm_unavg, dtype=np.float32),
                "sigma_1": np.asarray(sci_fields["sigma_1"], dtype=np.float32),
                "sigma_2": np.asarray(sci_fields["sigma_2"], dtype=np.float32),
                "sigma_3": np.asarray(sci_fields["sigma_3"], dtype=np.float32),
                "tresca_shear": np.asarray(sci_fields["tresca_shear"], dtype=np.float32),
                "equivalent_strain": np.asarray(sci_fields["equivalent_strain"], dtype=np.float32),
                "safety_factor": np.asarray(safety_factor, dtype=np.float32),
            }

        for idx, load_case in enumerate(study.load_cases):
            if cancellation_token.is_cancelled():
                raise JobCancelledError("FEM job cancelled during post-processing.")

            u_global = np.zeros(ndof, dtype=np.float64)
            u_global[free_dofs] = u_free_list[idx]
            u_global[fixed_dofs] = prescribed_vals
            if q_basis is not None:
                u_global = project_out_rigid_body_modes(u_global, q_basis)

            f_ext = f_ext_list[idx]
            u_by_case_id[load_case.id] = u_global
            f_by_case_id[load_case.id] = f_ext
            _postprocess_one(load_case.id, u_global, f_ext)

        for combo in study.load_combinations:
            u_comb = np.zeros(ndof, dtype=np.float64)
            f_comb = np.zeros(ndof, dtype=np.float64)
            for lc_id, factor in combo.factors:
                u_comb += factor * u_by_case_id[lc_id]
                f_comb += factor * f_by_case_id[lc_id]
            _postprocess_one(combo.id, u_comb, f_comb)

        bundle_bytes = pack_fem_fields_bundle(fields_by_case)
        h8_form_str = (
            study.h8_formulation.value if mesh.element_type is ElementType.H8 else "n/a"
        )
        telemetry = SolverTelemetry(
            solver_used=solve_stats.solver_used,
            element_type=mesh.element_type.value,
            h8_formulation=h8_form_str,
            total_dofs=ndof,
            free_dofs=len(free_dofs),
            iterations=solve_stats.iterations,
            relative_residual=solve_stats.relative_residual,
            condition_estimate=solve_stats.condition_estimate,
            solve_time_ms=solve_stats.solve_time_ms,
            engine_version=__version__,
        )
        summary = FemResultSummary(
            job_id=job_id,
            load_case_results=tuple(case_summaries),
            fields_artifact_key="",
            telemetry=telemetry,
        )
        return summary, bundle_bytes
