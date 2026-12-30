"""Parametric sweep engine, OAT Tornado sensitivities, and Pareto frontier sorting."""

from __future__ import annotations

import math
import time
from dataclasses import replace

import numpy as np

from topo_logic.domain.boundary import ForceLoad, LoadCase, LoadDefinition
from topo_logic.domain.materials import MATERIAL_PRESETS_MM, IsotropicMaterial
from topo_logic.domain.results import (
    ParametricSampleResult,
    ParametricSweepReport,
    TornadoSensitivityItem,
)
from topo_logic.domain.study import FemStudyConfig
from topo_logic.domain.units import UnitSystem
from topo_logic.infrastructure.fem.boundary_conditions import (
    assemble_load_vector,
    extract_dirichlet_dofs,
    resolve_regions,
    resolve_section_band_dirichlet,
)
from topo_logic.infrastructure.fem.elasticity import assemble_global_stiffness
from topo_logic.infrastructure.fem.linear_solvers import solve_reduced_systems_with_stats
from topo_logic.infrastructure.fem.modal_buckling import _element_volumes
from topo_logic.infrastructure.fem.postprocess import recover_nodal_stresses
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData

_MAX_SWEEP_SAMPLES = 24


def compute_pareto_front(
    samples: list[ParametricSampleResult],
) -> list[ParametricSampleResult]:
    """Exact non-dominated sorting minimizing (mass, compliance, disp, stress, cost)."""
    if not samples:
        return []

    def _obj(s: ParametricSampleResult) -> tuple[float, ...]:
        cost = s.estimated_cost_usd if s.estimated_cost_usd is not None else 0.0
        return (s.mass_g, s.compliance, s.max_displacement, s.max_von_mises, cost)

    objs = [_obj(s) for s in samples]
    out: list[ParametricSampleResult] = []
    for i, s in enumerate(samples):
        oi = objs[i]
        dominated = False
        for j, oj in enumerate(objs):
            if i == j:
                continue
            if all(a <= b + 1e-12 for a, b in zip(oj, oi, strict=True)) and any(
                a < b - 1e-12 for a, b in zip(oj, oi, strict=True)
            ):
                dominated = True
                break
        out.append(replace(s, is_pareto_optimal=not dominated))
    return out


def _scale_load_case(lc: LoadCase, scale: float, angle_deg: float) -> LoadCase:
    rad = math.radians(angle_deg)
    c, s = math.cos(rad), math.sin(rad)
    new_loads: list[LoadDefinition] = []
    for ld in lc.loads:
        if isinstance(ld, ForceLoad):
            fx, fy, fz = ld.force_vector
            # Rotate load vector in the X-Z plane (fallback X-Y if purely along Z)
            rx = (fx * c - fz * s) * scale
            ry = fy * scale
            rz = (fx * s + fz * c) * scale
            new_loads.append(ForceLoad(region_id=ld.region_id, force_vector=(rx, ry, rz)))
        else:
            new_loads.append(ld)
    return LoadCase(id=lc.id, name=lc.name, loads=tuple(new_loads), weight=lc.weight)


