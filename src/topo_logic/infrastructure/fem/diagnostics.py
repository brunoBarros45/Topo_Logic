"""Pre-flight FEM model diagnostics, rigid-body mechanism detection, and mesh quality checks."""

from __future__ import annotations

import numpy as np
import scipy.sparse as sp
from numpy.typing import NDArray
from scipy.sparse.csgraph import connected_components

from topo_logic.domain.exceptions import DomainValidationError, UnderconstrainedModelError
from topo_logic.domain.geometry import (
    ElementType,
    MeshQualityMetricSummary,
    MeshQualityReport,
    QualityHistogramBin,
)
from topo_logic.domain.results import DiagnosticSeverity, PreFlightCheckItem, PreFlightReport
from topo_logic.domain.study import FemStudyConfig, H8Formulation
from topo_logic.domain.units import evaluate_scale_guard
from topo_logic.infrastructure.fem.boundary_conditions import (
    assemble_load_vector,
    extract_dirichlet_dofs,
    resolve_regions,
    resolve_section_band_dirichlet,
)
from topo_logic.infrastructure.fem.linear_solvers import _DIRECT_DOF_THRESHOLD
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData


def _component_rigid_body_basis(nodes: NDArray[np.float64]) -> NDArray[np.float64]:
    """Build scaled (3*M, k<=6) orthonormal rigid-body basis for a single connected component."""
    m = len(nodes)
    if m == 0:
        return np.empty((0, 0), dtype=np.float64)

    center = np.mean(nodes, axis=0)
    rel = nodes - center[None, :]
    rms_r = float(np.sqrt(np.mean(np.sum(rel * rel, axis=1))))
    scale_r = max(rms_r, 1e-12)

    raw = np.zeros((3 * m, 6), dtype=np.float64)
    raw[0::3, 0] = 1.0
    raw[1::3, 1] = 1.0
    raw[2::3, 2] = 1.0

    # Scaled rotations about centroid so translations and rotations share O(1) norm
    raw[1::3, 3] = -rel[:, 2] / scale_r
    raw[2::3, 3] = rel[:, 1] / scale_r
    raw[0::3, 4] = rel[:, 2] / scale_r
    raw[2::3, 4] = -rel[:, 0] / scale_r
    raw[0::3, 5] = -rel[:, 1] / scale_r
    raw[1::3, 5] = rel[:, 0] / scale_r

    # Drop degenerate columns (e.g. single node or collinear nodes with zero radius around axis)
    col_norms = np.linalg.norm(raw, axis=0)
    keep_cols = col_norms > 1e-9
    if not np.any(keep_cols):
        return np.empty((3 * m, 0), dtype=np.float64)
    q_mat, r_mat = np.linalg.qr(raw[:, keep_cols], mode="reduced")
    diag_r = np.abs(np.diag(r_mat))
    thresh = 1e-9 * max(float(np.max(diag_r)), 1.0)
    return np.asarray(q_mat[:, diag_r > thresh], dtype=np.float64)


def detect_rigid_body_mechanisms(
    mesh: VolumeMeshData,
    fixed_dofs: NDArray[np.int32],
) -> tuple[int, int, list[int]]:
    """Detect connected components and exact unrestrained rigid-body modes via SVD rank test."""
    n_nodes = len(mesh.nodes)
    if n_nodes == 0:
        return 0, 0, []

    if len(mesh.elements) > 0:
        ref = mesh.elements[:, 0]
        rows_list = [np.repeat(ref, mesh.elements.shape[1] - 1)]
        cols_list = [mesh.elements[:, 1:].ravel()]
        rows = np.concatenate(rows_list)
        cols = np.concatenate(cols_list)
        data = np.ones(len(rows), dtype=np.int8)
        adj = sp.coo_matrix((data, (rows, cols)), shape=(n_nodes, n_nodes)).tocsr()
        n_comp, labels = connected_components(csgraph=adj, directed=False)
    else:
        n_comp = n_nodes
        labels = np.arange(n_nodes, dtype=np.int32)

    fixed_mask = np.zeros(3 * n_nodes, dtype=bool)
    if len(fixed_dofs) > 0:
        fixed_mask[fixed_dofs] = True

    per_comp_free: list[int] = []
    total_free = 0

    for comp_id in range(int(n_comp)):
        comp_nodes = np.flatnonzero(labels == comp_id)
        if len(comp_nodes) == 0:
            continue
        q_c = _component_rigid_body_basis(mesh.nodes[comp_nodes])
        k_modes = int(q_c.shape[1])
        if k_modes == 0:
            per_comp_free.append(0)
            continue

        comp_dofs = (3 * comp_nodes[:, None] + np.arange(3, dtype=np.int32)[None, :]).ravel()
        local_fixed = np.flatnonzero(fixed_mask[comp_dofs])
        if len(local_fixed) == 0:
            rank = 0
        else:
            r_mat = q_c[local_fixed, :]
            singular_vals = np.linalg.svd(r_mat, compute_uv=False)
            top = float(singular_vals[0]) if len(singular_vals) > 0 else 0.0
            rank = int(np.sum(singular_vals > 1e-6 * max(top, 1.0))) if top > 1e-12 else 0

        free_modes = max(0, k_modes - rank)
        per_comp_free.append(free_modes)
        total_free += free_modes

    return int(n_comp), total_free, per_comp_free


