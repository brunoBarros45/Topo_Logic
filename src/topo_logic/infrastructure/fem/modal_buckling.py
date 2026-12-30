"""3D Modal Analysis (vibrations) and Linear Euler Buckling eigenvalue solvers."""

from __future__ import annotations

import io
import math
import time

import numpy as np
import scipy.linalg as la
import scipy.sparse as sp
import scipy.sparse.linalg as spla
from numpy.typing import NDArray

from topo_logic.domain.exceptions import DomainValidationError, InvalidGeometryError
from topo_logic.domain.geometry import ElementType
from topo_logic.domain.materials import IsotropicMaterial
from topo_logic.domain.results import (
    BucklingModeSummary,
    BucklingResultSummary,
    ModalResultSummary,
    ModeShapeSummary,
)
from topo_logic.domain.study import BucklingStudyConfig, ModalStudyConfig
from topo_logic.infrastructure.fem.boundary_conditions import (
    assemble_load_vector,
    extract_dirichlet_dofs,
    resolve_regions,
    resolve_section_band_dirichlet,
)
from topo_logic.infrastructure.fem.elasticity import (
    _H8_CORNERS,
    _assemble_b_from_dnds,
    _c3d10_ref_derivatives,
    _h8_shape_derivatives,
    assemble_global_stiffness,
    c3d4_batch_b_and_vol,
    c3d10_gauss_batches,
    constitutive_matrix_for_material,
    h8_b_matrix_at_center,
    h8_general_stiffness_and_center_b,
    hex20_ref_derivatives,
)
from topo_logic.infrastructure.fem.linear_solvers import solve_reduced_systems_with_stats
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData


def _h8_shape_values(xi: float, eta: float, zeta: float) -> NDArray[np.float64]:
    """Return (8,) trilinear shape function values N_a at (xi, eta, zeta)."""
    xi_c = _H8_CORNERS[:, 0]
    eta_c = _H8_CORNERS[:, 1]
    zeta_c = _H8_CORNERS[:, 2]
    return 0.125 * (1.0 + xi_c * xi) * (1.0 + eta_c * eta) * (1.0 + zeta_c * zeta)


def _h8_consistent_mass(
    hx: float, hy: float, hz: float, density: float
) -> NDArray[np.float64]:
    """Compute consistent 24x24 mass matrix for an orthogonal H8 brick."""
    gp = 1.0 / math.sqrt(3.0)
    det_j = (hx * hy * hz) / 8.0
    m_scalar = np.zeros((8, 8), dtype=np.float64)
    for xi in (-gp, gp):
        for eta in (-gp, gp):
            for zeta in (-gp, gp):
                n_vec = _h8_shape_values(xi, eta, zeta)
                m_scalar += np.outer(n_vec, n_vec) * (density * det_j)
    me = np.zeros((24, 24), dtype=np.float64)
    for d in range(3):
        me[d::3, d::3] = m_scalar
    return me