def _evaluate_one(
    *,
    mesh: VolumeMeshData,
    total_vol: float,
    base_study: FemStudyConfig,
    material: IsotropicMaterial,
    load_scale: float,
    load_angle_deg: float,
    infill_ratio: float,
    sample_id: str,
    label: str,
    parameters: tuple[tuple[str, float | str], ...],
) -> ParametricSampleResult:
    # Cellular scaling for infill density (Gibson-Ashby inspired)
    eff_rho_ratio = max(0.05, min(1.0, infill_ratio))
    eff_e = material.youngs_modulus * (eff_rho_ratio**1.8)
    eff_sig = material.yield_strength * (eff_rho_ratio**1.4)
    eff_rho = material.density * eff_rho_ratio
    eff_mat = replace(material, youngs_modulus=eff_e, yield_strength=eff_sig, density=eff_rho)

    kg_factor = 1000.0 if eff_mat.unit_system is UnitSystem.MM_N_MPA else 1.0
    mass_kg = total_vol * eff_mat.density * kg_factor
    mass_g = mass_kg * 1000.0
    cost_usd = (
        mass_kg * eff_mat.cost_per_kg if eff_mat.cost_per_kg is not None else None
    )

    resolved = resolve_regions(mesh, base_study.regions)
    has_band = bool(base_study.section_band and base_study.section_band.fix_lower_cap)
    fixed_dofs, prescribed = extract_dirichlet_dofs(
        mesh,
        resolved,
        base_study.supports,
        allow_underconstrained=has_band or base_study.soft_springs,
        regions=base_study.regions,
    )
    fixed_dofs, prescribed = resolve_section_band_dirichlet(
        mesh, base_study.section_band, fixed_dofs, prescribed
    )
    ndof = 3 * len(mesh.nodes)
    fixed_mask = np.zeros(ndof, dtype=bool)
    fixed_mask[fixed_dofs] = True
    free_dofs = np.flatnonzero(~fixed_mask).astype(np.int32)

    k_global = assemble_global_stiffness(
        mesh, eff_mat, h8_formulation=base_study.h8_formulation
    )
    k_ff = k_global[free_dofs, :][:, free_dofs].tocsc()
    lc = _scale_load_case(base_study.load_cases[0], load_scale, load_angle_deg)
    f_ext = assemble_load_vector(mesh, resolved, lc, material=eff_mat)
    u_free_list, _ = solve_reduced_systems_with_stats(
        k_ff, [f_ext[free_dofs]], solver_kind=base_study.solver_kind
    )
    u_global = np.zeros(ndof, dtype=np.float64)
    u_global[free_dofs] = u_free_list[0]
    u_global[fixed_dofs] = prescribed

    compliance = float(np.dot(u_global, k_global @ u_global))
    disp_mag = np.linalg.norm(u_global.reshape(-1, 3), axis=1)
    max_disp = float(np.max(disp_mag))
    _, nodal_vm = recover_nodal_stresses(mesh, eff_mat, u_global)
    max_vm = float(np.max(nodal_vm))
    min_sf = eff_mat.yield_strength / max(max_vm, 1e-12)
    return ParametricSampleResult(
        sample_id=sample_id,
        label=label,
        parameters=parameters,
        mass_g=mass_g,
        compliance=compliance,
        max_displacement=max_disp,
        max_von_mises=max_vm,
        min_safety_factor=min(min_sf, 99.0),
        estimated_cost_usd=cost_usd,
    )


def _metric_val(sample: ParametricSampleResult, metric: str) -> float:
    return float(getattr(sample, metric, sample.max_von_mises))


