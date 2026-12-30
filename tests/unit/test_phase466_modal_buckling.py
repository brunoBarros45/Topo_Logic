"""Phase 4.6.6 verification: 3D Modal Analysis & Linear Euler Buckling benchmarks + API."""

from __future__ import annotations

import math

import numpy as np
from fastapi.testclient import TestClient

from topo_logic.domain.boundary import (
    BoundaryRegion,
    ForceLoad,
    LoadCase,
    PlaneSelector,
    SupportBC,
    SupportType,
)
from topo_logic.domain.geometry import ElementType
from topo_logic.domain.materials import IsotropicMaterial
from topo_logic.domain.study import BucklingStudyConfig, FemStudyConfig, ModalStudyConfig
from topo_logic.domain.units import UnitSystem
from topo_logic.infrastructure.config import AppSettings
from topo_logic.infrastructure.fem import (
    assemble_mass_matrix,
    extract_mode_shape_binary,
    solve_linear_buckling,
    solve_modal_analysis,
)
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData
from topo_logic.interfaces.api.app import create_app


def _make_cantilever_h8_mesh(
    nx: int, ny: int, nz: int, lx: float, ly: float, lz: float
) -> VolumeMeshData:
    """Create a structured H8 mesh spanning [0,lx] x [0,ly] x [0,lz]."""
    xs = np.linspace(0.0, lx, nx + 1)
    ys = np.linspace(0.0, ly, ny + 1)
    zs = np.linspace(0.0, lz, nz + 1)

    def _nid(i: int, j: int, k: int) -> int:
        return i * (ny + 1) * (nz + 1) + j * (nz + 1) + k

    nodes = np.array(
        [[x, y, z] for x in xs for y in ys for z in zs],
        dtype=np.float64,
    )
    elems = []
    for i in range(nx):
        for j in range(ny):
            for k in range(nz):
                elems.append(
                    [
                        _nid(i, j, k),
                        _nid(i + 1, j, k),
                        _nid(i + 1, j + 1, k),
                        _nid(i, j + 1, k),
                        _nid(i, j, k + 1),
                        _nid(i + 1, j, k + 1),
                        _nid(i + 1, j + 1, k + 1),
                        _nid(i, j + 1, k + 1),
                    ]
                )
    return VolumeMeshData(
        element_type=ElementType.H8,
        nodes=nodes,
        elements=np.asarray(elems, dtype=np.int32),
        surface_triangles=np.empty((0, 3), dtype=np.int32),
        voxel_shape=(nx, ny, nz),
        voxel_origin=(0.0, 0.0, 0.0),
        voxel_pitch=(lx / nx, ly / ny, lz / nz),
    )


def _steel_mm() -> IsotropicMaterial:
    return IsotropicMaterial(
        name="Steel Test",
        youngs_modulus=200_000.0,
        poissons_ratio=0.3,
        yield_strength=250.0,
        density=7.85e-9,  # tonne/mm^3
        unit_system=UnitSystem.MM_N_MPA,
    )


def test_modal_cantilever_first_frequency_benchmark() -> None:
    """Cantilever beam fundamental bending frequency vs Euler-Bernoulli theory."""
    lx, ly, lz = 100.0, 10.0, 10.0
    mesh = _make_cantilever_h8_mesh(12, 2, 2, lx, ly, lz)
    mat = _steel_mm()

    fixed = BoundaryRegion(
        id="fix",
        name="Root",
        selector=PlaneSelector(point=(0.0, 5.0, 5.0), normal=(-1.0, 0.0, 0.0), tolerance=1e-4),
    )
    tip = BoundaryRegion(
        id="tip",
        name="Tip",
        selector=PlaneSelector(point=(lx, 5.0, 5.0), normal=(1.0, 0.0, 0.0), tolerance=1e-4),
    )
    study = FemStudyConfig(
        geometry_id="geom-modal",
        material=mat,
        regions=(fixed, tip),
        supports=(SupportBC(region_id="fix", support_type=SupportType.FIXED),),
        load_cases=(
            LoadCase(
                id="lc1",
                name="LC1",
                loads=(ForceLoad(region_id="tip", force_vector=(0, 0, -10)),),
            ),
        ),
        element_type=ElementType.H8,
    )
    m_mat = assemble_mass_matrix(mesh, mat, formulation="lumped")
    expected_mass = lx * ly * lz * mat.density
    assert math.isclose(float(m_mat.diagonal().sum() / 3.0), expected_mass, rel_tol=1e-6)

    cfg = ModalStudyConfig(fem_config=study, num_modes=4, mass_formulation="lumped")
    summary, npz = solve_modal_analysis(mesh, "mesh-1", cfg, "modal/test.npz")

    assert summary.num_modes == 4
    f1 = summary.modes[0].frequency_hz
    # Euler-Bernoulli cantilever: f1 = (1.8751^2 / (2*pi*L^2)) * sqrt(E*I / (rho*A))
    i_mom = ly * (lz**3) / 12.0
    area = ly * lz
    f1_exact = (1.875104**2 / (2.0 * math.pi * lx**2)) * math.sqrt(
        (mat.youngs_modulus * i_mom) / (mat.density * area)
    )
    rel_err = abs(f1 - f1_exact) / f1_exact
    assert rel_err < 0.12, f"f1={f1:.2f} Hz vs exact={f1_exact:.2f} Hz (err={rel_err:.2%})"
    for d in ("participation_x", "participation_y", "participation_z"):
        total_p = sum(getattr(m, d) for m in summary.modes)
        assert 0.0 <= total_p <= 1.01

    raw, hdrs = extract_mode_shape_binary(npz, 1)
    arr = np.frombuffer(raw, dtype="<f4")
    assert arr.size == len(mesh.nodes) * 3
    assert hdrs["X-Field-Unit"] == "norm"