def _element_volumes(mesh: VolumeMeshData) -> NDArray[np.float64]:
    """Compute positive element volumes for H8, HEX20, C3D4, and C3D10 meshes."""
    n_elem = len(mesh.elements)
    if (
        mesh.element_type in (ElementType.H8, ElementType.HEX20)
        and mesh.voxel_pitch is not None
    ):
        hx, hy, hz = mesh.voxel_pitch
        return np.full(n_elem, abs(hx * hy * hz), dtype=np.float64)

    if mesh.element_type is ElementType.C3D4:
        coords = mesh.nodes[mesh.elements]
        ones = np.ones((n_elem, 4, 1), dtype=np.float64)
        mat = np.concatenate([ones, coords], axis=2)
        vols = np.linalg.det(mat) / 6.0
        if np.any(vols <= 0.0):
            raise InvalidGeometryError("Degenerate or inverted C3D4 element in mass assembly.")
        return np.asarray(vols, dtype=np.float64)

    if mesh.element_type is ElementType.C3D10:
        coords = mesh.nodes[mesh.elements]
        vols = np.zeros(n_elem, dtype=np.float64)
        for _b, dv in c3d10_gauss_batches(coords):
            vols += dv
        return vols

    gp = 1.0 / math.sqrt(3.0)
    xi_c = _H8_CORNERS[:, 0]
    eta_c = _H8_CORNERS[:, 1]
    zeta_c = _H8_CORNERS[:, 2]
    vols = np.zeros(n_elem, dtype=np.float64)
    for e_idx in range(n_elem):
        c_e = mesh.nodes[mesh.elements[e_idx, :8]]
        v_e = 0.0
        for xi in (-gp, gp):
            for eta in (-gp, gp):
                for zeta in (-gp, gp):
                    dn_ref = np.vstack(
                        [
                            0.125 * xi_c * (1.0 + eta_c * eta) * (1.0 + zeta_c * zeta),
                            0.125 * (1.0 + xi_c * xi) * eta_c * (1.0 + zeta_c * zeta),
                            0.125 * (1.0 + xi_c * xi) * (1.0 + eta_c * eta) * zeta_c,
                        ]
                    )
                    det_j = float(np.linalg.det(dn_ref @ c_e))
                    if det_j <= 0.0:
                        raise InvalidGeometryError("Inverted hex element in mass assembly.")
                    v_e += det_j
        vols[e_idx] = v_e
    return vols


def assemble_mass_matrix(
    mesh: VolumeMeshData,
    material: IsotropicMaterial,
    formulation: str = "lumped",
) -> sp.csc_matrix:
    """Assemble global sparse symmetric positive-definite mass matrix M."""
    n_nodes = len(mesh.nodes)
    n_elem = len(mesh.elements)
    ndof = 3 * n_nodes
    if n_elem == 0:
        raise DomainValidationError("Cannot assemble mass matrix for an empty mesh.")

    rho = float(material.density)
    nodes_per_elem = mesh.elements.shape[1]

    if formulation == "consistent" and mesh.element_type is ElementType.H8 and mesh.voxel_pitch:
        hx, hy, hz = mesh.voxel_pitch
        m0 = _h8_consistent_mass(hx, hy, hz, rho)
        dofs_per_elem = 24
        edof = (
            3 * mesh.elements[:, :, None] + np.arange(3, dtype=np.int32)[None, None, :]
        ).reshape(n_elem, dofs_per_elem)
        rows = np.repeat(edof, dofs_per_elem, axis=1).ravel()
        cols = np.tile(edof, (1, dofs_per_elem)).ravel()
        vals = np.tile(m0.ravel(), n_elem)
        return sp.coo_matrix((vals, (rows, cols)), shape=(ndof, ndof)).tocsc()

    if formulation == "consistent" and mesh.element_type is ElementType.C3D4:
        vols = _element_volumes(mesh)
        dofs_per_elem = 12
        edof = (
            3 * mesh.elements[:, :, None] + np.arange(3, dtype=np.int32)[None, None, :]
        ).reshape(n_elem, dofs_per_elem)
        m_scalar = (np.ones((4, 4), dtype=np.float64) + np.eye(4, dtype=np.float64)) / 20.0
        m_unit = np.zeros((12, 12), dtype=np.float64)
        for d in range(3):
            m_unit[d::3, d::3] = m_scalar
        rows = np.repeat(edof, dofs_per_elem, axis=1).ravel()
        cols = np.tile(edof, (1, dofs_per_elem)).ravel()
        vals = ((rho * vols)[:, None] * m_unit.ravel()[None, :]).ravel()
        return sp.coo_matrix((vals, (rows, cols)), shape=(ndof, ndof)).tocsc()

    # Exact mass-conserving lumped diagonal mass for all element types (incl. HEX20/C3D10)
    vols = _element_volumes(mesh)
    m_per_node_elem = (rho * vols) / float(nodes_per_elem)
    nodal_mass = np.zeros(n_nodes, dtype=np.float64)
    np.add.at(nodal_mass, mesh.elements.ravel(), np.repeat(m_per_node_elem, nodes_per_elem))
    # Keep tiny positive floor only on completely orphan nodes (if any)
    min_pos = float(np.min(nodal_mass[nodal_mass > 0.0])) if np.any(nodal_mass > 0.0) else 1e-12
    nodal_mass = np.where(nodal_mass > 0.0, nodal_mass, 1e-12 * min_pos)
    diag = np.repeat(nodal_mass, 3)
    return sp.diags(diag, format="csc")


