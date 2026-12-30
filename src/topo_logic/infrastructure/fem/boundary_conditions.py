"""Boundary region resolution, tributary-area Neumann loads, and Dirichlet DOF extraction."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray
from scipy.spatial import cKDTree

from topo_logic.domain.boundary import (
    BoundaryRegion,
    BoundingBoxSelector,
    CadFaceTagSelector,
    ForceLoad,
    GravityLoad,
    LoadCase,
    PlaneSelector,
    PointProximitySelector,
    PressureLoad,
    SupportBC,
    SupportType,
    SurfacePatchSelector,
    TorqueLoad,
    TriangleSetSelector,
)
from topo_logic.domain.exceptions import DomainValidationError, UnderconstrainedModelError
from topo_logic.domain.geometry import ElementType
from topo_logic.domain.materials import IsotropicMaterial
from topo_logic.domain.study import SectionBandConfig
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData


@dataclass(frozen=True)
class ResolvedRegion:
    """Volume node indices and exterior surface triangle indices matching a BoundaryRegion."""

    region_id: str
    node_indices: NDArray[np.int32]
    surface_triangle_indices: NDArray[np.int32]


def resolve_regions(
    mesh: VolumeMeshData, regions: tuple[BoundaryRegion, ...]
) -> dict[str, ResolvedRegion]:
    """Resolve client-agnostic BoundaryRegions onto volumetric mesh nodes and surface faces."""
    nodes = mesh.nodes
    tris = mesh.surface_triangles
    has_tris = len(tris) > 0
    tri_centroids = nodes[tris].mean(axis=1) if has_tris else np.empty((0, 3), dtype=np.float64)
    sample_tree: cKDTree | None = None
    tri_normals: NDArray[np.float64] = np.empty((0, 3), dtype=np.float64)
    avg_edge = 0.0
    if has_tris:
        v0 = nodes[tris[:, 0]]
        v1 = nodes[tris[:, 1]]
        v2 = nodes[tris[:, 2]]
        cross = np.cross(v1 - v0, v2 - v0)
        norms = np.linalg.norm(cross, axis=1)
        safe_norms = np.where(norms > 1e-18, norms, 1.0)
        tri_normals = cross / safe_norms[:, None]
        avg_edge = float(np.mean(np.linalg.norm(v1 - v0, axis=1)))

    resolved: dict[str, ResolvedRegion] = {}
    for region in regions:
        sel = region.selector
        if isinstance(sel, PlaneSelector):
            point = np.asarray(sel.point, dtype=np.float64)
            normal = np.asarray(sel.normal, dtype=np.float64)
            normal = normal / np.linalg.norm(normal)

            node_dist = np.abs((nodes - point) @ normal)
            node_indices = np.flatnonzero(node_dist <= sel.tolerance).astype(np.int32)

            if has_tris:
                v_dists = node_dist[tris]
                tri_mask = np.all(v_dists <= sel.tolerance, axis=1)
                # Also filter by centroid alignment and ignore faces with tiny projection if strict
                surf_indices = np.flatnonzero(tri_mask).astype(np.int32)
                if len(surf_indices) == 0 and len(node_indices) > 0:
                    tri_cent_dist = np.abs((tri_centroids - point) @ normal)
                    surf_indices = np.flatnonzero(tri_cent_dist <= sel.tolerance).astype(np.int32)
            else:
                surf_indices = np.empty(0, dtype=np.int32)

        elif isinstance(sel, BoundingBoxSelector):
            lo = np.asarray(sel.min_corner, dtype=np.float64)
            hi = np.asarray(sel.max_corner, dtype=np.float64)
            in_box = np.all((nodes >= lo) & (nodes <= hi), axis=1)
            node_indices = np.flatnonzero(in_box).astype(np.int32)
            if has_tris:
                tri_in_box = np.all(in_box[tris], axis=1)
                surf_indices = np.flatnonzero(tri_in_box).astype(np.int32)
            else:
                surf_indices = np.empty(0, dtype=np.int32)

        elif isinstance(sel, TriangleSetSelector):
            idx_arr = np.asarray(sel.triangle_indices, dtype=np.int32)
            if not has_tris or np.any(idx_arr >= len(tris)):
                raise DomainValidationError(
                    f"TriangleSetSelector in region '{region.id}' references out-of-range "
                    "surface triangle indices.",
                    details={"region_id": region.id, "surface_triangle_count": len(tris)},
                )
            surf_indices = np.unique(idx_arr).astype(np.int32)
            face_source = (
                mesh.surface_face_nodes[surf_indices]
                if mesh.surface_face_nodes is not None
                else tris[surf_indices]
            )
            node_indices = np.unique(face_source.ravel()).astype(np.int32)

        elif isinstance(sel, CadFaceTagSelector):
            if mesh.surface_face_tags is None or not has_tris:
                raise DomainValidationError(
                    f"Region '{region.id}' uses CadFaceTagSelector, but this mesh does not carry "
                    "native CAD face tags.",
                    details={"region_id": region.id},
                )
            tag_mask = np.isin(mesh.surface_face_tags, sel.face_tags)
            surf_indices = np.flatnonzero(tag_mask).astype(np.int32)
            face_source = (
                mesh.surface_face_nodes[surf_indices]
                if mesh.surface_face_nodes is not None
                else tris[surf_indices]
            )
            node_indices = (
                np.unique(face_source.ravel()).astype(np.int32)
                if len(surf_indices) > 0
                else np.empty(0, dtype=np.int32)
            )
        elif isinstance(sel, SurfacePatchSelector):
            if not has_tris:
                raise DomainValidationError(
                    f"Region '{region.id}' uses SurfacePatchSelector on a mesh "
                    "with zero surface triangles.",
                    details={"region_id": region.id},
                )
            pts = np.asarray(sel.sample_points, dtype=np.float64)
            s_norms = np.asarray(sel.sample_normals, dtype=np.float64)
            s_norm_len = np.linalg.norm(s_norms, axis=1)
            s_norms = s_norms / np.where(s_norm_len > 1e-18, s_norm_len, 1.0)[:, None]
            sample_tree = cKDTree(pts)
            dists, nearest = sample_tree.query(tri_centroids, workers=1)
            bbox_diag = float(np.linalg.norm(np.ptp(nodes, axis=0)))
            radius = max(sel.search_radius, 1.5 * avg_edge)
            close_mask = dists <= radius

            mean_norm = s_norms.mean(axis=0)
            mean_norm_len = float(np.linalg.norm(mean_norm))
            is_planar = False
            if mean_norm_len > 1e-12:
                mean_norm = mean_norm / mean_norm_len
                plane_span = float(np.ptp((pts - pts.mean(axis=0)) @ mean_norm))
                is_planar = bool(
                    float(np.min(s_norms @ mean_norm)) >= 0.995
                    and plane_span <= max(1e-3 * bbox_diag, 1e-5)
                )

            if is_planar and (
                mesh.element_type is not ElementType.H8
                or float(np.max(np.abs(mean_norm))) > 0.99
            ):
                plane_origin = pts.mean(axis=0)
                plane_dist = np.abs((tri_centroids - plane_origin) @ mean_norm)
                plane_tol = max(0.35 * avg_edge, 1e-3 * bbox_diag, 1e-5)
                planar_mask = (
                    close_mask
                    & (plane_dist <= plane_tol)
                    & ((tri_normals @ mean_norm) >= 0.85)
                )
                if np.any(planar_mask):
                    surf_indices = np.flatnonzero(planar_mask).astype(np.int32)
                elif np.any(close_mask):
                    dots = np.einsum("ij,ij->i", tri_normals, s_norms[nearest])
                    dot_thresh = 0.25 if mesh.element_type is ElementType.H8 else 0.50
                    aligned_mask = close_mask & (dots >= dot_thresh)
                    chosen_mask = aligned_mask if np.any(aligned_mask) else close_mask
                    surf_indices = np.flatnonzero(chosen_mask).astype(np.int32)
                else:
                    surf_indices = np.array([int(np.argmin(dists))], dtype=np.int32)
            elif np.any(close_mask):
                dots = np.einsum("ij,ij->i", tri_normals, s_norms[nearest])
                dot_thresh = 0.25 if mesh.element_type is ElementType.H8 else 0.50
                aligned_mask = close_mask & (dots >= dot_thresh)
                chosen_mask = aligned_mask if np.any(aligned_mask) else close_mask
                surf_indices = np.flatnonzero(chosen_mask).astype(np.int32)
            else:
                # Guarantee a deterministic fallback match when mesh is coarser than search_radius
                surf_indices = np.array([int(np.argmin(dists))], dtype=np.int32)
            if (
                mesh.element_type is ElementType.HEX20
                and mesh.surface_quads is not None
                and mesh.surface_tri_to_quad is not None
                and len(surf_indices) > 0
            ):
                q_ids = np.unique(mesh.surface_tri_to_quad[surf_indices])
                node_indices = np.unique(mesh.surface_quads[q_ids].ravel()).astype(np.int32)
            else:
                face_source = (
                    mesh.surface_face_nodes[surf_indices]
                    if mesh.surface_face_nodes is not None
                    else tris[surf_indices]
                )
                node_indices = np.unique(face_source.ravel()).astype(np.int32)
        elif isinstance(sel, PointProximitySelector):
            if len(nodes) == 0:
                node_indices = np.empty(0, dtype=np.int32)
            else:
                node_tree = cKDTree(nodes)
                hits = node_tree.query_ball_point(
                    np.asarray(sel.points, dtype=np.float64), sel.radius
                )
                collected: list[int] = []
                for h_list in hits:
                    collected.extend(h_list)
                if not collected:
                    _, nearest_ids = node_tree.query(np.asarray(sel.points, dtype=np.float64))
                    collected = np.atleast_1d(nearest_ids).astype(int).tolist()
                node_indices = np.unique(np.asarray(collected, dtype=np.int32))
            surf_indices = np.empty(0, dtype=np.int32)
        else:
            raise DomainValidationError(f"Unsupported selector type in region '{region.id}'.")

        if len(node_indices) == 0:
            raise DomainValidationError(
                f"BoundaryRegion '{region.name}' ({region.id}) matched zero volume mesh nodes.",
                details={"region_id": region.id},
            )

        resolved[region.id] = ResolvedRegion(
            region_id=region.id,
            node_indices=node_indices,
            surface_triangle_indices=surf_indices,
        )

    return resolved


def _resolve_support_normal_axis(
    support: SupportBC,
    region_def: BoundaryRegion | None,
) -> int:
    """Resolve dominant Cartesian normal axis index (0=X, 1=Y, 2=Z) for roller/symmetry."""
    if support.normal_axis is not None:
        return int(np.argmax(np.abs(np.asarray(support.normal_axis, dtype=np.float64))))
    if region_def is not None:
        sel = region_def.selector
        if isinstance(sel, PlaneSelector):
            return int(np.argmax(np.abs(np.asarray(sel.normal, dtype=np.float64))))
        if isinstance(sel, SurfacePatchSelector):
            mean_n = np.mean(np.asarray(sel.sample_normals, dtype=np.float64), axis=0)
            if float(np.linalg.norm(mean_n)) > 1e-12:
                return int(np.argmax(np.abs(mean_n)))
    return int(np.argmax(np.asarray(support.restrained_dofs, dtype=np.int32)))


def extract_dirichlet_dofs(
    mesh: VolumeMeshData,
    resolved_regions: dict[str, ResolvedRegion],
    supports: tuple[SupportBC, ...],
    *,
    allow_underconstrained: bool = False,
    regions: tuple[BoundaryRegion, ...] = (),
) -> tuple[NDArray[np.int32], NDArray[np.float64]]:
    """Map SupportBC definitions into unique restrained DOF indices and prescribed values."""
    region_defs = {r.id: r for r in regions}
    dof_values: dict[int, float] = {}
    restrained_axes = [False, False, False]

    for support in supports:
        region = resolved_regions[support.region_id]
        if support.support_type in (SupportType.ROLLER, SupportType.SYMMETRY):
            norm_axis = _resolve_support_normal_axis(
                support, region_defs.get(support.region_id)
            )
            restrained_axes[norm_axis] = True
            dofs = 3 * region.node_indices + norm_axis
            for dof in dofs:
                dof_values[int(dof)] = 0.0
            continue

        if support.support_type is SupportType.PINNED:
            active_dofs = (True, True, True)
            presc_vals = (0.0, 0.0, 0.0)
        else:
            active_dofs = support.restrained_dofs
            presc_vals = support.prescribed_displacement

        for axis in range(3):
            if not active_dofs[axis]:
                continue
            restrained_axes[axis] = True
            val = float(presc_vals[axis])
            dofs = 3 * region.node_indices + axis
            for dof in dofs:
                dof_values[int(dof)] = val

    if not allow_underconstrained and (len(dof_values) < 6 or not all(restrained_axes)):
        raise UnderconstrainedModelError(
            "Model is underconstrained: at least 6 total DOFs across all 3 translational axes "
            "must be restrained to eliminate 3D rigid-body modes.",
            details={
                "restrained_dof_count": len(dof_values),
                "restrained_axes": restrained_axes,
            },
        )

    sorted_dofs = np.array(sorted(dof_values.keys()), dtype=np.int32)
    prescribed = np.array([dof_values[int(d)] for d in sorted_dofs], dtype=np.float64)
    return sorted_dofs, prescribed


def resolve_section_band_dirichlet(
    mesh: VolumeMeshData,
    band: SectionBandConfig | None,
    fixed_dofs: NDArray[np.int32],
    prescribed_vals: NDArray[np.float64],
) -> tuple[NDArray[np.int32], NDArray[np.float64]]:
    """Augment fixed DOFs with lower-cap clamping when SectionBandConfig.fix_lower_cap is set."""
    if band is None or not band.fix_lower_cap:
        return fixed_dofs, prescribed_vals

    ax = {"X": 0, "Y": 1, "Z": 2}[band.axis.value]
    bbox_span = float(np.ptp(mesh.nodes[:, ax]))
    tol = max(1e-6, 1e-4 * bbox_span)
    lower_nodes = np.flatnonzero(mesh.nodes[:, ax] <= band.plane1_coord + tol).astype(np.int32)
    if len(lower_nodes) == 0:
        raise DomainValidationError(
            "SectionBand lower cap matched zero volume mesh nodes.",
            details={"axis": band.axis.value, "plane1_coord": band.plane1_coord},
        )

    lower_dofs = (
        3 * lower_nodes[:, None] + np.arange(3, dtype=np.int32)[None, :]
    ).ravel().astype(np.int32)
    dof_map: dict[int, float] = {
        int(d): float(v) for d, v in zip(fixed_dofs.tolist(), prescribed_vals.tolist(), strict=True)
    }
    for d in lower_dofs.tolist():
        dof_map.setdefault(int(d), 0.0)

    if len(dof_map) < 6:
        raise UnderconstrainedModelError(
            "Model is underconstrained even after SectionBand lower-cap clamping.",
            details={"restrained_dof_count": len(dof_map)},
        )

    sorted_dofs = np.array(sorted(dof_map.keys()), dtype=np.int32)
    prescribed = np.array([dof_map[int(d)] for d in sorted_dofs], dtype=np.float64)
    return sorted_dofs, prescribed


def build_rigid_body_basis(nodes: NDArray[np.float64]) -> NDArray[np.float64]:
    """Build an orthonormal (3*N, k<=6) basis of 3D rigid-body translations and rotations."""
    n_nodes = len(nodes)
    if n_nodes == 0:
        return np.empty((0, 0), dtype=np.float64)

    center = np.mean(nodes, axis=0)
    rel = nodes - center[None, :]
    raw = np.zeros((3 * n_nodes, 6), dtype=np.float64)
    raw[0::3, 0] = 1.0
    raw[1::3, 1] = 1.0
    raw[2::3, 2] = 1.0

    # Rotations about centroid: e_x x r = [0,-rz,ry], e_y x r = [rz,0,-rx], e_z x r = [-ry,rx,0]
    raw[1::3, 3] = -rel[:, 2]
    raw[2::3, 3] = rel[:, 1]
    raw[0::3, 4] = rel[:, 2]
    raw[2::3, 4] = -rel[:, 0]
    raw[0::3, 5] = -rel[:, 1]
    raw[1::3, 5] = rel[:, 0]

    q_mat, r_mat = np.linalg.qr(raw, mode="reduced")
    diag_r = np.abs(np.diag(r_mat))
    thresh = 1e-12 * max(float(np.max(diag_r)), 1.0)
    keep = diag_r > thresh
    return np.asarray(q_mat[:, keep], dtype=np.float64)


def project_out_rigid_body_modes(
    vec: NDArray[np.float64],
    q_basis: NDArray[np.float64],
) -> NDArray[np.float64]:
    """Remove rigid-body net force/moment or drift components orthogonal to q_basis."""
    if q_basis.shape[1] == 0:
        return vec.copy()
    return np.asarray(vec - q_basis @ (q_basis.T @ vec), dtype=np.float64)


def _apply_gravity_load(
    mesh: VolumeMeshData,
    material: IsotropicMaterial | None,
    acceleration_vector: tuple[float, float, float],
    f_ext: NDArray[np.float64],
) -> None:
    """Distribute exact body weight rho * V_e * a equally across element corner nodes."""
    if material is None:
        raise DomainValidationError("GravityLoad requires material density to be supplied.")
    if len(mesh.elements) == 0:
        return
    accel = np.asarray(acceleration_vector, dtype=np.float64)
    rho = float(material.density)
    n_elem = len(mesh.elements)

    if (
        mesh.element_type in (ElementType.H8, ElementType.HEX20)
        and mesh.voxel_pitch is not None
    ):
        hx, hy, hz = mesh.voxel_pitch
        elem_vols = np.full(n_elem, hx * hy * hz, dtype=np.float64)
        corner_nodes = mesh.elements[:, :8]
    elif mesh.element_type in (ElementType.C3D4, ElementType.C3D10):
        c = mesh.nodes[mesh.elements[:, :4]]
        det = np.einsum(
            "ij,ij->i", c[:, 1] - c[:, 0], np.cross(c[:, 2] - c[:, 0], c[:, 3] - c[:, 0])
        )
        elem_vols = np.abs(det) / 6.0
        corner_nodes = mesh.elements[:, :4]
    else:
        c = mesh.nodes[mesh.elements[:, :8]]
        v01 = c[:, 1] - c[:, 0]
        v03 = c[:, 3] - c[:, 0]
        v04 = c[:, 4] - c[:, 0]
        elem_vols = np.abs(np.einsum("ij,ij->i", v01, np.cross(v03, v04)))
        corner_nodes = mesh.elements[:, :8]

    k = corner_nodes.shape[1]
    nodal_w = (rho * elem_vols / k)[:, None] * accel[None, :]  # (n_elem, 3)
    for local_idx in range(k):
        nids = corner_nodes[:, local_idx]
        np.add.at(f_ext, 3 * nids, nodal_w[:, 0])
        np.add.at(f_ext, 3 * nids + 1, nodal_w[:, 1])
        np.add.at(f_ext, 3 * nids + 2, nodal_w[:, 2])


def assemble_load_vector(
    mesh: VolumeMeshData,
    resolved_regions: dict[str, ResolvedRegion],
    load_case: LoadCase,
    *,
    material: IsotropicMaterial | None = None,
) -> NDArray[np.float64]:
    """Assemble global nodal load vector f_ext using tributary-area surface integration."""
    ndof = 3 * len(mesh.nodes)
    f_ext = np.zeros(ndof, dtype=np.float64)

    for load in load_case.loads:
        if isinstance(load, GravityLoad):
            _apply_gravity_load(mesh, material, load.acceleration_vector, f_ext)
            continue
        region = resolved_regions[load.region_id]
        if isinstance(load, ForceLoad):
            _apply_force_load(mesh, region, np.asarray(load.force_vector, dtype=np.float64), f_ext)
        elif isinstance(load, PressureLoad):
            _apply_pressure_load(mesh, region, load.magnitude, f_ext)
        elif isinstance(load, TorqueLoad):
            _apply_torque_load(mesh, region, load, f_ext)
        else:
            raise DomainValidationError(
                f"Unsupported load definition in load case '{load_case.id}'."
            )

    return f_ext


def _extract_consistent_face_patches(
    mesh: VolumeMeshData,
    tri_idx: NDArray[np.int32],
) -> list[tuple[NDArray[np.int32], NDArray[np.float64], NDArray[np.float64]]]:
    """Return (node_groups (M, K), outward_area_vectors (M, 3), nodal_weights (K,))."""
    if len(tri_idx) == 0:
        return []

    patches: list[tuple[NDArray[np.int32], NDArray[np.float64], NDArray[np.float64]]] = []

    if mesh.element_type is ElementType.C3D10 and mesh.surface_face_nodes is not None:
        t6 = mesh.surface_face_nodes[tri_idx]
        p0 = mesh.nodes[t6[:, 0]]
        p1 = mesh.nodes[t6[:, 1]]
        p2 = mesh.nodes[t6[:, 2]]
        area_vecs = 0.5 * np.cross(p1 - p0, p2 - p0)
        # Consistent quadratic T6 shape-function integral: 0 on corners, 1/3 area on midsides
        patches.append(
            (t6[:, 3:6], area_vecs, np.full(3, 1.0 / 3.0, dtype=np.float64))
        )
        return patches

    remaining_tris = tri_idx
    if (
        mesh.element_type in (ElementType.H8, ElementType.HEX20)
        and mesh.surface_quads is not None
        and mesh.surface_tri_to_quad is not None
    ):
        quad_ids = mesh.surface_tri_to_quad[tri_idx]
        uniq_q, counts = np.unique(quad_ids, return_counts=True)
        complete_quads = uniq_q[counts == 2]
        if len(complete_quads) > 0:
            quad_nodes = mesh.surface_quads[complete_quads]
            q0 = mesh.nodes[quad_nodes[:, 0]]
            q1 = mesh.nodes[quad_nodes[:, 1]]
            q2 = mesh.nodes[quad_nodes[:, 2]]
            q3 = mesh.nodes[quad_nodes[:, 3]]
            quad_area_vecs = 0.5 * (
                np.cross(q1 - q0, q2 - q0) + np.cross(q2 - q0, q3 - q0)
            )
            if mesh.element_type is ElementType.HEX20 and quad_nodes.shape[1] == 8:
                # Consistent Serendipity Q8 traction weights: -1/12 corners, +1/3 midsides
                w8 = np.array(
                    [-1.0 / 12.0, -1.0 / 12.0, -1.0 / 12.0, -1.0 / 12.0,
                     1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0],
                    dtype=np.float64,
                )
                patches.append((quad_nodes, quad_area_vecs, w8))
            else:
                patches.append(
                    (quad_nodes[:, :4], quad_area_vecs, np.full(4, 0.25, dtype=np.float64))
                )
            in_complete = np.isin(quad_ids, complete_quads)
            remaining_tris = tri_idx[~in_complete]

    if len(remaining_tris) > 0:
        tris = mesh.surface_triangles[remaining_tris]
        p0 = mesh.nodes[tris[:, 0]]
        p1 = mesh.nodes[tris[:, 1]]
        p2 = mesh.nodes[tris[:, 2]]
        patches.append(
            (tris, 0.5 * np.cross(p1 - p0, p2 - p0), np.full(3, 1.0 / 3.0, dtype=np.float64))
        )

    return patches


def _apply_force_load(
    mesh: VolumeMeshData,
    region: ResolvedRegion,
    force_vector: NDArray[np.float64],
    f_ext: NDArray[np.float64],
) -> None:
    patches = _extract_consistent_face_patches(mesh, region.surface_triangle_indices)
    if patches:
        patch_areas = [np.linalg.norm(area_vecs, axis=1) for _, area_vecs, _ in patches]
        total_area = float(sum(float(np.sum(a)) for a in patch_areas))
        if total_area > 0.0:
            for (node_groups, _, col_w), areas in zip(patches, patch_areas, strict=True):
                area_share = areas / total_area
                for col in range(node_groups.shape[1]):
                    nw = (area_share * col_w[col])[:, None] * force_vector[None, :]
                    np.add.at(f_ext, 3 * node_groups[:, col], nw[:, 0])
                    np.add.at(f_ext, 3 * node_groups[:, col] + 1, nw[:, 1])
                    np.add.at(f_ext, 3 * node_groups[:, col] + 2, nw[:, 2])
            return

    # Fallback when region represents interior nodes without exterior triangles
    n_count = len(region.node_indices)
    per_node = force_vector / float(n_count)
    f_ext[3 * region.node_indices] += per_node[0]
    f_ext[3 * region.node_indices + 1] += per_node[1]
    f_ext[3 * region.node_indices + 2] += per_node[2]


def _apply_pressure_load(
    mesh: VolumeMeshData,
    region: ResolvedRegion,
    magnitude: float,
    f_ext: NDArray[np.float64],
) -> None:
    patches = _extract_consistent_face_patches(mesh, region.surface_triangle_indices)
    if not patches:
        raise DomainValidationError(
            f"PressureLoad on region '{region.region_id}' requires exterior surface triangles.",
            details={"region_id": region.region_id},
        )

    for node_groups, area_vecs, col_w in patches:
        for col in range(node_groups.shape[1]):
            # Outward area vector; positive pressure pushes inward (-normal)
            per_node_force = (-magnitude * col_w[col]) * area_vecs
            np.add.at(f_ext, 3 * node_groups[:, col], per_node_force[:, 0])
            np.add.at(f_ext, 3 * node_groups[:, col] + 1, per_node_force[:, 1])
            np.add.at(f_ext, 3 * node_groups[:, col] + 2, per_node_force[:, 2])


def _apply_torque_load(
    mesh: VolumeMeshData,
    region: ResolvedRegion,
    load: TorqueLoad,
    f_ext: NDArray[np.float64],
) -> None:
    """Apply pure torsional couple T using tributary area-weighted tangential nodal forces."""
    patches = _extract_consistent_face_patches(mesh, region.surface_triangle_indices)
    if not patches:
        raise DomainValidationError(
            f"TorqueLoad on region '{region.region_id}' requires exterior surface triangles.",
            details={"region_id": region.region_id},
        )

    nodal_weights: dict[int, float] = {}
    net_area_vec = np.zeros(3, dtype=np.float64)
    for node_groups, area_vecs, col_w in patches:
        areas = np.linalg.norm(area_vecs, axis=1)
        net_area_vec += np.sum(area_vecs, axis=0)
        # Use strictly positive weights for polar moment integration (midsides on Q8)
        eff_cols: tuple[int, ...]
        if node_groups.shape[1] == 8 and np.any(col_w < 0.0):
            eff_cols = (4, 5, 6, 7)
            eff_w = 0.25
        else:
            eff_cols = tuple(range(node_groups.shape[1]))
            eff_w = 1.0 / float(node_groups.shape[1])
        share = areas * eff_w
        for col in eff_cols:
            col_nodes = node_groups[:, col]
            for idx_pos in range(len(col_nodes)):
                nid = int(col_nodes[idx_pos])
                nodal_weights[nid] = nodal_weights.get(nid, 0.0) + float(share[idx_pos])

    node_ids = np.array(sorted(nodal_weights.keys()), dtype=np.int32)
    weights = np.array([nodal_weights[int(nid)] for nid in node_ids], dtype=np.float64)
    total_w = float(np.sum(weights))
    if len(node_ids) < 2 or total_w <= 0.0:
        raise DomainValidationError(
            f"TorqueLoad on region '{region.region_id}' requires non-degenerate surface area.",
            details={"region_id": region.region_id},
        )

    pts = mesh.nodes[node_ids]
    centroid = (
        np.asarray(load.origin, dtype=np.float64)
        if load.origin is not None
        else np.sum(pts * weights[:, None], axis=0) / total_w
    )

    raw_axis = np.asarray(load.axis, dtype=np.float64) if load.axis is not None else net_area_vec
    axis_norm = float(np.linalg.norm(raw_axis))
    if axis_norm <= 1e-18:
        raise DomainValidationError(
            f"Could not infer rotation axis for TorqueLoad on region '{region.region_id}'. "
            "Specify torque axis explicitly.",
            details={"region_id": region.region_id},
        )
    a_hat = raw_axis / axis_norm

    rel = pts - centroid[None, :]
    radial = rel - np.outer(rel @ a_hat, a_hat)
    tangential = np.cross(a_hat[None, :], radial)
    r_sq = np.einsum("ij,ij->i", radial, radial)
    denom = float(np.sum(weights * r_sq))
    if denom <= 1e-18:
        raise DomainValidationError(
            f"TorqueLoad on region '{region.region_id}' has zero polar moment of inertia "
            "about the rotation axis.",
            details={"region_id": region.region_id},
        )

    nodal_forces = (load.torque_magnitude / denom) * weights[:, None] * tangential
    np.add.at(f_ext, 3 * node_ids, nodal_forces[:, 0])
    np.add.at(f_ext, 3 * node_ids + 1, nodal_forces[:, 1])
    np.add.at(f_ext, 3 * node_ids + 2, nodal_forces[:, 2])