def test_euler_buckling_fixed_free_column_benchmark() -> None:
    """Slender fixed-free column critical buckling load factor vs Euler theory."""
    lx, ly, lz = 100.0, 10.0, 10.0
    mesh = _make_cantilever_h8_mesh(20, 2, 2, lx, ly, lz)
    mat = _steel_mm()
    p_applied = 10_000.0  # N compressive load in -X

    fixed = BoundaryRegion(
        id="fix",
        name="Root",
        selector=PlaneSelector(point=(0.0, 5.0, 5.0), normal=(-1.0, 0.0, 0.0), tolerance=1e-4),
    )
    tip = BoundaryRegion(
        id="tip",
        name="Tip",
        selector=PlaneSelector(point=(lx, 5.0, 5.0), normal=(1.0, 0.0, 0.0), tolerance=1e-4),
    )
    study = FemStudyConfig(
        geometry_id="geom-buckle",
        material=mat,
        regions=(fixed, tip),
        supports=(SupportBC(region_id="fix", support_type=SupportType.FIXED),),
        load_cases=(
            LoadCase(
                id="lc1",
                name="LC1",
                loads=(ForceLoad(region_id="tip", force_vector=(-p_applied, 0, 0)),),
            ),
        ),
        element_type=ElementType.H8,
    )
    cfg = BucklingStudyConfig(fem_config=study, num_modes=3, load_case_id="lc1")
    summary, npz = solve_linear_buckling(mesh, "mesh-2", cfg, "buckling/test.npz")

    assert summary.critical_load_factor is not None
    i_mom = ly * (lz**3) / 12.0
    p_cr_exact = (math.pi**2 * mat.youngs_modulus * i_mom) / (4.0 * lx**2)
    lambda_exact = p_cr_exact / p_applied
    rel_err = abs(summary.critical_load_factor - lambda_exact) / lambda_exact
    assert rel_err < 0.15, (
        f"lambda={summary.critical_load_factor:.3f} vs exact={lambda_exact:.3f} "
        f"(err={rel_err:.2%})"
    )
    raw, _hdrs = extract_mode_shape_binary(npz, 1)
    assert len(raw) == len(mesh.nodes) * 3 * 4


def test_modal_and_buckling_api_roundtrip(tmp_path) -> None:
    """API endpoints /studies/modal, /studies/buckling, and /mode-shapes work end-to-end."""
    settings = AppSettings(data_dir=tmp_path / "data")
    app = create_app(settings)
    with TestClient(app) as client:
        import io

        import trimesh

        proj = client.post("/api/v1/projects", json={"name": "ModalProj"}).json()
        pid = proj["id"]

        box = trimesh.creation.box(extents=(60.0, 10.0, 10.0))
        box.apply_translation((30.0, 5.0, 5.0))
        buf = io.BytesIO()
        box.export(buf, file_type="stl")
        r_geo = client.post(
            f"/api/v1/projects/{pid}/geometries/upload",
            files={"file": ("beam.stl", buf.getvalue(), "application/octet-stream")},
            data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up"},
        )
        assert r_geo.status_code == 201, r_geo.text
        gid = r_geo.json()["id"]

        r_mesh = client.post(
            f"/api/v1/projects/{pid}/meshes",
            json={
                "geometry_id": gid,
                "element_type": "H8",
                "target_element_size": 5.0,
            },
        )
        assert r_mesh.status_code == 201, r_mesh.text
        mid = r_mesh.json()["id"]
        n_nodes = r_mesh.json()["node_count"]

        body = {
            "geometry_id": gid,
            "mesh_id": mid,
            "unit_system": "mm_N_MPa",
            "material": {"preset_id": "steel_aisi_1020"},
            "regions": [
                {
                    "id": "fix",
                    "name": "Fix",
                    "selector": {
                        "kind": "plane",
                        "point": [0.0, 5.0, 5.0],
                        "normal": [-1.0, 0.0, 0.0],
                        "tolerance": 0.5,
                    },
                },
                {
                    "id": "tip",
                    "name": "Tip",
                    "selector": {
                        "kind": "plane",
                        "point": [60.0, 5.0, 5.0],
                        "normal": [1.0, 0.0, 0.0],
                        "tolerance": 0.5,
                    },
                },
            ],
            "supports": [{"region_id": "fix", "support_type": "fixed"}],
            "load_cases": [
                {
                    "id": "lc1",
                    "name": "LC1",
                    "loads": [
                        {"kind": "force", "region_id": "tip", "force_vector": [-5000, 0, 0]}
                    ],
                }
            ],
            "num_modes": 3,
        }

        r_mod = client.post(f"/api/v1/projects/{pid}/studies/modal", json=body)
        assert r_mod.status_code == 200, r_mod.text
        mod_data = r_mod.json()
        assert mod_data["num_modes"] == 3
        assert mod_data["modes"][0]["frequency_hz"] > 0.0

        r_mode_bin = client.get(f"/api/v1/mode-shapes/{mod_data['mode_fields_key']}/mode/1")
        assert r_mode_bin.status_code == 200
        assert len(r_mode_bin.content) == n_nodes * 3 * 4

        r_buc = client.post(f"/api/v1/projects/{pid}/studies/buckling", json=body)
        assert r_buc.status_code == 200, r_buc.text
        buc_data = r_buc.json()
        assert buc_data["critical_load_factor"] is not None
        assert buc_data["critical_load_factor"] > 0.0