def _voigt_to_tensor(sig_v: NDArray[np.float64]) -> NDArray[np.float64]:
    """Convert Voigt [xx, yy, zz, yz, xz, xy] rows (..., 6) to symmetric 3x3 tensors."""
    out = np.zeros((*sig_v.shape[:-1], 3, 3), dtype=np.float64)
    out[..., 0, 0] = sig_v[..., 0]
    out[..., 1, 1] = sig_v[..., 1]
    out[..., 2, 2] = sig_v[..., 2]
    out[..., 1, 2] = out[..., 2, 1] = sig_v[..., 3]
    out[..., 0, 2] = out[..., 2, 0] = sig_v[..., 4]
    out[..., 0, 1] = out[..., 1, 0] = sig_v[..., 5]
    return out


def _recover_element_stresses_voigt(
    mesh: VolumeMeshData,
    material: IsotropicMaterial,
    u_global: NDArray[np.float64],
) -> NDArray[np.float64]:
    """Compute element-centroid Cauchy stress in Voigt notation [xx, yy, zz, yz, xz, xy]."""
    n_elem = len(mesh.elements)
    d_matrix = constitutive_matrix_for_material(material)
    dofs_per_elem = 3 * mesh.elements.shape[1]
    edof = (
        3 * mesh.elements[:, :, None] + np.arange(3, dtype=np.int32)[None, None, :]
    ).reshape(n_elem, dofs_per_elem)
    u_elem = u_global[edof]

    if mesh.element_type is ElementType.H8 and mesh.voxel_pitch is not None:
        hx, hy, hz = mesh.voxel_pitch
        b_center = h8_b_matrix_at_center(hx, hy, hz)
        return np.asarray(u_elem @ (d_matrix @ b_center).T, dtype=np.float64)

    if mesh.element_type is ElementType.C3D4:
        b_mats, _ = c3d4_batch_b_and_vol(mesh.nodes[mesh.elements])
        return np.asarray(
            np.einsum("ij,ejk,ek->ei", d_matrix, b_mats, u_elem),
            dtype=np.float64,
        )

    out = np.zeros((n_elem, 6), dtype=np.float64)
    for e_idx in range(n_elem):
        coords = mesh.nodes[mesh.elements[e_idx]]
        if mesh.element_type is ElementType.HEX20:
            dn_ref = hex20_ref_derivatives(0.0, 0.0, 0.0)
            jac = dn_ref @ coords
            b_mat = _assemble_b_from_dnds(np.linalg.solve(jac, dn_ref))
        elif mesh.element_type is ElementType.C3D10:
            dn_ref = _c3d10_ref_derivatives(0.25, 0.25, 0.25)
            jac = dn_ref @ coords
            b_mat = _assemble_b_from_dnds(np.linalg.solve(jac, dn_ref))
        else:
            _, b_mat, _ = h8_general_stiffness_and_center_b(coords, d_matrix)
        out[e_idx] = d_matrix @ (b_mat @ u_elem[e_idx])
    return out


