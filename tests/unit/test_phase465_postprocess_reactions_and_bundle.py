"""Phase 4.6.5 tests: 5 reaction benchmarks, equilibrium validation, scientific fields, and zip."""

from __future__ import annotations

import io
import time

import numpy as np
import pytest
import trimesh
from fastapi.testclient import TestClient

from topo_logic.domain import (
    BoundaryRegion,
    ElementType,
    EquilibriumStatus,
    FemStudyConfig,
    ForceLoad,
    IsotropicMaterial,
    LoadCase,
    LoadCombination,
    LocalCoordinateFrame,
    PlaneSelector,
    PointProximitySelector,
    SupportBC,
    SupportType,
    UnitSystem,
)
from topo_logic.infrastructure.execution import ThreadingCancellationToken
from topo_logic.infrastructure.fem import StaticFemSolver
from topo_logic.infrastructure.fem.reactions import format_reactions_csv
from topo_logic.infrastructure.mesh import VoxelH8Mesher


def _export_stl(mesh: trimesh.Trimesh) -> bytes:
    raw = mesh.export(file_type="stl")
    return raw if isinstance(raw, bytes) else bytes(raw)


def _solve(mesh_bytes: bytes, study: FemStudyConfig, job_id: str = "rxn-test"):
    return StaticFemSolver().run_static_analysis(
        job_id=job_id,
        mesh_payload=mesh_bytes,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
    )


