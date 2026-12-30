"""Structural reaction force/moment recovery, local transforms, equilibrium audit, and CSV."""

from __future__ import annotations

import csv
import io

import numpy as np
import scipy.sparse as sp
from numpy.typing import NDArray

from topo_logic.domain.boundary import BoundaryRegion, LocalCoordinateFrame, SupportBC
from topo_logic.domain.results import (
    EquilibriumStatus,
    LoadCaseReactionsReport,
    ReactionSetSummary,
    StaticEquilibriumReport,
    SupportReactionSummary,
)
from topo_logic.domain.study import SectionBandConfig
from topo_logic.domain.units import UnitSystem
from topo_logic.infrastructure.fem.boundary_conditions import ResolvedRegion
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData


def _frame_rotation_matrix(frame: LocalCoordinateFrame) -> NDArray[np.float64]:
    """Build 3x3 orthonormal rotation matrix whose rows are local [e_x, e_y, e_z]."""
    ex = np.asarray(frame.x_axis, dtype=np.float64)
    ex = ex / max(float(np.linalg.norm(ex)), 1e-18)
    ey_raw = np.asarray(frame.y_axis, dtype=np.float64)
    ey = ey_raw - np.dot(ey_raw, ex) * ex
    ey = ey / max(float(np.linalg.norm(ey)), 1e-18)
    ez = np.cross(ex, ey)
    ez = ez / max(float(np.linalg.norm(ez)), 1e-18)
    return np.vstack([ex, ey, ez])


def _vec3(arr: NDArray[np.float64]) -> tuple[float, float, float]:
    return (float(arr[0]), float(arr[1]), float(arr[2]))