def assemble_geometric_stiffness(
    mesh: VolumeMeshData,
    element_stresses_voigt: NDArray[np.float64],
) -> sp.csc_matrix:
    """Assemble global geometric stiffness K_sigma from element Cauchy stresses."""
    n_nodes = len(mesh.nodes)
    n_elem = len(mesh.elements)
    ndof = 3 * n_nodes
    nodes_per_elem = mesh.elements.shape[1]
    dofs_per_elem = 3 * nodes_per_elem

    sig_tensors = _voigt_to_tensor(element_stresses_voigt)  # (n_elem, 3, 3)

    if mesh.element_type is ElementType.H8 and mesh.voxel_pitch is not None:
        hx, hy, hz = mesh.voxel_pitch
        gp = 1.0 / math.sqrt(3.0)
        det_j = (hx * hy * hz) / 8.0
        g_scalar = np.zeros((n_elem, 8, 8), dtype=np.float64)
        for xi in (-gp, gp):
            for eta in (-gp, gp):
                for zeta in (-gp, gp):
                    dnds = _h8_shape_derivatives(xi, eta, zeta, hx, hy, hz)  # (3, 8)
                    g_scalar += np.einsum("ai,eab,bj->eij", dnds, sig_tensors, dnds) * det_j
    elif mesh.element_type is ElementType.C3D4:
        coords_all = mesh.nodes[mesh.elements]
        ones = np.ones((n_elem, 4, 1), dtype=np.float64)
        mat = np.concatenate([ones, coords_all], axis=2)
        volumes = np.linalg.det(mat) / 6.0
        dnds_all = np.linalg.inv(mat)[:, 1:4, :]  # (n_elem, 3, 4)
        g_scalar = np.einsum("eai,eab,ebj,e->eij", dnds_all, sig_tensors, dnds_all, volumes)
    else:
        g_scalar = np.zeros((n_elem, nodes_per_elem, nodes_per_elem), dtype=np.float64)
        gp = 1.0 / math.sqrt(3.0)
        xi_c = _H8_CORNERS[:, 0]
        eta_c = _H8_CORNERS[:, 1]
        zeta_c = _H8_CORNERS[:, 2]
        for e_idx in range(n_elem):
            coords = mesh.nodes[mesh.elements[e_idx]]
            sig = sig_tensors[e_idx]
            if mesh.element_type is ElementType.C3D10:
                alpha = (5.0 + 3.0 * math.sqrt(5.0)) / 20.0
                beta = (5.0 - math.sqrt(5.0)) / 20.0
                pts = (
                    (beta, beta, beta),
                    (alpha, beta, beta),
                    (beta, alpha, beta),
                    (beta, beta, alpha),
                )
                for r, s, t in pts:
                    dn_ref = _c3d10_ref_derivatives(r, s, t)
                    jac = dn_ref @ coords
                    det_j = float(np.linalg.det(jac))
                    dnds = np.linalg.solve(jac, dn_ref)
                    g_scalar[e_idx] += (dnds.T @ sig @ dnds) * (det_j / 24.0)
            elif mesh.element_type is ElementType.HEX20:
                for xi in (-gp, gp):
                    for eta in (-gp, gp):
                        for zeta in (-gp, gp):
                            dn_ref = hex20_ref_derivatives(xi, eta, zeta)
                            jac = dn_ref @ coords
                            det_j = float(np.linalg.det(jac))
                            dnds = np.linalg.solve(jac, dn_ref)
                            g_scalar[e_idx] += (dnds.T @ sig @ dnds) * det_j
            else:
                for xi in (-gp, gp):
                    for eta in (-gp, gp):
                        for zeta in (-gp, gp):
                            dn_ref = np.vstack(
                                [
                                    0.125 * xi_c * (1.0 + eta_c * eta) * (1.0 + zeta_c * zeta),
                                    0.125 * (1.0 + xi_c * xi) * eta_c * (1.0 + zeta_c * zeta),
                                    0.125 * (1.0 + xi_c * xi) * (1.0 + eta_c * eta) * zeta_c,
                                ]
                            )
                            jac = dn_ref @ coords
                            det_j = float(np.linalg.det(jac))
                            dnds = np.linalg.solve(jac, dn_ref)
                            g_scalar[e_idx] += (dnds.T @ sig @ dnds) * det_j

    g_scalar = 0.5 * (g_scalar + g_scalar.transpose(0, 2, 1))
    # Expand scalar (nodes_per_elem, nodes_per_elem) into diagonal blocks (d in 0,1,2)
    base_i = np.repeat(np.arange(nodes_per_elem, dtype=np.int32), nodes_per_elem)
    base_j = np.tile(np.arange(nodes_per_elem, dtype=np.int32), nodes_per_elem)
    rows_list: list[NDArray[np.int32]] = []
    cols_list: list[NDArray[np.int32]] = []
    vals_list: list[NDArray[np.float64]] = []
    g_flat = g_scalar.reshape(n_elem, -1)
    for d in range(3):
        rows_list.append((3 * mesh.elements[:, base_i] + d).ravel())
        cols_list.append((3 * mesh.elements[:, base_j] + d).ravel())
        vals_list.append(g_flat.ravel())

    rows = np.concatenate(rows_list)
    cols = np.concatenate(cols_list)
    vals = np.concatenate(vals_list)
    _ = dofs_per_elem
    return sp.coo_matrix((vals, (rows, cols)), shape=(ndof, ndof)).tocsc()