def compute_element_quality_arrays(mesh: VolumeMeshData) -> dict[str, NDArray[np.float32]]:
    """Compute per-element Float32 quality arrays: scaled_jacobian, aspect_ratio, element_size."""
    n_elem = len(mesh.elements)
    if n_elem == 0:
        empty = np.empty(0, dtype=np.float32)
        return {"scaled_jacobian": empty, "aspect_ratio": empty, "element_size": empty}

    if (
        mesh.element_type in (ElementType.H8, ElementType.HEX20)
        and mesh.voxel_pitch is not None
    ):
        hx, hy, hz = mesh.voxel_pitch
        lo = max(min(hx, hy, hz), 1e-30)
        hi = max(hx, hy, hz)
        size = float((hx * hy * hz) ** (1.0 / 3.0))
        return {
            "scaled_jacobian": np.full(n_elem, 1.0, dtype=np.float32),
            "aspect_ratio": np.full(n_elem, hi / lo, dtype=np.float32),
            "element_size": np.full(n_elem, size, dtype=np.float32),
        }

    if mesh.element_type in (ElementType.H8, ElementType.HEX20):
        c = mesh.nodes[mesh.elements[:, :8]]
        edge_pairs = (
            (0, 1),
            (1, 2),
            (2, 3),
            (3, 0),
            (4, 5),
            (5, 6),
            (6, 7),
            (7, 4),
            (0, 4),
            (1, 5),
            (2, 6),
            (3, 7),
        )
        edge_lens = np.stack(
            [np.linalg.norm(c[:, j] - c[:, i], axis=1) for i, j in edge_pairs],
            axis=1,
        )
        min_edge = np.maximum(np.min(edge_lens, axis=1), 1e-30)
        max_edge = np.max(edge_lens, axis=1)
        aspect_ratio = (max_edge / min_edge).astype(np.float32)
        element_size = np.mean(edge_lens, axis=1).astype(np.float32)

        v01 = c[:, 1] - c[:, 0]
        v03 = c[:, 3] - c[:, 0]
        v04 = c[:, 4] - c[:, 0]
        det = np.einsum("ij,ij->i", v01, np.cross(v03, v04))
        denom = np.maximum(
            np.linalg.norm(v01, axis=1)
            * np.linalg.norm(v03, axis=1)
            * np.linalg.norm(v04, axis=1),
            1e-30,
        )
        scaled_j = np.clip(det / denom, -1.0, 1.0).astype(np.float32)
        return {
            "scaled_jacobian": scaled_j,
            "aspect_ratio": aspect_ratio,
            "element_size": element_size,
        }

    if mesh.element_type in (ElementType.C3D4, ElementType.C3D10):
        coords = mesh.nodes[mesh.elements[:, :4]]
        e01 = coords[:, 1] - coords[:, 0]
        e02 = coords[:, 2] - coords[:, 0]
        e03 = coords[:, 3] - coords[:, 0]
        e12 = coords[:, 2] - coords[:, 1]
        e13 = coords[:, 3] - coords[:, 1]
        e23 = coords[:, 3] - coords[:, 2]

        l01 = np.linalg.norm(e01, axis=1)
        l02 = np.linalg.norm(e02, axis=1)
        l03 = np.linalg.norm(e03, axis=1)
        l12 = np.linalg.norm(e12, axis=1)
        l13 = np.linalg.norm(e13, axis=1)
        l23 = np.linalg.norm(e23, axis=1)

        all_edges = np.stack([l01, l02, l03, l12, l13, l23], axis=1)
        min_edge = np.maximum(np.min(all_edges, axis=1), 1e-30)
        max_edge = np.max(all_edges, axis=1)
        aspect_ratio = (max_edge / min_edge).astype(np.float32)
        element_size = np.mean(all_edges, axis=1).astype(np.float32)

        det = np.einsum("ij,ij->i", e01, np.cross(e02, e03))
        denom = np.maximum(l01 * l02 * l03, 1e-30)
        scaled_j = np.clip((det / denom) * np.sqrt(2.0), -1.0, 1.0).astype(np.float32)
        return {
            "scaled_jacobian": scaled_j,
            "aspect_ratio": aspect_ratio,
            "element_size": element_size,
        }

    return {
        "scaled_jacobian": np.full(n_elem, 1.0, dtype=np.float32),
        "aspect_ratio": np.full(n_elem, 1.0, dtype=np.float32),
        "element_size": np.full(n_elem, 1.0, dtype=np.float32),
    }