def run_parametric_sweep(
    *,
    mesh: VolumeMeshData,
    base_study: FemStudyConfig,
    infill_values: list[float],
    load_scales: list[float],
    load_angles_deg: list[float],
    material_names: list[str],
    output_metric: str = "max_von_mises",
) -> ParametricSweepReport:
    """Run bounded parametric sweep, Tornado OAT sensitivities, and Pareto frontier."""
    t0 = time.perf_counter()
    total_vol = float(np.sum(_element_volumes(mesh)))
    disp_unit = "mm" if base_study.material.unit_system is UnitSystem.MM_N_MPA else "m"
    stress_unit = "MPa" if base_study.material.unit_system is UnitSystem.MM_N_MPA else "Pa"

    mats: list[IsotropicMaterial] = [base_study.material]
    for m_id in material_names:
        preset = MATERIAL_PRESETS_MM.get(m_id)
        if preset is not None and preset.name != base_study.material.name:
            mats.append(preset)

    infills = infill_values or [1.0]
    scales = load_scales or [1.0]
    angles = load_angles_deg or [0.0]

    samples: list[ParametricSampleResult] = []
    idx = 0
    for mat in mats:
        for inf in infills:
            for sc in scales:
                for ang in angles:
                    if len(samples) >= _MAX_SWEEP_SAMPLES:
                        break
                    idx += 1
                    lbl = f"{mat.name} · {int(inf * 100)}% · x{sc:.2f} · {ang:.0f}°"
                    samples.append(
                        _evaluate_one(
                            mesh=mesh,
                            total_vol=total_vol,
                            base_study=base_study,
                            material=mat,
                            load_scale=sc,
                            load_angle_deg=ang,
                            infill_ratio=inf,
                            sample_id=f"s_{idx}",
                            label=lbl,
                            parameters=(
                                ("material", mat.name),
                                ("infill_ratio", inf),
                                ("load_scale", sc),
                                ("load_angle_deg", ang),
                            ),
                        )
                    )

    samples = compute_pareto_front(samples)
    pareto_ids = tuple(s.sample_id for s in samples if s.is_pareto_optimal)

    # One-at-a-time Tornado sensitivity around baseline
    base = _evaluate_one(
        mesh=mesh,
        total_vol=total_vol,
        base_study=base_study,
        material=base_study.material,
        load_scale=1.0,
        load_angle_deg=0.0,
        infill_ratio=1.0,
        sample_id="base",
        label="Baseline",
        parameters=(),
    )
    base_out = _metric_val(base, output_metric)
    base_safe = max(abs(base_out), 1e-12)

    oat_defs = [
        (
            "Carga (±25%)",
            "x0.75",
            "x1.25",
            (base_study.material, 0.75, 0.0, 1.0),
            (base_study.material, 1.25, 0.0, 1.0),
        ),
        (
            "Relleno / Densidad",
            "40%",
            "100%",
            (base_study.material, 1.0, 0.0, 0.4),
            (base_study.material, 1.0, 0.0, 1.0),
        ),
        (
            "Módulo E (±20%)",
            "0.8·E",
            "1.2·E",
            (
                replace(
                    base_study.material,
                    youngs_modulus=base_study.material.youngs_modulus * 0.8,
                ),
                1.0,
                0.0,
                1.0,
            ),
            (
                replace(
                    base_study.material,
                    youngs_modulus=base_study.material.youngs_modulus * 1.2,
                ),
                1.0,
                0.0,
                1.0,
            ),
        ),
        (
            "Ángulo carga (±15°)",
            "-15°",
            "+15°",
            (base_study.material, 1.0, -15.0, 1.0),
            (base_study.material, 1.0, 15.0, 1.0),
        ),
    ]
    tornado: list[TornadoSensitivityItem] = []
    for pname, lo_lbl, hi_lbl, lo_args, hi_args in oat_defs:
        s_lo = _evaluate_one(
            mesh=mesh,
            total_vol=total_vol,
            base_study=base_study,
            material=lo_args[0],
            load_scale=lo_args[1],
            load_angle_deg=lo_args[2],
            infill_ratio=lo_args[3],
            sample_id=f"{pname}_lo",
            label=lo_lbl,
            parameters=(),
        )
        s_hi = _evaluate_one(
            mesh=mesh,
            total_vol=total_vol,
            base_study=base_study,
            material=hi_args[0],
            load_scale=hi_args[1],
            load_angle_deg=hi_args[2],
            infill_ratio=hi_args[3],
            sample_id=f"{pname}_hi",
            label=hi_lbl,
            parameters=(),
        )
        lo_v = _metric_val(s_lo, output_metric)
        hi_v = _metric_val(s_hi, output_metric)
        swing = abs(hi_v - lo_v)
        tornado.append(
            TornadoSensitivityItem(
                parameter=pname,
                low_label=lo_lbl,
                high_label=hi_lbl,
                baseline_output=base_out,
                low_output=lo_v,
                high_output=hi_v,
                swing_abs=swing,
                swing_pct=(swing / base_safe) * 100.0,
            )
        )
    tornado.sort(key=lambda item: item.swing_abs, reverse=True)

    return ParametricSweepReport(
        output_metric=output_metric,
        displacement_unit=disp_unit,
        stress_unit=stress_unit,
        samples=tuple(samples),
        tornado_items=tuple(tornado),
        pareto_front_ids=pareto_ids,
        solve_time_ms=(time.perf_counter() - t0) * 1000.0,
    )