def _resolve_fixed_and_free(
    mesh: VolumeMeshData, config: ModalStudyConfig | BucklingStudyConfig
) -> tuple[NDArray[np.int32], NDArray[np.int32], dict[str, object]]:
    """Resolve Dirichlet DOFs from study supports and optional section band."""
    study = config.fem_config
    resolved_regions = resolve_regions(mesh, study.regions)
    has_band_clamp = bool(study.section_band and study.section_band.fix_lower_cap)
    fixed_dofs, prescribed_vals = extract_dirichlet_dofs(
        mesh,
        resolved_regions,
        study.supports,
        allow_underconstrained=has_band_clamp or study.soft_springs,
        regions=study.regions,
    )
    fixed_dofs, _ = resolve_section_band_dirichlet(
        mesh, study.section_band, fixed_dofs, prescribed_vals
    )
    ndof = 3 * len(mesh.nodes)
    fixed_mask = np.zeros(ndof, dtype=bool)
    fixed_mask[fixed_dofs] = True
    free_dofs = np.flatnonzero(~fixed_mask).astype(np.int32)
    return fixed_dofs, free_dofs, resolved_regions  # type: ignore[return-value]


def _pack_mode_shapes(mode_disps: dict[str, NDArray[np.float32]]) -> bytes:
    buf = io.BytesIO()
    np.savez_compressed(buf, **mode_disps)  # type: ignore[arg-type]
    return buf.getvalue()


def extract_mode_shape_binary(
    npz_bytes: bytes, mode_index: int
) -> tuple[bytes, dict[str, str]]:
    """Extract a single mode displacement vector (N_nodes, 3) as Float32 bytes."""
    key = f"mode_{mode_index}_displacement"
    with np.load(io.BytesIO(npz_bytes), allow_pickle=False) as archive:
        if key not in archive:
            raise KeyError(f"Mode shape '{key}' not found in archive.")
        arr = np.asarray(archive[key], dtype="<f4")
    shape_str = ",".join(str(d) for d in arr.shape)
    return arr.tobytes(), {
        "X-Array-Shape": shape_str,
        "X-Field-Unit": "norm",
        "X-Data-Type": "float32",
    }