def _summarize_metric(values: NDArray[np.float32], bins: int = 12) -> MeshQualityMetricSummary:
    if len(values) == 0:
        return MeshQualityMetricSummary(0.0, 0.0, 0.0, 0.0, 0.0, ())
    vals = np.asarray(values, dtype=np.float64)
    v_min = float(np.min(vals))
    v_max = float(np.max(vals))
    v_mean = float(np.mean(vals))
    p05, p95 = np.percentile(vals, [5.0, 95.0])
    lo, hi = (v_min - 1e-6, v_max + 1e-6) if abs(v_max - v_min) < 1e-12 else (v_min, v_max)
    counts, edges = np.histogram(vals, bins=max(1, bins), range=(lo, hi))
    hist = tuple(
        QualityHistogramBin(
            bin_start=float(edges[i]),
            bin_end=float(edges[i + 1]),
            count=int(counts[i]),
        )
        for i in range(len(counts))
    )
    return MeshQualityMetricSummary(
        min_value=v_min,
        max_value=v_max,
        mean_value=v_mean,
        p05_value=float(p05),
        p95_value=float(p95),
        histogram=hist,
    )


def compute_mesh_quality_report(
    mesh_id: str,
    mesh: VolumeMeshData,
    bins: int = 12,
) -> MeshQualityReport:
    """Build summary statistics and histogram distributions across all mesh elements."""
    arrays = compute_element_quality_arrays(mesh)
    sj = arrays["scaled_jacobian"]
    ar = arrays["aspect_ratio"]
    es = arrays["element_size"]
    n_elem = len(sj)
    poor_count = int(np.sum(sj < 0.2)) if n_elem > 0 else 0
    poor_pct = (100.0 * poor_count / n_elem) if n_elem > 0 else 0.0
    return MeshQualityReport(
        mesh_id=mesh_id,
        element_type=mesh.element_type,
        element_count=n_elem,
        poor_element_count=poor_count,
        poor_element_percent=round(poor_pct, 2),
        scaled_jacobian=_summarize_metric(sj, bins=bins),
        aspect_ratio=_summarize_metric(ar, bins=bins),
        element_size=_summarize_metric(es, bins=bins),
    )


def project_element_quality_to_nodes(
    mesh: VolumeMeshData,
    elem_arrays: dict[str, NDArray[np.float32]],
) -> dict[str, NDArray[np.float32]]:
    """Project per-element quality metrics onto nodes (min SJ, max AR, mean size)."""
    n_nodes = len(mesh.nodes)
    n_elem = len(mesh.elements)
    if n_nodes == 0 or n_elem == 0:
        empty = np.zeros(n_nodes, dtype=np.float32)
        return {"scaled_jacobian": empty, "aspect_ratio": empty, "element_size": empty}

    flat_nodes = mesh.elements.ravel()
    k = mesh.elements.shape[1]

    sj_node = np.full(n_nodes, np.inf, dtype=np.float32)
    np.minimum.at(sj_node, flat_nodes, np.repeat(elem_arrays["scaled_jacobian"], k))
    sj_node[~np.isfinite(sj_node)] = 0.0

    ar_node = np.full(n_nodes, -np.inf, dtype=np.float32)
    np.maximum.at(ar_node, flat_nodes, np.repeat(elem_arrays["aspect_ratio"], k))
    ar_node[~np.isfinite(ar_node)] = 0.0

    size_sum = np.zeros(n_nodes, dtype=np.float64)
    counts = np.zeros(n_nodes, dtype=np.float64)
    np.add.at(size_sum, flat_nodes, np.repeat(elem_arrays["element_size"].astype(np.float64), k))
    np.add.at(counts, flat_nodes, 1.0)
    size_node = np.where(counts > 0.0, size_sum / np.maximum(counts, 1.0), 0.0).astype(np.float32)

    return {
        "scaled_jacobian": sj_node,
        "aspect_ratio": ar_node,
        "element_size": size_node,
    }


