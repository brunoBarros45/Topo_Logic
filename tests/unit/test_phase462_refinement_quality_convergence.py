"""Verification tests for Phase 4.6.2: local refinement, quality map, and convergence."""

from __future__ import annotations

import numpy as np
import pytest
import trimesh
from fastapi.testclient import TestClient

from topo_logic.application.use_cases.run_mesh_convergence import evaluate_convergence_report
from topo_logic.domain import (
    ConvergenceLevelResult,
    DomainValidationError,
    ElementType,
    LocalRefinementZone,
    MeshQuality,
    RefinementZoneKind,
)
from topo_logic.infrastructure.exporters import export_mesh_quality_vtp
from topo_logic.infrastructure.fem.diagnostics import (
    compute_element_quality_arrays,
    compute_mesh_quality_report,
    project_element_quality_to_nodes,
)
from topo_logic.infrastructure.mesh import (
    GmshCliMesher,
    VoxelH8Mesher,
    deserialize_volume_mesh,
)
from topo_logic.infrastructure.mesh.gmsh_cli_mesher import _build_gmsh_refinement_lines


def _export_stl(mesh: trimesh.Trimesh) -> bytes:
    raw = mesh.export(file_type="stl")
    return raw if isinstance(raw, bytes) else bytes(raw)


def test_local_refinement_zone_validation_and_gmsh_script_generation() -> None:
    """Validate LocalRefinementZone domain rules and Gmsh Distance/Threshold/Min output."""
    with pytest.raises(DomainValidationError):
        LocalRefinementZone(
            id="bad-sphere",
            kind=RefinementZoneKind.SPHERE,
            target_size=1.0,
            center=(0.0, 0.0, 0.0),
            radius=None,
        )

    with pytest.raises(DomainValidationError):
        LocalRefinementZone(
            id="bad-face",
            kind=RefinementZoneKind.FACE_REGION,
            target_size=1.0,
        )

    zones = (
        LocalRefinementZone(
            id="curv-1",
            kind=RefinementZoneKind.CURVATURE_FEATURES,
            target_size=1.5,
        ),
        LocalRefinementZone(
            id="sph-1",
            kind=RefinementZoneKind.SPHERE,
            target_size=1.0,
            center=(5.0, 5.0, 5.0),
            radius=2.0,
        ),
        LocalRefinementZone(
            id="face-1",
            kind=RefinementZoneKind.FACE_REGION,
            target_size=1.2,
            sample_points=((0.0, 0.0, 0.0), (0.0, 5.0, 0.0)),
        ),
    )
    lines, min_len, has_bg = _build_gmsh_refinement_lines(zones, global_size=5.0)
    script = "\n".join(lines)
    assert has_bg is True
    assert min_len == pytest.approx(1.0)
    assert "Point(100000)" in script
    assert "Field[1] = Distance;" in script
    assert "Field[2] = Threshold;" in script
    assert "Field[5] = Min;" in script
    assert "Background Field = 5;" in script
    assert "Mesh.MeshSizeFromCurvature =" in script

    gmsh = GmshCliMesher()
    if gmsh.is_available():
        box = trimesh.creation.box(extents=(20.0, 20.0, 20.0))
        box.apply_translation((10.0, 10.0, 10.0))
        sphere_zone = (
            LocalRefinementZone(
                id="local-corner",
                kind=RefinementZoneKind.SPHERE,
                target_size=1.8,
                center=(0.0, 0.0, 0.0),
                radius=4.0,
                transition_distance=4.0,
            ),
        )
        _summary, raw_mesh = gmsh.generate_volume_mesh(
            _export_stl(box),
            geometry_id="gmsh-ref",
            element_type=ElementType.C3D4,
            target_element_size=6.5,
            refinement_zones=sphere_zone,
        )
        mesh = deserialize_volume_mesh(raw_mesh)
        arrays = compute_element_quality_arrays(mesh)
        centroids = np.mean(mesh.nodes[mesh.elements[:, :4]], axis=1)
        dists = np.linalg.norm(centroids, axis=1)
        near_sizes = arrays["element_size"][dists < 4.5]
        far_sizes = arrays["element_size"][dists > 18.0]
        assert len(near_sizes) > 0 and len(far_sizes) > 0
        assert float(np.mean(near_sizes)) < float(np.mean(far_sizes))


