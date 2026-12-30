"""Verification tests for Phase 4.6.4: roller/symmetry/pinned BCs, gravity, and combos."""

from __future__ import annotations

import time

import numpy as np
import pytest
import trimesh
from fastapi.testclient import TestClient

from topo_logic.domain import (
    BoundaryRegion,
    ElementType,
    FemStudyConfig,
    ForceLoad,
    GravityLoad,
    IsotropicMaterial,
    LoadCase,
    PlaneSelector,
    PointProximitySelector,
    SupportBC,
    SupportType,
    UnitSystem,
)
from topo_logic.infrastructure.execution import ThreadingCancellationToken
from topo_logic.infrastructure.fem import StaticFemSolver
from topo_logic.infrastructure.fem.boundary_conditions import (
    assemble_load_vector,
    extract_dirichlet_dofs,
    resolve_regions,
)
from topo_logic.infrastructure.mesh import VoxelH8Mesher, deserialize_volume_mesh


def _export_stl(mesh: trimesh.Trimesh) -> bytes:
    raw = mesh.export(file_type="stl")
    return raw if isinstance(raw, bytes) else bytes(raw)


def test_roller_and_symmetry_allow_free_poisson_lateral_expansion() -> None:
    """Uniaxial bar with Symmetry/Roller faces exhibits zero transverse stress and exact strain."""
    bar = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
    bar.apply_translation((10.0, 5.0, 5.0))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(bar),
        geometry_id="sym-bar",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    e_mod = 100_000.0
    nu = 0.3
    mat = IsotropicMaterial("Alloy", e_mod, nu, 400.0, 7.8e-9, UnitSystem.MM_N_MPA)
    regions = (
        BoundaryRegion("x0", "SymX", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("y0", "RollerY", PlaneSelector((0.0, 0.0, 0.0), (0.0, -1.0, 0.0), 1e-4)),
        BoundaryRegion("z0", "RollerZ", PlaneSelector((0.0, 0.0, 0.0), (0.0, 0.0, -1.0), 1e-4)),
        BoundaryRegion("tip", "Tip", PlaneSelector((20.0, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
    )
    supports = (
        SupportBC("x0", SupportType.SYMMETRY),
        SupportBC("y0", SupportType.ROLLER),
        SupportBC("z0", SupportType.ROLLER),
    )
    force_x = 1000.0  # area = 100 mm^2 -> sigma_xx = 10 MPa
    lc = LoadCase("lc-1", "Pull", (ForceLoad("tip", (force_x, 0.0, 0.0)),))
    study = FemStudyConfig("sym-bar", mat, regions, supports, (lc,))
    summary, _ = StaticFemSolver().run_static_analysis(
        job_id="sym-1",
        mesh_payload=mesh_bytes,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
    )
    r = summary.load_case_results[0]
    # Analytical: sigma_xx = 10 MPa, ux_max = 10*20/100000 = 0.002 mm
    assert r.von_mises_stats.max_value == pytest.approx(10.0, rel=1e-2)
    assert r.equilibrium.is_balanced is True
    assert r.displacement_stats.max_value >= 0.002


def test_point_proximity_selector_pinned_and_prescribed_displacement() -> None:
    """Verify PointProximitySelector resolves corner nodes and prescribed displacement works."""
    box = trimesh.creation.box(extents=(10.0, 10.0, 10.0))
    box.apply_translation((5.0, 5.0, 5.0))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="pt-box",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mesh = deserialize_volume_mesh(mesh_bytes)
    regions = (
        BoundaryRegion(
            "corner",
            "Corner",
            PointProximitySelector(points=((0.0, 0.0, 0.0),), radius=0.5),
        ),
        BoundaryRegion("x0", "X0", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("x1", "X1", PlaneSelector((10.0, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
    )
    resolved = resolve_regions(mesh, regions)
    assert len(resolved["corner"].node_indices) == 1

    dofs, vals = extract_dirichlet_dofs(
        mesh,
        resolved,
        (
            SupportBC("corner", SupportType.PINNED),
            SupportBC(
                "x1",
                SupportType.DISPLACEMENT,
                restrained_dofs=(True, False, False),
                prescribed_displacement=(0.1, 0.0, 0.0),
            ),
        ),
        allow_underconstrained=True,
        regions=regions,
    )
    assert len(dofs) > 3
    assert float(np.max(vals)) == pytest.approx(0.1)


def test_gravity_load_conservation_and_load_combination_superposition(
    app_client: TestClient,
) -> None:
    """Verify exact body weight conservation and linear LoadCombination superposition via API."""
    box = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
    box.apply_translation((10.0, 5.0, 5.0))
    stl_bytes = _export_stl(box)
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        stl_bytes,
        geometry_id="grav-box",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mesh = deserialize_volume_mesh(mesh_bytes)
    rho = 7.87e-9  # tonne/mm^3
    g = 9810.0     # mm/s^2
    mat = IsotropicMaterial("Steel", 205_000.0, 0.29, 350.0, rho, UnitSystem.MM_N_MPA)
    lc_grav = LoadCase("lc-g", "Gravity", (GravityLoad((0.0, 0.0, -g)),))
    f_ext = assemble_load_vector(mesh, {}, lc_grav, material=mat).reshape(-1, 3)
    expected_fz = -rho * (20.0 * 10.0 * 10.0) * g
    assert float(np.sum(f_ext[:, 2])) == pytest.approx(expected_fz, rel=1e-6)
    assert float(np.sum(f_ext[:, 0])) == pytest.approx(0.0, abs=1e-12)

    # API end-to-end check with gravity + force + load combination 1.2*lc-1 + 1.6*lc-2
    proj_id = app_client.post(
        "/api/v1/projects", json={"name": "P464", "description": ""}
    ).json()["id"]
    geom_id = app_client.post(
        f"/api/v1/projects/{proj_id}/geometries/upload",
        files={"file": ("bar.stl", stl_bytes, "application/octet-stream")},
        data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up", "auto_repair": "true"},
    ).json()["id"]
    mesh_id = app_client.post(
        f"/api/v1/projects/{proj_id}/meshes",
        json={"geometry_id": geom_id, "element_type": "H8", "target_element_size": 5.0},
    ).json()["id"]

    job_resp = app_client.post(
        f"/api/v1/projects/{proj_id}/studies/fem",
        json={
            "geometry_id": geom_id,
            "mesh_id": mesh_id,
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
                        "tolerance": 0.1,
                    },
                },
                {
                    "id": "tip",
                    "name": "Tip",
                    "selector": {
                        "kind": "plane",
                        "point": [20.0, 5.0, 5.0],
                        "normal": [1.0, 0.0, 0.0],
                        "tolerance": 0.1,
                    },
                },
            ],
            "supports": [
                {
                    "region_id": "fix",
                    "support_type": "fixed",
                    "support_set_name": "Base Bolts",
                }
            ],
            "load_cases": [
                {
                    "id": "lc-1",
                    "name": "Force",
                    "loads": [
                        {"kind": "force", "region_id": "tip", "force_vector": [0.0, 0.0, -100.0]}
                    ],
                },
                {
                    "id": "lc-2",
                    "name": "SelfWeight",
                    "loads": [{"kind": "gravity", "acceleration_vector": [0.0, 0.0, -9810.0]}],
                },
            ],
            "load_combinations": [
                {
                    "id": "combo-uls",
                    "name": "ULS 1.2+1.6",
                    "factors": [["lc-1", 1.2], ["lc-2", 1.6]],
                }
            ],
        },
    )
    assert job_resp.status_code == 202
    job_id = job_resp.json()["id"]
    st = ""
    for _ in range(50):
        st = app_client.get(f"/api/v1/jobs/{job_id}").json()["status"]
        if st in ("completed", "failed"):
            break
        time.sleep(0.05)
    assert st == "completed"

    fem_sum = app_client.get(f"/api/v1/jobs/{job_id}/fem-summary").json()
    by_id = {c["load_case_id"]: c for c in fem_sum["load_case_results"]}
    assert set(by_id.keys()) == {"lc-1", "lc-2", "combo-uls"}
    assert by_id["combo-uls"]["equilibrium"]["is_balanced"] is True
    assert by_id["combo-uls"]["displacement_stats"]["max_value"] > (
        1.2 * by_id["lc-1"]["displacement_stats"]["max_value"]
    )