def compute_mesh_quality_metrics(mesh: VolumeMeshData) -> tuple[float, float]:
    """Compute (min_scaled_jacobian, max_aspect_ratio) across volumetric elements."""
    if len(mesh.elements) == 0:
        return 0.0, 0.0
    arrays = compute_element_quality_arrays(mesh)
    return float(np.min(arrays["scaled_jacobian"])), float(np.max(arrays["aspect_ratio"]))


def run_preflight_diagnostics(
    mesh: VolumeMeshData,
    study: FemStudyConfig,
) -> PreFlightReport:
    """Run comprehensive pre-flight diagnostics before launching the FEM solver."""
    checks: list[PreFlightCheckItem] = []
    n_nodes = len(mesh.nodes)
    n_elem = len(mesh.elements)
    total_dofs = 3 * n_nodes

    min_sj, max_aspect = compute_mesh_quality_metrics(mesh)
    if min_sj <= 0.0:
        checks.append(
            PreFlightCheckItem(
                code="mesh_jacobian",
                severity=DiagnosticSeverity.BLOCKING,
                title="Elementos invertidos",
                message=f"Se detectaron elementos degenerados (Scaled Jacobian = {min_sj:.3f}).",
            )
        )
    elif min_sj < 0.2:
        checks.append(
            PreFlightCheckItem(
                code="mesh_jacobian",
                severity=DiagnosticSeverity.WARNING,
                title="Calidad de malla baja",
                message=f"Scaled Jacobian mínimo bajo ({min_sj:.3f}). Considerá refinar la malla.",
            )
        )
    else:
        checks.append(
            PreFlightCheckItem(
                code="mesh_jacobian",
                severity=DiagnosticSeverity.OK,
                title="Calidad geométrica",
                message=f"Scaled Jacobian mín. = {min_sj:.3f} · Aspecto máx. = {max_aspect:.2f}.",
            )
        )

    if max_aspect > 8.0:
        checks.append(
            PreFlightCheckItem(
                code="mesh_aspect_ratio",
                severity=DiagnosticSeverity.WARNING,
                title="Relación de aspecto elevada",
                message=f"Relación de aspecto máxima {max_aspect:.1f} (>8).",
            )
        )

    # Dimensional scale audit
    bbox_min = mesh.nodes.min(axis=0)
    bbox_max = mesh.nodes.max(axis=0)
    diag = float(np.linalg.norm(bbox_max - bbox_min))
    scale_warn = evaluate_scale_guard(diag, study.material.unit_system)
    if scale_warn.is_suspicious:
        checks.append(
            PreFlightCheckItem(
                code="unit_scale",
                severity=DiagnosticSeverity.WARNING,
                title="Escala dimensional sospechosa",
                message=scale_warn.message or "Revisá el sistema de unidades de la pieza.",
            )
        )
    else:
        checks.append(
            PreFlightCheckItem(
                code="unit_scale",
                severity=DiagnosticSeverity.OK,
                title="Escala y unidades",
                message=f"Diagonal {diag:.2f} compatible con {study.material.unit_system.value}.",
            )
        )

    # Near-incompressible locking warning
    if (
        mesh.element_type is ElementType.H8
        and study.h8_formulation is H8Formulation.STANDARD
        and study.material.poissons_ratio > 0.45
    ):
        checks.append(
            PreFlightCheckItem(
                code="volumetric_locking",
                severity=DiagnosticSeverity.WARNING,
                title="Riesgo de bloqueo volumétrico",
                message="Poisson > 0.45 con H8 estándar; activá B-bar o usá HEX20/C3D10.",
            )
        )

    fixed_dofs = np.empty(0, dtype=np.int32)
    free_dofs = total_dofs
    n_comp = 0
    free_modes = 0
    bc_ok = False
    has_band_clamp = bool(study.section_band and study.section_band.fix_lower_cap)

    try:
        resolved = resolve_regions(mesh, study.regions)
        fixed_dofs, prescribed = extract_dirichlet_dofs(
            mesh,
            resolved,
            study.supports,
            allow_underconstrained=has_band_clamp or study.soft_springs,
            regions=study.regions,
        )
        fixed_dofs, prescribed = resolve_section_band_dirichlet(
            mesh, study.section_band, fixed_dofs, prescribed
        )
        free_dofs = max(0, total_dofs - len(fixed_dofs))
        n_comp, free_modes, _ = detect_rigid_body_mechanisms(mesh, fixed_dofs)
        bc_ok = True

        # Check non-zero load vectors
        total_load_norm = 0.0
        for lc in study.load_cases:
            f_ext = assemble_load_vector(mesh, resolved, lc, material=study.material)
            total_load_norm += float(np.linalg.norm(f_ext))
        if total_load_norm == 0.0 and not bool(np.any(prescribed != 0.0)):
            checks.append(
                PreFlightCheckItem(
                    code="zero_loads",
                    severity=DiagnosticSeverity.WARNING,
                    title="Carga nula detectada",
                    message="Las cargas aplicadas suman cero; el desplazamiento será nulo.",
                )
            )
        else:
            checks.append(
                PreFlightCheckItem(
                    code="loads_valid",
                    severity=DiagnosticSeverity.OK,
                    title="Cargas aplicadas",
                    message=f"{len(study.load_cases)} caso(s) de carga resuelto(s) correctamente.",
                )
            )
    except (DomainValidationError, UnderconstrainedModelError) as exc:
        checks.append(
            PreFlightCheckItem(
                code="boundary_conditions",
                severity=DiagnosticSeverity.BLOCKING,
                title="Error en condiciones de contorno",
                message=exc.message,
            )
        )

    if bc_ok:
        if n_comp > 1:
            comp_sev = (
                DiagnosticSeverity.WARNING
                if study.soft_springs
                else DiagnosticSeverity.BLOCKING
            )
            checks.append(
                PreFlightCheckItem(
                    code="connected_components",
                    severity=comp_sev,
                    title="Componentes desconectados",
                    message=f"La malla tiene {n_comp} cuerpos separados (islas flotantes).",
                )
            )
        if free_modes > 0 and not study.soft_springs:
            checks.append(
                PreFlightCheckItem(
                    code="rigid_body_modes",
                    severity=DiagnosticSeverity.BLOCKING,
                    title="Mecanismo / cuerpo rígido libre",
                    message=(
                        f"Se detectaron {free_modes} modo(s) rígido(s) sin restringir "
                        "(por ejemplo, apoyos colineales o pieza suelta)."
                    ),
                )
            )
        elif free_modes > 0 and study.soft_springs:
            checks.append(
                PreFlightCheckItem(
                    code="rigid_body_modes",
                    severity=DiagnosticSeverity.WARNING,
                    title="Resortes blandos activos",
                    message=(
                        f"{free_modes} modo(s) rígido(s) estabilizado(s) con resortes blandos."
                    ),
                )
            )
        else:
            checks.append(
                PreFlightCheckItem(
                    code="rigid_body_modes",
                    severity=DiagnosticSeverity.OK,
                    title="Estabilidad estática",
                    message="0 modos de cuerpo rígido libres (sistema correctamente restringido).",
                )
            )

    # Rough sparse CSC + factorization RAM estimate
    nnz_per_dof = {"H8": 81, "HEX20": 243, "C3D4": 45, "C3D10": 135}.get(
        mesh.element_type.value, 81
    )
    est_bytes = free_dofs * nnz_per_dof * 16.0
    if free_dofs < _DIRECT_DOF_THRESHOLD:
        est_bytes *= 3.5
    estimated_memory_mb = max(0.1, est_bytes / (1024.0 * 1024.0))
    recommended_solver = "direct_splu" if free_dofs < _DIRECT_DOF_THRESHOLD else "pcg_pyamg"

    is_ready = not any(c.severity is DiagnosticSeverity.BLOCKING for c in checks)
    return PreFlightReport(
        is_ready=is_ready,
        element_type=mesh.element_type.value,
        node_count=n_nodes,
        element_count=n_elem,
        total_dofs=total_dofs,
        free_dofs=free_dofs,
        fixed_dofs=len(fixed_dofs),
        connected_components=n_comp,
        unrestrained_rigid_modes=free_modes,
        min_scaled_jacobian=min_sj,
        max_aspect_ratio=max_aspect,
        estimated_memory_mb=round(estimated_memory_mb, 2),
        recommended_solver=recommended_solver,
        checks=tuple(checks),
    )