def test_mesh_quality_report_and_quality_vtp_for_h8_and_api(
    app_client: TestClient,
) -> None:
    """Verify quality report, nodal projection, VTP export, and estimate/quality API routes."""
    box = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
    box.apply_translation((10.0, 5.0, 5.0))
    stl_bytes = _export_stl(box)

    _summary, raw_bytes = VoxelH8Mesher().generate_volume_mesh(
        stl_bytes,
        geometry_id="q-box",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    mesh = deserialize_volume_mesh(raw_bytes)
    report = compute_mesh_quality_report("q-box", mesh)
    assert report.element_count == len(mesh.elements)
    assert report.poor_element_count == 0
    assert report.scaled_jacobian.min_value == pytest.approx(1.0)
    assert sum(b.count for b in report.scaled_jacobian.histogram) == len(mesh.elements)

    elem_arrays = compute_element_quality_arrays(mesh)
    nodal = project_element_quality_to_nodes(mesh, elem_arrays)
    vtp_bytes = export_mesh_quality_vtp(mesh, nodal)
    assert b'Name="scaled_jacobian"' in vtp_bytes
    assert b'Name="aspect_ratio"' in vtp_bytes
    assert b'Name="element_size"' in vtp_bytes

    proj_resp = app_client.post("/api/v1/projects", json={"name": "P462", "description": ""})
    assert proj_resp.status_code == 201
    project_id = proj_resp.json()["id"]

    up_resp = app_client.post(
        f"/api/v1/projects/{project_id}/geometries/upload",
        files={"file": ("box.stl", stl_bytes, "application/octet-stream")},
        data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up", "auto_repair": "true"},
    )
    assert up_resp.status_code == 201
    geom_id = up_resp.json()["id"]

    est_resp = app_client.get(
        f"/api/v1/projects/{project_id}/geometries/{geom_id}/mesh-estimate"
        "?element_type=H8&quality=medium"
    )
    assert est_resp.status_code == 200
    est = est_resp.json()
    assert est["estimated_element_size"] > 0.0
    assert est["estimated_element_count"] >= 1
    assert est["length_unit"] == "mm"

    mesh_resp = app_client.post(
        f"/api/v1/projects/{project_id}/meshes",
        json={
            "geometry_id": geom_id,
            "element_type": "H8",
            "target_element_size": 5.0,
        },
    )
    assert mesh_resp.status_code == 201
    mesh_id = mesh_resp.json()["id"]

    q_resp = app_client.get(f"/api/v1/meshes/{mesh_id}/quality")
    assert q_resp.status_code == 200
    assert q_resp.json()["element_count"] == mesh_resp.json()["element_count"]

    vtp_resp = app_client.get(f"/api/v1/meshes/{mesh_id}/quality.vtp")
    assert vtp_resp.status_code == 200
    assert b'Name="scaled_jacobian"' in vtp_resp.content


def test_mesh_convergence_study_api_and_singularity_detection(
    app_client: TestClient,
) -> None:
    """Verify Coarse->Medium->Fine API convergence study and singularity flag logic."""
    # Direct unit test of singularity detection logic
    synth_levels = (
        ConvergenceLevelResult(
            quality=MeshQuality.COARSE,
            mesh_id="m1",
            element_type=ElementType.H8,
            target_element_size=10.0,
            node_count=100,
            element_count=40,
            dof_count=300,
            max_displacement=0.100,
            max_von_mises=50.0,
            strain_energy=10.0,
        ),
        ConvergenceLevelResult(
            quality=MeshQuality.MEDIUM,
            mesh_id="m2",
            element_type=ElementType.H8,
            target_element_size=5.0,
            node_count=500,
            element_count=320,
            dof_count=1500,
            max_displacement=0.101,
            max_von_mises=70.0,
            strain_energy=10.1,
            disp_rel_change_percent=1.0,
            stress_rel_change_percent=40.0,
            energy_rel_change_percent=1.0,
        ),
        ConvergenceLevelResult(
            quality=MeshQuality.FINE,
            mesh_id="m3",
            element_type=ElementType.H8,
            target_element_size=2.5,
            node_count=2500,
            element_count=2000,
            dof_count=7500,
            max_displacement=0.1015,
            max_von_mises=95.0,
            strain_energy=10.15,
            disp_rel_change_percent=0.5,
            stress_rel_change_percent=35.7,
            energy_rel_change_percent=0.5,
        ),
    )
    sing_report = evaluate_convergence_report(
        geometry_id="g-sing",
        element_type=ElementType.H8,
        load_case_id="lc-1",
        displacement_unit="mm",
        stress_unit="MPa",
        levels=synth_levels,
    )
    assert sing_report.displacement_converged is True
    assert sing_report.energy_converged is True
    assert sing_report.stress_converged is False
    assert sing_report.singularity_suspected is True

    # End-to-end API convergence study on a cantilever box
    box = trimesh.creation.box(extents=(30.0, 10.0, 10.0))
    box.apply_translation((15.0, 5.0, 5.0))
    stl_bytes = _export_stl(box)

    proj_id = app_client.post(
        "/api/v1/projects", json={"name": "ConvProj", "description": ""}
    ).json()["id"]
    geom_id = app_client.post(
        f"/api/v1/projects/{proj_id}/geometries/upload",
        files={"file": ("beam.stl", stl_bytes, "application/octet-stream")},
        data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up", "auto_repair": "true"},
    ).json()["id"]

    conv_resp = app_client.post(
        f"/api/v1/projects/{proj_id}/studies/fem/convergence",
        json={
            "geometry_id": geom_id,
            "unit_system": "mm_N_MPa",
            "material": {"preset_id": "aluminum_6061_t6"},
            "regions": [
                {
                    "id": "fixed",
                    "name": "Fixed",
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
                        "point": [30.0, 5.0, 5.0],
                        "normal": [1.0, 0.0, 0.0],
                        "tolerance": 0.5,
                    },
                },
            ],
            "supports": [{"region_id": "fixed", "support_type": "fixed"}],
            "load_cases": [
                {
                    "id": "lc-1",
                    "name": "Tip Load",
                    "loads": [
                        {
                            "kind": "force",
                            "region_id": "tip",
                            "force_vector": [0.0, 0.0, -500.0],
                        }
                    ],
                }
            ],
            "element_type": "H8",
            "qualities": ["coarse", "medium"],
        },
    )
    assert conv_resp.status_code == 200
    body = conv_resp.json()
    assert len(body["levels"]) == 2
    assert body["levels"][1]["dof_count"] > body["levels"][0]["dof_count"]
    assert body["levels"][0]["disp_rel_change_percent"] is None
    assert body["levels"][1]["disp_rel_change_percent"] is not None