def test_benchmark_1_cantilever_beam_reaction_and_moment() -> None:
    """Cantilever beam: Rz = +F, My_root = +F*L (opposing tip load -F at x=L)."""
    length, width, height = 40.0, 10.0, 10.0
    box = trimesh.creation.box(extents=(length, width, height))
    box.apply_translation((length / 2, width / 2, height / 2))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="cant",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mat = IsotropicMaterial("Steel", 205_000.0, 0.29, 350.0, 7.87e-9, UnitSystem.MM_N_MPA)
    regions = (
        BoundaryRegion("root", "Root", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("tip", "Tip", PlaneSelector((length, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
    )
    force_z = -200.0
    study = FemStudyConfig(
        "cant",
        mat,
        regions,
        (SupportBC("root", SupportType.FIXED, support_set_name="Wall Anchor"),),
        (LoadCase("lc-1", "Tip Shear", (ForceLoad("tip", (0.0, 0.0, force_z)),)),),
    )
    summary, bundle_bytes = _solve(mesh_bytes, study, "b1-cant")
    rxn = summary.load_case_results[0].reactions
    assert rxn is not None
    assert rxn.equilibrium.status is EquilibriumStatus.PASSED
    assert rxn.supports[0].force_global[2] == pytest.approx(-force_z, rel=1e-4)
    # Moment about root centroid (0, 5, 5): r_tip x F = (40,0,0) x (0,0,-200) = (0, +8000, 0)
    # Reaction moment about root centroid must cancel it => My = -8000 N·mm
    assert rxn.supports[0].moment_about_centroid[1] == pytest.approx(force_z * length, rel=1e-3)
    assert rxn.support_sets[0].set_name == "Wall Anchor"

    csv_text = format_reactions_csv(rxn)
    assert "Wall Anchor" in csv_text
    assert "TOTAL" in csv_text

    # Scientific fields present and physically ordered: sigma_1 >= sigma_2 >= sigma_3
    with np.load(io.BytesIO(bundle_bytes), allow_pickle=False) as archive:
        s1 = archive["lc-1__sigma_1"]
        s2 = archive["lc-1__sigma_2"]
        s3 = archive["lc-1__sigma_3"]
        tresca = archive["lc-1__tresca_shear"]
        vm_unavg = archive["lc-1__von_mises_unaveraged"]
        vm_avg = archive["lc-1__von_mises"]
        eq_strain = archive["lc-1__equivalent_strain"]
        assert np.all(s1 >= s2 - 1e-4)
        assert np.all(s2 >= s3 - 1e-4)
        assert np.allclose(tresca, 0.5 * (s1 - s3), atol=1e-3)
        assert float(np.max(vm_unavg)) >= float(np.max(vm_avg)) * 0.99
        assert float(np.max(eq_strain)) > 0.0


def test_benchmark_2_simply_supported_beam_reactions() -> None:
    """Centered load on Pinned + Roller ends splits equally: Rz1 = Rz2 = -F/2."""
    length, width, height = 40.0, 10.0, 10.0
    box = trimesh.creation.box(extents=(length, width, height))
    box.apply_translation((length / 2, width / 2, height / 2))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="ss",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mat = IsotropicMaterial("Al", 68_900.0, 0.33, 276.0, 2.7e-9, UnitSystem.MM_N_MPA)
    regions = (
        BoundaryRegion(
            "left",
            "Left Pin",
            PointProximitySelector(
                ((0.0, width / 2, 0.0), (0.0, 0.0, 0.0), (0.0, width, 0.0)), 0.6
            ),
        ),
        BoundaryRegion(
            "right",
            "Right Roller",
            PointProximitySelector(
                ((length, width / 2, 0.0), (length, 0.0, 0.0), (length, width, 0.0)), 0.6
            ),
        ),
        BoundaryRegion(
            "mid",
            "Mid Load",
            PlaneSelector((length / 2, 0.0, height), (0.0, 0.0, 1.0), 1e-4),
        ),
    )
    supports = (
        SupportBC("left", SupportType.PINNED),
        SupportBC("right", SupportType.ROLLER, normal_axis=(0.0, 0.0, 1.0)),
    )
    study = FemStudyConfig(
        "ss",
        mat,
        regions,
        supports,
        (LoadCase("lc-1", "Center", (ForceLoad("mid", (0.0, 0.0, -400.0)),)),),
    )
    summary, _ = _solve(mesh_bytes, study, "b2-ss")
    rxn = summary.load_case_results[0].reactions
    assert rxn is not None
    assert rxn.equilibrium.status is EquilibriumStatus.PASSED
    by_id = {s.region_id: s for s in rxn.supports}
    assert by_id["left"].force_global[2] == pytest.approx(200.0, rel=5e-2)
    assert by_id["right"].force_global[2] == pytest.approx(200.0, rel=5e-2)


def test_benchmark_3_axially_loaded_bar_reactions() -> None:
    """Axially loaded bar: Rx = -Fx, Ry = Rz = 0."""
    box = trimesh.creation.box(extents=(30.0, 10.0, 10.0))
    box.apply_translation((15.0, 5.0, 5.0))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="ax",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mat = IsotropicMaterial("Steel", 205_000.0, 0.29, 350.0, 7.87e-9, UnitSystem.MM_N_MPA)
    regions = (
        BoundaryRegion("x0", "Base", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("x1", "End", PlaneSelector((30.0, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
    )
    study = FemStudyConfig(
        "ax",
        mat,
        regions,
        (SupportBC("x0", SupportType.FIXED),),
        (LoadCase("lc-1", "Axial", (ForceLoad("x1", (1500.0, 0.0, 0.0)),)),),
    )
    summary, _ = _solve(mesh_bytes, study, "b3-ax")
    rxn = summary.load_case_results[0].reactions
    assert rxn is not None
    assert rxn.equilibrium.status is EquilibriumStatus.PASSED
    assert rxn.total_reaction_force[0] == pytest.approx(-1500.0, rel=1e-4)
    assert rxn.total_reaction_force[1] == pytest.approx(0.0, abs=1e-4)
    assert rxn.total_reaction_force[2] == pytest.approx(0.0, abs=1e-4)


def test_benchmark_4_symmetric_plate_reactions() -> None:
    """Symmetric plate under centered force splits reactions evenly on opposite edges."""
    box = trimesh.creation.box(extents=(20.0, 20.0, 5.0))
    box.apply_translation((10.0, 10.0, 2.5))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="plate",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mat = IsotropicMaterial("Al", 68_900.0, 0.33, 276.0, 2.7e-9, UnitSystem.MM_N_MPA)
    regions = (
        BoundaryRegion("left", "Left", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("right", "Right", PlaneSelector((20.0, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("top", "Top", PlaneSelector((0.0, 0.0, 5.0), (0.0, 0.0, 1.0), 1e-4)),
    )
    study = FemStudyConfig(
        "plate",
        mat,
        regions,
        (SupportBC("left", SupportType.FIXED), SupportBC("right", SupportType.FIXED)),
        (LoadCase("lc-1", "Uniform", (ForceLoad("top", (0.0, 0.0, -600.0)),)),),
    )
    summary, _ = _solve(mesh_bytes, study, "b4-plate")
    rxn = summary.load_case_results[0].reactions
    assert rxn is not None
    assert rxn.equilibrium.status is EquilibriumStatus.PASSED
    by_id = {s.region_id: s for s in rxn.supports}
    assert by_id["left"].force_global[2] == pytest.approx(300.0, rel=1e-2)
    assert by_id["right"].force_global[2] == pytest.approx(300.0, rel=1e-2)


def test_benchmark_5_multi_loadcase_local_frame_refinement_and_api_bundle(
    app_client: TestClient,
) -> None:
    """Multi-loadcase, local frame rotation invariance, refinement, CSV, report & .zip."""
    box = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
    box.apply_translation((10.0, 5.0, 5.0))
    stl_bytes = _export_stl(box)
    mat = IsotropicMaterial("Steel", 205_000.0, 0.29, 350.0, 7.87e-9, UnitSystem.MM_N_MPA)
    regions = (
        BoundaryRegion("root", "Root", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("tip", "Tip", PlaneSelector((20.0, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
    )
    rot_frame = LocalCoordinateFrame(
        origin=(0.0, 5.0, 5.0),
        x_axis=(0.0, 0.0, 1.0),
        y_axis=(1.0, 0.0, 0.0),
    )
    study = FemStudyConfig(
        "mlc",
        mat,
        regions,
        (SupportBC("root", SupportType.FIXED, local_frame=rot_frame),),
        (
            LoadCase("lc-a", "Shear", (ForceLoad("tip", (0.0, 0.0, -100.0)),)),
            LoadCase("lc-b", "Pull", (ForceLoad("tip", (50.0, 0.0, 0.0)),)),
        ),
        load_combinations=(LoadCombination("combo-1", "Mix", (("lc-a", 1.5), ("lc-b", 2.0))),),
    )

    _, mesh_coarse = VoxelH8Mesher().generate_volume_mesh(
        stl_bytes, geometry_id="mlc", element_type=ElementType.H8, target_element_size=10.0
    )
    _, mesh_fine = VoxelH8Mesher().generate_volume_mesh(
        stl_bytes, geometry_id="mlc", element_type=ElementType.H8, target_element_size=5.0
    )
    s_c, _ = _solve(mesh_coarse, study, "b5-c")
    s_f, _ = _solve(mesh_fine, study, "b5-f")

    for res in (s_c, s_f):
        by_id = {c.load_case_id: c for c in res.load_case_results}
        rxn_a = by_id["lc-a"].reactions
        rxn_b = by_id["lc-b"].reactions
        rxn_mix = by_id["combo-1"].reactions
        assert rxn_a is not None and rxn_b is not None and rxn_mix is not None
        assert rxn_mix.equilibrium.status is EquilibriumStatus.PASSED
        assert rxn_mix.total_reaction_force[2] == pytest.approx(150.0, rel=1e-4)
        assert rxn_mix.total_reaction_force[0] == pytest.approx(-100.0, rel=1e-4)
        # Local frame rotated Z -> x_local: magnitude invariant
        fl = rxn_a.supports[0].force_local
        assert fl is not None
        assert fl[0] == pytest.approx(100.0, rel=1e-4)
        assert float(np.linalg.norm(fl)) == pytest.approx(rxn_a.supports[0].force_magnitude)

    # Full API test: reactions.csv, histogram, path-plot, report.html, .topologic.zip roundtrip
    proj_id = app_client.post(
        "/api/v1/projects", json={"name": "BundleTest", "description": "desc"}
    ).json()["id"]
    geom_id = app_client.post(
        f"/api/v1/projects/{proj_id}/geometries/upload",
        files={"file": ("part.stl", stl_bytes, "application/octet-stream")},
        data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up", "auto_repair": "true"},
    ).json()["id"]
    mesh_id = app_client.post(
        f"/api/v1/projects/{proj_id}/meshes",
        json={"geometry_id": geom_id, "element_type": "H8", "target_element_size": 5.0},
    ).json()["id"]

    job_id = app_client.post(
        f"/api/v1/projects/{proj_id}/studies/fem",
        json={
            "geometry_id": geom_id,
            "mesh_id": mesh_id,
            "unit_system": "mm_N_MPa",
            "material": {"preset_id": "steel_aisi_1020"},
            "regions": [
                {
                    "id": "r0",
                    "name": "Root",
                    "selector": {
                        "kind": "plane",
                        "point": [0.0, 5.0, 5.0],
                        "normal": [-1.0, 0.0, 0.0],
                        "tolerance": 0.1,
                    },
                },
                {
                    "id": "r1",
                    "name": "Tip",
                    "selector": {
                        "kind": "plane",
                        "point": [20.0, 5.0, 5.0],
                        "normal": [1.0, 0.0, 0.0],
                        "tolerance": 0.1,
                    },
                },
            ],
            "supports": [{"region_id": "r0", "support_type": "fixed"}],
            "load_cases": [
                {
                    "id": "lc-1",
                    "name": "Load",
                    "loads": [
                        {"kind": "force", "region_id": "r1", "force_vector": [0.0, 0.0, -100.0]}
                    ],
                }
            ],
        },
    ).json()["id"]

    for _ in range(50):
        st = app_client.get(f"/api/v1/jobs/{job_id}").json()["status"]
        if st in ("completed", "failed"):
            break
        time.sleep(0.05)
    assert st == "completed"

    assert app_client.get(f"/api/v1/jobs/{job_id}/reactions.csv").status_code == 200
    assert (
        app_client.get(
            f"/api/v1/jobs/{job_id}/fem-results/lc-1/histogram?field=sigma_1&bins=12"
        ).status_code
        == 200
    )
    pp_resp = app_client.post(
        f"/api/v1/jobs/{job_id}/fem-results/lc-1/path-plot",
        json={"field": "von_mises", "point_a": [0, 5, 5], "point_b": [20, 5, 5], "n_samples": 10},
    )
    assert pp_resp.status_code == 200
    assert len(pp_resp.json()["points"]) == 10

    html_resp = app_client.get(f"/api/v1/jobs/{job_id}/report.html")
    assert html_resp.status_code == 200
    assert "Topo_Logic" in html_resp.text

    zip_resp = app_client.get(f"/api/v1/projects/{proj_id}/export.topologic.zip")
    assert zip_resp.status_code == 200
    imp_resp = app_client.post(
        "/api/v1/projects/import-bundle",
        files={"file": ("backup.topologic.zip", zip_resp.content, "application/zip")},
    )
    assert imp_resp.status_code == 201
    new_proj_id = imp_resp.json()["id"]
    assert new_proj_id != proj_id
    geoms_imp = app_client.get(f"/api/v1/projects/{new_proj_id}/geometries").json()
    assert len(geoms_imp) == 1