def solve_modal_analysis(
    mesh: VolumeMeshData,
    mesh_id: str,
    config: ModalStudyConfig,
    mode_fields_key: str,
) -> tuple[ModalResultSummary, bytes]:
    """Solve K phi = omega^2 M phi returning natural frequencies and mode-shape NPZ."""
    t0 = time.perf_counter()
    study = config.fem_config
    _fixed_dofs, free_dofs, _resolved = _resolve_fixed_and_free(mesh, config)
    n_free = len(free_dofs)
    if n_free < 3:
        raise DomainValidationError("Modal analysis requires at least 3 free DOFs.")

    k_global = assemble_global_stiffness(
        mesh, study.material, h8_formulation=study.h8_formulation
    )
    m_global = assemble_mass_matrix(mesh, study.material, formulation=config.mass_formulation)
    total_mass = float(np.sum(m_global.diagonal()) / 3.0)
    if config.mass_formulation == "consistent":
        total_mass = float(np.sum(m_global.toarray() if n_free < 300 else m_global.sum()) / 3.0)

    k_ff = k_global[free_dofs, :][:, free_dofs].tocsc()
    m_ff = m_global[free_dofs, :][:, free_dofs].tocsc()
    k_ff = 0.5 * (k_ff + k_ff.T)
    m_ff = 0.5 * (m_ff + m_ff.T)

    k_req = min(config.num_modes, max(1, n_free - 2))
    if n_free <= 180:
        eigvals, eigvecs = la.eigh(k_ff.toarray(), m_ff.toarray())
        eigvals = eigvals[:k_req]
        eigvecs = eigvecs[:, :k_req]
    else:
        try:
            eigvals, eigvecs = spla.eigsh(k_ff, k=k_req, M=m_ff, sigma=1e-3, which="LM")
        except Exception:
            eigvals, eigvecs = spla.eigsh(k_ff, k=k_req, M=m_ff, which="SM")
        order = np.argsort(eigvals)
        eigvals = eigvals[order]
        eigvecs = eigvecs[:, order]

    # Build global rigid-body translation unit vectors on free DOFs for participation factors
    r_vecs = np.zeros((3, n_free), dtype=np.float64)
    for d in range(3):
        r_vecs[d] = (free_dofs % 3 == d).astype(np.float64)
    total_mass_safe = max(total_mass, 1e-30)

    ndof = 3 * len(mesh.nodes)
    modes: list[ModeShapeSummary] = []
    mode_payload: dict[str, NDArray[np.float32]] = {}
    for i in range(len(eigvals)):
        lam = max(0.0, float(eigvals[i]))
        omega = math.sqrt(lam)
        freq_hz = omega / (2.0 * math.pi)
        phi_f = np.asarray(eigvecs[:, i], dtype=np.float64)
        # Ensure mass-normalization phi^T M phi = 1
        m_phi = m_ff @ phi_f
        mnorm = math.sqrt(max(float(np.dot(phi_f, m_phi)), 1e-30))
        phi_m = phi_f / mnorm
        m_phi_n = m_ff @ phi_m

        part = [
            float((np.dot(r_vecs[d], m_phi_n) ** 2) / total_mass_safe) for d in range(3)
        ]

        # Unit-peak normalized displacement shape for 3D harmonic animation
        u_full = np.zeros(ndof, dtype=np.float64)
        u_full[free_dofs] = phi_f
        u_nodal = u_full.reshape(-1, 3)
        disp_mag = np.linalg.norm(u_nodal, axis=1)
        peak = float(np.max(disp_mag))
        u_norm = (u_nodal / peak) if peak > 1e-30 else u_nodal
        mode_payload[f"mode_{i + 1}_displacement"] = np.asarray(u_norm, dtype="<f4")
        modes.append(
            ModeShapeSummary(
                mode_index=i + 1,
                frequency_hz=freq_hz,
                angular_frequency_rad_s=omega,
                participation_x=part[0],
                participation_y=part[1],
                participation_z=part[2],
                max_displacement=1.0 if peak > 1e-30 else 0.0,
            )
        )

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    summary = ModalResultSummary(
        mesh_id=mesh_id,
        num_modes=len(modes),
        mass_formulation=config.mass_formulation,
        total_mass=total_mass,
        modes=tuple(modes),
        mode_fields_key=mode_fields_key,
        solve_time_ms=elapsed_ms,
    )
    return summary, _pack_mode_shapes(mode_payload)