def recover_reactions_and_equilibrium(
    *,
    load_case_id: str,
    mesh: VolumeMeshData,
    k_global: sp.csc_matrix,
    u_global: NDArray[np.float64],
    f_ext: NDArray[np.float64],
    fixed_dofs: NDArray[np.int32],
    regions: tuple[BoundaryRegion, ...],
    resolved_regions: dict[str, ResolvedRegion],
    supports: tuple[SupportBC, ...],
    section_band: SectionBandConfig | None,
    unit_system: UnitSystem,
    force_tolerance: float = 1e-5,
    moment_tolerance: float = 1e-4,
) -> LoadCaseReactionsReport:
    """Recover exact nodal reaction forces/moments per support, set, and equilibrium report."""
    force_unit = "N"
    moment_unit = "N·mm" if unit_system is UnitSystem.MM_N_MPA else "N·m"

    ndof = 3 * len(mesh.nodes)
    residual_all = np.asarray(k_global @ u_global - f_ext, dtype=np.float64)
    r_full = np.zeros(ndof, dtype=np.float64)
    if len(fixed_dofs) > 0:
        r_full[fixed_dofs] = residual_all[fixed_dofs]

    ref_origin = (
        np.mean(mesh.nodes, axis=0) if len(mesh.nodes) > 0 else np.zeros(3, dtype=np.float64)
    )
    region_names = {r.id: r.name for r in regions}
    fixed_set = set(int(d) for d in fixed_dofs.tolist())
    assigned_dofs: set[int] = set()

    support_summaries: list[SupportReactionSummary] = []

    def _build_support_summary(
        region_id: str,
        support_name: str,
        support_set_name: str | None,
        support_type: str,
        node_ids: NDArray[np.int32],
        dof_mask_list: list[int],
        local_frame: LocalCoordinateFrame | None,
    ) -> SupportReactionSummary:
        r_vec = np.zeros((len(mesh.nodes), 3), dtype=np.float64)
        for dof in dof_mask_list:
            r_vec[dof // 3, dof % 3] = r_full[dof]
        if len(node_ids) > 0:
            coords = mesh.nodes[node_ids]
            centroid = np.mean(coords, axis=0)
            f_nodes = r_vec[node_ids]
            f_sum = np.sum(f_nodes, axis=0)
            m_global = np.sum(np.cross(coords - ref_origin[None, :], f_nodes), axis=0)
            m_centroid = np.sum(np.cross(coords - centroid[None, :], f_nodes), axis=0)
        else:
            centroid = np.zeros(3, dtype=np.float64)
            f_sum = np.zeros(3, dtype=np.float64)
            m_global = np.zeros(3, dtype=np.float64)
            m_centroid = np.zeros(3, dtype=np.float64)

        f_local: tuple[float, float, float] | None = None
        m_local: tuple[float, float, float] | None = None
        if local_frame is not None:
            q_mat = _frame_rotation_matrix(local_frame)
            f_local = _vec3(q_mat @ f_sum)
            m_local = _vec3(q_mat @ m_centroid)

        return SupportReactionSummary(
            region_id=region_id,
            support_name=support_name,
            support_set_name=support_set_name,
            support_type=support_type,
            node_count=len(node_ids),
            centroid=_vec3(centroid),
            force_global=_vec3(f_sum),
            moment_global=_vec3(m_global),
            moment_about_centroid=_vec3(m_centroid),
            force_magnitude=float(np.linalg.norm(f_sum)),
            moment_magnitude=float(np.linalg.norm(m_centroid)),
            force_local=f_local,
            moment_local=m_local,
        )

    # Partition restrained DOFs uniquely so per-support reactions sum to r_full with zero overlap
    for sup in supports:
        res_reg = resolved_regions.get(sup.region_id)
        if res_reg is None:
            continue
        node_ids = res_reg.node_indices
        sup_dofs: list[int] = []
        for nid in node_ids.tolist():
            for axis in range(3):
                dof = 3 * int(nid) + axis
                if dof in fixed_set and dof not in assigned_dofs:
                    sup_dofs.append(dof)
                    assigned_dofs.add(dof)
        support_summaries.append(
            _build_support_summary(
                region_id=sup.region_id,
                support_name=region_names.get(sup.region_id, sup.region_id),
                support_set_name=sup.support_set_name,
                support_type=sup.support_type.value,
                node_ids=node_ids,
                dof_mask_list=sup_dofs,
                local_frame=sup.local_frame,
            )
        )

    # Attribute any remaining restrained DOFs (e.g. SectionBand lower cap clamp)
    remaining_dofs = sorted(fixed_set - assigned_dofs)
    if remaining_dofs:
        rem_nodes = np.unique(np.asarray([d // 3 for d in remaining_dofs], dtype=np.int32))
        cap_name = (
            "Section Band Lower Cap"
            if section_band is not None and section_band.fix_lower_cap
            else "Additional Restrained DOFs"
        )
        support_summaries.append(
            _build_support_summary(
                region_id="section_band_lower_cap",
                support_name=cap_name,
                support_set_name="Clamp",
                support_type="fixed",
                node_ids=rem_nodes,
                dof_mask_list=remaining_dofs,
                local_frame=None,
            )
        )

    # Group reactions by support_set_name
    set_buckets: dict[str, list[SupportReactionSummary]] = {}
    for ss in support_summaries:
        key = ss.support_set_name or "Default Supports"
        set_buckets.setdefault(key, []).append(ss)

    set_summaries: list[ReactionSetSummary] = []
    for set_name, items in set_buckets.items():
        f_tot = np.sum([item.force_global for item in items], axis=0)
        m_tot = np.sum([item.moment_global for item in items], axis=0)
        c_avg = np.mean([item.centroid for item in items], axis=0)
        set_summaries.append(
            ReactionSetSummary(
                set_name=set_name,
                support_count=len(items),
                centroid=_vec3(c_avg),
                force_global=_vec3(f_tot),
                moment_global=_vec3(m_tot),
                force_magnitude=float(np.linalg.norm(f_tot)),
                moment_magnitude=float(np.linalg.norm(m_tot)),
            )
        )

    f_ext_nodal = f_ext.reshape(-1, 3)
    r_nodal = r_full.reshape(-1, 3)
    ext_force_sum = np.sum(f_ext_nodal, axis=0)
    rxn_force_sum = np.sum(r_nodal, axis=0)
    force_residual = ext_force_sum + rxn_force_sum
    force_res_norm = float(np.linalg.norm(force_residual))

    rel_coords = mesh.nodes - ref_origin[None, :]
    ext_moment_sum = np.sum(np.cross(rel_coords, f_ext_nodal), axis=0)
    rxn_moment_sum = np.sum(np.cross(rel_coords, r_nodal), axis=0)
    moment_residual = ext_moment_sum + rxn_moment_sum
    moment_res_norm = float(np.linalg.norm(moment_residual))

    force_ref = max(
        float(np.linalg.norm(ext_force_sum)),
        float(np.linalg.norm(rxn_force_sum)),
        float(np.sum(np.linalg.norm(f_ext_nodal, axis=1))),
    )
    bbox_diag = float(np.linalg.norm(np.ptp(mesh.nodes, axis=0))) if len(mesh.nodes) > 0 else 1.0
    moment_ref = max(
        float(np.linalg.norm(ext_moment_sum)),
        float(np.linalg.norm(rxn_moment_sum)),
        force_ref * max(bbox_diag, 1e-12),
    )

    rel_force_err = force_res_norm / force_ref if force_ref > 1e-18 else 0.0
    rel_moment_err = moment_res_norm / moment_ref if moment_ref > 1e-18 else 0.0

    diagnostics: list[str] = []
    if rel_force_err <= force_tolerance and rel_moment_err <= moment_tolerance:
        status = EquilibriumStatus.PASSED
        diagnostics.append(
            "Equilibrio global de fuerzas y momentos verificado dentro de tolerancia."
        )
    elif rel_force_err <= 100.0 * force_tolerance and rel_moment_err <= 100.0 * moment_tolerance:
        status = EquilibriumStatus.WARNING
        diagnostics.append(
            f"Residuo moderado (ΔF/F={rel_force_err:.2e}, ΔM/M={rel_moment_err:.2e}). "
            "Revisá condicionamiento o tolerancia iterativa."
        )
    else:
        status = EquilibriumStatus.FAILED
        diagnostics.append(
            f"Desequilibrio estático detectado (ΔF/F={rel_force_err:.2e}, "
            f"ΔM/M={rel_moment_err:.2e}). Verificá apoyos, resortes blandos o cargas."
        )

    eq_report = StaticEquilibriumReport(
        reference_origin=_vec3(ref_origin),
        external_force_sum=_vec3(ext_force_sum),
        reaction_force_sum=_vec3(rxn_force_sum),
        force_residual=_vec3(force_residual),
        force_residual_norm=force_res_norm,
        relative_force_error=rel_force_err,
        external_moment_sum=_vec3(ext_moment_sum),
        reaction_moment_sum=_vec3(rxn_moment_sum),
        moment_residual=_vec3(moment_residual),
        moment_residual_norm=moment_res_norm,
        relative_moment_error=rel_moment_err,
        force_tolerance=force_tolerance,
        moment_tolerance=moment_tolerance,
        status=status,
        diagnostics=tuple(diagnostics),
    )

    return LoadCaseReactionsReport(
        load_case_id=load_case_id,
        force_unit=force_unit,
        moment_unit=moment_unit,
        supports=tuple(support_summaries),
        support_sets=tuple(set_summaries),
        total_reaction_force=_vec3(rxn_force_sum),
        total_reaction_moment=_vec3(rxn_moment_sum),
        total_force_magnitude=float(np.linalg.norm(rxn_force_sum)),
        total_moment_magnitude=float(np.linalg.norm(rxn_moment_sum)),
        equilibrium=eq_report,
    )


def format_reactions_csv(report: LoadCaseReactionsReport) -> str:
    """Serialize a LoadCaseReactionsReport as RFC 4180 CSV text."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "load_case_id",
            "region_id",
            "support_name",
            "support_set",
            "support_type",
            "node_count",
            f"Rx ({report.force_unit})",
            f"Ry ({report.force_unit})",
            f"Rz ({report.force_unit})",
            f"|R| ({report.force_unit})",
            f"Mx_c ({report.moment_unit})",
            f"My_c ({report.moment_unit})",
            f"Mz_c ({report.moment_unit})",
            f"|M_c| ({report.moment_unit})",
            f"Rx_local ({report.force_unit})",
            f"Ry_local ({report.force_unit})",
            f"Rz_local ({report.force_unit})",
        ]
    )
    for s in report.supports:
        fl = s.force_local or (None, None, None)
        writer.writerow(
            [
                report.load_case_id,
                s.region_id,
                s.support_name,
                s.support_set_name or "Default Supports",
                s.support_type,
                s.node_count,
                f"{s.force_global[0]:.6g}",
                f"{s.force_global[1]:.6g}",
                f"{s.force_global[2]:.6g}",
                f"{s.force_magnitude:.6g}",
                f"{s.moment_about_centroid[0]:.6g}",
                f"{s.moment_about_centroid[1]:.6g}",
                f"{s.moment_about_centroid[2]:.6g}",
                f"{s.moment_magnitude:.6g}",
                f"{fl[0]:.6g}" if fl[0] is not None else "",
                f"{fl[1]:.6g}" if fl[1] is not None else "",
                f"{fl[2]:.6g}" if fl[2] is not None else "",
            ]
        )
    writer.writerow(
        [
            report.load_case_id,
            "TOTAL",
            "Total Reactions",
            "",
            "",
            sum(s.node_count for s in report.supports),
            f"{report.total_reaction_force[0]:.6g}",
            f"{report.total_reaction_force[1]:.6g}",
            f"{report.total_reaction_force[2]:.6g}",
            f"{report.total_force_magnitude:.6g}",
            f"{report.total_reaction_moment[0]:.6g}",
            f"{report.total_reaction_moment[1]:.6g}",
            f"{report.total_reaction_moment[2]:.6g}",
            f"{report.total_moment_magnitude:.6g}",
            "",
            "",
            "",
        ]
    )
    return buf.getvalue()
