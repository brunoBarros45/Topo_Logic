"""FEM stress recovery, global equilibrium verification, and Float32 binary field packing."""

from __future__ import annotations

import io

import numpy as np
import scipy.sparse as sp
from numpy.typing import NDArray
from scipy.spatial import cKDTree

from topo_logic.domain.geometry import ElementType
from topo_logic.domain.materials import IsotropicMaterial
from topo_logic.domain.results import EquilibriumCheck, FieldStats
from topo_logic.domain.units import UnitSystem
from topo_logic.infrastructure.fem.elasticity import (
    _assemble_b_from_dnds,
    c3d4_batch_b_and_vol,
    c3d10_gauss_batches,
    constitutive_matrix_for_material,
    h8_b_matrix_at_center,
    h8_general_stiffness_and_center_b,
    hex20_ref_derivatives,
)
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData


def compute_von_mises(stress_voigt: NDArray[np.float64]) -> NDArray[np.float64]:
    """Compute Von Mises stress from Voigt [xx, yy, zz, yz, xz, xy] stress rows."""
    sx = stress_voigt[..., 0]
    sy = stress_voigt[..., 1]
    sz = stress_voigt[..., 2]
    tyz = stress_voigt[..., 3]
    txz = stress_voigt[..., 4]
    txy = stress_voigt[..., 5]
    val = 0.5 * (
        (sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2 + 6.0 * (txy**2 + tyz**2 + txz**2)
    )
    return np.sqrt(np.maximum(val, 0.0))


def compute_scientific_stress_strain_fields(
    nodal_stress: NDArray[np.float64],
    d_matrix: NDArray[np.float64],
) -> dict[str, NDArray[np.float64]]:
    """Compute principal stresses (s1>=s2>=s3), Tresca shear, and equivalent strain."""
    n_nodes = len(nodal_stress)
    if n_nodes == 0:
        empty = np.empty(0, dtype=np.float64)
        return {
            "sigma_1": empty,
            "sigma_2": empty,
            "sigma_3": empty,
            "tresca_shear": empty,
            "equivalent_strain": empty,
        }

    tensors = np.zeros((n_nodes, 3, 3), dtype=np.float64)
    tensors[:, 0, 0] = nodal_stress[:, 0]
    tensors[:, 1, 1] = nodal_stress[:, 1]
    tensors[:, 2, 2] = nodal_stress[:, 2]
    tensors[:, 1, 2] = tensors[:, 2, 1] = nodal_stress[:, 3]
    tensors[:, 0, 2] = tensors[:, 2, 0] = nodal_stress[:, 4]
    tensors[:, 0, 1] = tensors[:, 1, 0] = nodal_stress[:, 5]

    eigvals = np.linalg.eigvalsh(tensors)  # ascending: [s3, s2, s1]
    sigma_3 = eigvals[:, 0]
    sigma_2 = eigvals[:, 1]
    sigma_1 = eigvals[:, 2]
    tresca_shear = 0.5 * (sigma_1 - sigma_3)

    s_mat = np.linalg.inv(d_matrix)
    strain_voigt = nodal_stress @ s_mat.T
    exx = strain_voigt[:, 0]
    eyy = strain_voigt[:, 1]
    ezz = strain_voigt[:, 2]
    eyz = 0.5 * strain_voigt[:, 3]
    exz = 0.5 * strain_voigt[:, 4]
    exy = 0.5 * strain_voigt[:, 5]
    eq_strain = np.sqrt(
        np.maximum(
            (2.0 / 3.0)
            * (exx**2 + eyy**2 + ezz**2 + 2.0 * (eyz**2 + exz**2 + exy**2)),
            0.0,
        )
    )
    return {
        "sigma_1": sigma_1,
        "sigma_2": sigma_2,
        "sigma_3": sigma_3,
        "tresca_shear": tresca_shear,
        "equivalent_strain": eq_strain,
    }


def recover_unaveraged_peak_von_mises(
    mesh: VolumeMeshData,
    material: IsotropicMaterial,
    u_global: NDArray[np.float64],
    element_d_matrices: NDArray[np.float64] | None = None,
) -> NDArray[np.float64]:
    """Conservatively project element peak Von Mises stress onto incident nodes (max)."""
    n_nodes = len(mesh.nodes)
    n_elem = len(mesh.elements)
    if n_nodes == 0 or n_elem == 0:
        return np.zeros(n_nodes, dtype=np.float64)

    d_matrix = constitutive_matrix_for_material(material)
    dofs_per_elem = 3 * mesh.elements.shape[1]
    edof = (
        3 * mesh.elements[:, :, None] + np.arange(3, dtype=np.int32)[None, None, :]
    ).reshape(n_elem, dofs_per_elem)
    u_elem = u_global[edof]

    if mesh.element_type is ElementType.H8 and mesh.voxel_pitch is not None:
        hx, hy, hz = mesh.voxel_pitch
        b_center = h8_b_matrix_at_center(hx, hy, hz)
        if element_d_matrices is not None:
            elem_stress = np.einsum("eij,ej->ei", element_d_matrices, u_elem @ b_center.T)
        else:
            elem_stress = u_elem @ (d_matrix @ b_center).T
        elem_vm = compute_von_mises(elem_stress)
    elif mesh.element_type is ElementType.C3D4:
        b_mats, _ = c3d4_batch_b_and_vol(mesh.nodes[mesh.elements])
        if element_d_matrices is not None:
            elem_stress = np.einsum("eij,ejk,ek->ei", element_d_matrices, b_mats, u_elem)
        else:
            elem_stress = np.einsum("ij,ejk,ek->ei", d_matrix, b_mats, u_elem)
        elem_vm = compute_von_mises(elem_stress)
    elif mesh.element_type is ElementType.C3D10:
        coords_all = mesh.nodes[mesh.elements]
        elem_vm = np.zeros(n_elem, dtype=np.float64)
        for b_mats, _dv in c3d10_gauss_batches(coords_all):
            if element_d_matrices is not None:
                sigma_g = np.einsum("eij,ejk,ek->ei", element_d_matrices, b_mats, u_elem)
            else:
                sigma_g = np.einsum("ij,ejk,ek->ei", d_matrix, b_mats, u_elem)
            elem_vm = np.maximum(elem_vm, compute_von_mises(sigma_g))
    else:
        elem_vm = np.zeros(n_elem, dtype=np.float64)
        for e_idx in range(n_elem):
            coords = mesh.nodes[mesh.elements[e_idx]]
            d_e = element_d_matrices[e_idx] if element_d_matrices is not None else d_matrix
            if mesh.element_type is ElementType.HEX20:
                dn_ref = hex20_ref_derivatives(0.0, 0.0, 0.0)
                jac = dn_ref @ coords
                b_mat = _assemble_b_from_dnds(np.linalg.solve(jac, dn_ref))
            else:
                _, b_mat, _ = h8_general_stiffness_and_center_b(coords, d_e)
            sig = d_e @ (b_mat @ u_elem[e_idx])
            elem_vm[e_idx] = float(compute_von_mises(sig))

    nodal_peak = np.zeros(n_nodes, dtype=np.float64)
    k = mesh.elements.shape[1]
    np.maximum.at(nodal_peak, mesh.elements.ravel(), np.repeat(elem_vm, k))
    return nodal_peak


def sample_field_along_path(
    mesh: VolumeMeshData,
    field_values: NDArray[np.float32],
    point_a: tuple[float, float, float],
    point_b: tuple[float, float, float],
    n_samples: int = 40,
) -> list[dict[str, float | list[float]]]:
    """Interpolate a nodal scalar field along segment A -> B using k=4 IDW."""
    pa = np.asarray(point_a, dtype=np.float64)
    pb = np.asarray(point_b, dtype=np.float64)
    total_len = float(np.linalg.norm(pb - pa))
    count = max(2, min(200, int(n_samples)))
    ts = np.linspace(0.0, 1.0, count)
    pts = pa[None, :] + ts[:, None] * (pb - pa)[None, :]

    k = min(4, len(mesh.nodes))
    tree = cKDTree(mesh.nodes)
    dists, indices = tree.query(pts, k=k)
    if k == 1:
        dists = dists[:, None]
        indices = indices[:, None]

    out: list[dict[str, float | list[float]]] = []
    for i in range(count):
        d = np.asarray(dists[i], dtype=np.float64)
        idx = np.asarray(indices[i], dtype=np.int32)
        if float(d[0]) <= 1e-12:
            val = float(field_values[idx[0]])
        else:
            w = 1.0 / np.maximum(d, 1e-12)
            val = float(np.dot(w, field_values[idx].astype(np.float64)) / np.sum(w))
        out.append(
            {
                "distance": float(ts[i] * total_len),
                "position": [float(pts[i, 0]), float(pts[i, 1]), float(pts[i, 2])],
                "value": val,
            }
        )
    return out


def compute_field_histogram(
    values: NDArray[np.float32],
    bins: int = 16,
) -> list[dict[str, float | int]]:
    """Compute histogram buckets for any nodal scalar field."""
    if len(values) == 0:
        return []
    vals = np.asarray(values, dtype=np.float64)
    lo = float(np.min(vals))
    hi = float(np.max(vals))
    if abs(hi - lo) < 1e-12:
        lo -= 1e-6
        hi += 1e-6
    counts, edges = np.histogram(vals, bins=max(1, min(64, int(bins))), range=(lo, hi))
    return [
        {"bin_start": float(edges[i]), "bin_end": float(edges[i + 1]), "count": int(counts[i])}
        for i in range(len(counts))
    ]


def recover_nodal_stresses(
    mesh: VolumeMeshData,
    material: IsotropicMaterial,
    u_global: NDArray[np.float64],
    element_d_matrices: NDArray[np.float64] | None = None,
) -> tuple[NDArray[np.float64], NDArray[np.float64]]:
    """Recover volume-averaged nodal Cauchy stresses and Von Mises equivalent stress."""
    n_nodes = len(mesh.nodes)
    n_elem = len(mesh.elements)
    d_matrix = constitutive_matrix_for_material(material)
    dofs_per_elem = 3 * mesh.elements.shape[1]
    edof = (
        3 * mesh.elements[:, :, None] + np.arange(3, dtype=np.int32)[None, None, :]
    ).reshape(n_elem, dofs_per_elem)
    u_elem = u_global[edof]  # (N_elem, dofs_per_elem)

    nodal_stress_acc = np.zeros((n_nodes, 6), dtype=np.float64)
    nodal_vol_acc = np.zeros(n_nodes, dtype=np.float64)

    if mesh.element_type is ElementType.H8 and mesh.voxel_pitch is not None:
        hx, hy, hz = mesh.voxel_pitch
        b_center = h8_b_matrix_at_center(hx, hy, hz)
        elem_vol = hx * hy * hz
        if element_d_matrices is not None:
            strains = u_elem @ b_center.T
            elem_stress = np.einsum("eij,ej->ei", element_d_matrices, strains)
        else:
            db = d_matrix @ b_center  # (6, 24)
            elem_stress = u_elem @ db.T  # (N_elem, 6)
        weighted = elem_stress * elem_vol
        for local_node in range(8):
            node_ids = mesh.elements[:, local_node]
            np.add.at(nodal_stress_acc, node_ids, weighted)
            np.add.at(nodal_vol_acc, node_ids, elem_vol)
    elif mesh.element_type is ElementType.C3D4:
        coords_all = mesh.nodes[mesh.elements]
        b_mats, vols = c3d4_batch_b_and_vol(coords_all)
        if element_d_matrices is not None:
            elem_stress = np.einsum("eij,ejk,ek->ei", element_d_matrices, b_mats, u_elem)
        else:
            elem_stress = np.einsum("ij,ejk,ek->ei", d_matrix, b_mats, u_elem)
        weighted = elem_stress * vols[:, None]
        for local_node in range(4):
            node_ids = mesh.elements[:, local_node]
            np.add.at(nodal_stress_acc, node_ids, weighted)
            np.add.at(nodal_vol_acc, node_ids, vols)
    elif mesh.element_type is ElementType.C3D10:
        coords_all = mesh.nodes[mesh.elements]
        weighted = np.zeros((n_elem, 6), dtype=np.float64)
        vols = np.zeros(n_elem, dtype=np.float64)
        for b_mats, dv in c3d10_gauss_batches(coords_all):
            if element_d_matrices is not None:
                sigma_g = np.einsum("eij,ejk,ek->ei", element_d_matrices, b_mats, u_elem)
            else:
                sigma_g = np.einsum("ij,ejk,ek->ei", d_matrix, b_mats, u_elem)
            weighted += sigma_g * dv[:, None]
            vols += dv
        for local_node in range(10):
            node_ids = mesh.elements[:, local_node]
            np.add.at(nodal_stress_acc, node_ids, weighted)
            np.add.at(nodal_vol_acc, node_ids, vols)
    elif mesh.element_type is ElementType.HEX20:
        gp = 1.0 / np.sqrt(3.0)
        if mesh.voxel_pitch is not None:
            hx, hy, hz = mesh.voxel_pitch
            det_j = (hx * hy * hz) / 8.0
            scale_vec = np.array([[2.0 / hx], [2.0 / hy], [2.0 / hz]], dtype=np.float64)
            weighted = np.zeros((n_elem, 6), dtype=np.float64)
            elem_vol = hx * hy * hz
            for xi in (-gp, gp):
                for eta in (-gp, gp):
                    for zeta in (-gp, gp):
                        b_mat = _assemble_b_from_dnds(
                            hex20_ref_derivatives(xi, eta, zeta) * scale_vec
                        )
                        if element_d_matrices is not None:
                            strains = u_elem @ b_mat.T
                            weighted += (
                                np.einsum("eij,ej->ei", element_d_matrices, strains) * det_j
                            )
                        else:
                            db = d_matrix @ b_mat
                            weighted += (u_elem @ db.T) * det_j
            for local_node in range(20):
                node_ids = mesh.elements[:, local_node]
                np.add.at(nodal_stress_acc, node_ids, weighted)
                np.add.at(nodal_vol_acc, node_ids, elem_vol)
        else:
            for e_idx in range(n_elem):
                elem_nodes = mesh.elements[e_idx]
                coords = mesh.nodes[elem_nodes]
                ue = u_elem[e_idx]
                d_e = element_d_matrices[e_idx] if element_d_matrices is not None else d_matrix
                sig_acc = np.zeros(6, dtype=np.float64)
                vol_acc = 0.0
                for xi in (-gp, gp):
                    for eta in (-gp, gp):
                        for zeta in (-gp, gp):
                            dn_ref = hex20_ref_derivatives(xi, eta, zeta)
                            jac = dn_ref @ coords
                            det_j = float(np.linalg.det(jac))
                            b_mat = _assemble_b_from_dnds(np.linalg.solve(jac, dn_ref))
                            sig_acc += (d_e @ (b_mat @ ue)) * det_j
                            vol_acc += det_j
                nodal_stress_acc[elem_nodes] += sig_acc
                nodal_vol_acc[elem_nodes] += vol_acc
    else:
        for e_idx in range(n_elem):
            elem_nodes = mesh.elements[e_idx]
            coords = mesh.nodes[elem_nodes]
            ue = u_elem[e_idx]
            d_e = element_d_matrices[e_idx] if element_d_matrices is not None else d_matrix
            _, b_mat, vol = h8_general_stiffness_and_center_b(coords, d_e)
            elem_stress = d_e @ (b_mat @ ue)

            nodal_stress_acc[elem_nodes] += elem_stress * vol
            nodal_vol_acc[elem_nodes] += vol

    safe_vol = np.where(nodal_vol_acc > 0.0, nodal_vol_acc, 1.0)
    nodal_stress = nodal_stress_acc / safe_vol[:, None]
    nodal_vm = compute_von_mises(nodal_stress)
    return nodal_stress, nodal_vm


def compute_equilibrium_check(
    mesh: VolumeMeshData,
    k_global: sp.csc_matrix,
    u_global: NDArray[np.float64],
    f_ext: NDArray[np.float64],
    fixed_dofs: NDArray[np.int32],
) -> EquilibriumCheck:
    """Verify global force and moment static equilibrium R + f_ext == 0."""
    residual_all = np.asarray(k_global @ u_global - f_ext, dtype=np.float64)
    reactions = np.zeros_like(residual_all)
    reactions[fixed_dofs] = residual_all[fixed_dofs]

    # Applied nodal forces on free DOFs + prescribed external loads
    # Note: external forces on fixed DOFs are absorbed into reactions when reporting R + f_ext.
    # On free DOFs: K_ff*u_f + K_fc*u_c = f_f; on fixed DOFs: R_c = (K*u)_c - f_c.
    # Thus R_c + f_c = (K*u)_c and 0 + f_f = (K*u)_f within solver tolerance.
    total_nodal = (reactions + f_ext).reshape(-1, 3)
    force_residual_vec = np.sum(total_nodal, axis=0)
    force_residual_norm = float(np.linalg.norm(force_residual_vec))

    # Measure applied load magnitude on free DOFs (or total external force norm if non-zero)
    f_nodal = f_ext.reshape(-1, 3)
    applied_force_norm = float(np.linalg.norm(f_ext))
    if applied_force_norm == 0.0:
        applied_force_norm = float(np.linalg.norm(total_nodal))

    relative_error = (
        force_residual_norm / applied_force_norm if applied_force_norm > 0.0 else 0.0
    )

    moments = np.cross(mesh.nodes, total_nodal)
    moment_residual_norm = float(np.linalg.norm(np.sum(moments, axis=0)))
    if np.sum(np.linalg.norm(f_nodal, axis=1)) == 0.0 and relative_error == 0.0:
        is_balanced = True
    else:
        is_balanced = relative_error < 1e-6

    return EquilibriumCheck(
        force_residual_norm=force_residual_norm,
        applied_force_norm=applied_force_norm,
        relative_force_error=relative_error,
        moment_residual_norm=moment_residual_norm,
        is_balanced=is_balanced,
    )


def summarize_field(values: NDArray[np.float64], unit: str) -> FieldStats:
    return FieldStats(
        min_value=float(np.min(values)),
        max_value=float(np.max(values)),
        mean_value=float(np.mean(values)),
        unit=unit,
    )


def pack_fem_fields_bundle(fields_by_case: dict[str, dict[str, NDArray[np.float32]]]) -> bytes:
    """Pack per-loadcase Float32 arrays into a single compressed .npz bundle."""
    flat: dict[str, object] = {}
    for lc_id, fields in fields_by_case.items():
        for name, arr in fields.items():
            flat[f"{lc_id}__{name}"] = np.ascontiguousarray(arr, dtype="<f4")
    buf = io.BytesIO()
    np.savez_compressed(buf, **flat)  # type: ignore[arg-type]
    return buf.getvalue()


def extract_binary_field(
    bundle_bytes: bytes,
    *,
    load_case_id: str,
    field_name: str,
    unit_system: UnitSystem,
) -> tuple[bytes, dict[str, str]]:
    """Extract raw little-endian Float32 buffer and metadata headers for client visualization."""
    key = f"{load_case_id}__{field_name}"
    with np.load(io.BytesIO(bundle_bytes), allow_pickle=False) as archive:
        if key not in archive:
            raise KeyError(key)
        arr = np.ascontiguousarray(archive[key], dtype="<f4")

    length_unit = "mm" if unit_system is UnitSystem.MM_N_MPA else "m"
    stress_unit = "MPa" if unit_system is UnitSystem.MM_N_MPA else "Pa"
    unit_map = {
        "displacement": length_unit,
        "displacement_magnitude": length_unit,
        "von_mises": stress_unit,
        "von_mises_unaveraged": stress_unit,
        "sigma_1": stress_unit,
        "sigma_2": stress_unit,
        "sigma_3": stress_unit,
        "tresca_shear": stress_unit,
        "equivalent_strain": "mm/mm" if unit_system is UnitSystem.MM_N_MPA else "m/m",
        "safety_factor": "ratio",
    }
    shape_str = ",".join(str(dim) for dim in arr.shape)
    headers = {
        "X-Topo-Dtype": "float32",
        "X-Topo-Shape": shape_str,
        "X-Topo-Unit": unit_map.get(field_name, ""),
        "X-Topo-Min": f"{float(np.min(arr)):.9g}",
        "X-Topo-Max": f"{float(np.max(arr)):.9g}",
    }
    return arr.tobytes(), headers