def solve_linear_buckling(
    mesh: VolumeMeshData,
    mesh_id: str,
    config: BucklingStudyConfig,
    mode_fields_key: str,
) -> tuple[BucklingResultSummary, bytes]:
    """Solve (K + lambda * K_sigma) phi = 0 returning critical load factors & modes."""
    t0 = time.perf_counter()
    study = config.fem_config
    _fixed_dofs, free_dofs, resolved = _resolve_fixed_and_free(mesh, config)
    n_free = len(free_dofs)
    if n_free < 3:
        raise DomainValidationError("Buckling analysis requires at least 3 free DOFs.")

    load_case = study.load_cases[0]
    if config.load_case_id is not None:
        for lc in study.load_cases:
            if lc.id == config.load_case_id:
                load_case = lc
                break

    k_global = assemble_global_stiffness(
        mesh, study.material, h8_formulation=study.h8_formulation
    )
    k_ff = 0.5 * (
        k_global[free_dofs, :][:, free_dofs].tocsc()
        + k_global[free_dofs, :][:, free_dofs].tocsc().T
    )
    f_ext = assemble_load_vector(
        mesh, resolved, load_case, material=study.material  # type: ignore[arg-type]
    )
    u_free_list, _ = solve_reduced_systems_with_stats(
        k_ff, [f_ext[free_dofs]], solver_kind=study.solver_kind
    )
    ndof = 3 * len(mesh.nodes)
    u_global = np.zeros(ndof, dtype=np.float64)
    u_global[free_dofs] = u_free_list[0]

    elem_stresses = _recover_element_stresses_voigt(mesh, study.material, u_global)
    k_sigma_global = assemble_geometric_stiffness(mesh, elem_stresses)
    k_sigma_ff = k_sigma_global[free_dofs, :][:, free_dofs].tocsc()
    k_sigma_ff = 0.5 * (k_sigma_ff + k_sigma_ff.T)

    k_req = min(config.num_modes, max(1, n_free - 2))
    if n_free <= 180:
        mu_vals, eigvecs = la.eigh(k_sigma_ff.toarray(), k_ff.toarray())
    else:
        n_ask = min(max(k_req * 3, 6), n_free - 2)
        mu_vals, eigvecs = spla.eigsh(k_sigma_ff, k=n_ask, M=k_ff, which="LM")

    candidates: list[tuple[bool, float, int]] = []
    for idx, mu in enumerate(mu_vals):
        mu_f = float(mu)
        if abs(mu_f) < 1e-12:
            continue
        lam = -1.0 / mu_f
        candidates.append((lam > 0.0, lam, idx))

    # Positive load factors ascending first, then negative descending (closest to 0)
    positives = sorted((c for c in candidates if c[0]), key=lambda c: c[1])
    negatives = sorted((c for c in candidates if not c[0]), key=lambda c: abs(c[1]))
    chosen = (positives + negatives)[:k_req]

    modes: list[BucklingModeSummary] = []
    mode_payload: dict[str, NDArray[np.float32]] = {}
    for out_idx, (is_pos, lam, col_idx) in enumerate(chosen, start=1):
        u_full = np.zeros(ndof, dtype=np.float64)
        u_full[free_dofs] = np.asarray(eigvecs[:, col_idx], dtype=np.float64)
        u_nodal = u_full.reshape(-1, 3)
        peak = float(np.max(np.linalg.norm(u_nodal, axis=1)))
        u_norm = (u_nodal / peak) if peak > 1e-30 else u_nodal
        mode_payload[f"mode_{out_idx}_displacement"] = np.asarray(u_norm, dtype="<f4")
        modes.append(
            BucklingModeSummary(
                mode_index=out_idx,
                load_factor=lam,
                is_positive_load=is_pos,
                max_displacement=1.0 if peak > 1e-30 else 0.0,
            )
        )

    critical = positives[0][1] if positives else (chosen[0][1] if chosen else None)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    summary = BucklingResultSummary(
        mesh_id=mesh_id,
        load_case_id=load_case.id,
        num_modes=len(modes),
        critical_load_factor=critical,
        modes=tuple(modes),
        mode_fields_key=mode_fields_key,
        solve_time_ms=elapsed_ms,
    )
    return summary, _pack_mode_shapes(mode_payload)
