"""Verification tests for Phase 4.6.3: 12-material library, orthotropy, and region overrides."""

from __future__ import annotations

import numpy as np
import trimesh
from fastapi.testclient import TestClient

from topo_logic.domain import (
    BoundaryRegion,
    ElementType,
    FdmOrthotropyConfig,
    FemStudyConfig,
    ForceLoad,
    IsotropicMaterial,
    LayerOrientation,
    LoadCase,
    PlaneSelector,
    RegionMaterialAssignment,
    SupportBC,
    SupportType,
    UnitSystem,
)
from topo_logic.infrastructure.execution import ThreadingCancellationToken
from topo_logic.infrastructure.fem import StaticFemSolver
from topo_logic.infrastructure.fem.elasticity import (
    transversely_isotropic_constitutive_matrix,
)
from topo_logic.infrastructure.mesh import VoxelH8Mesher


def _export_stl(mesh: trimesh.Trimesh) -> bytes:
    raw = mesh.export(file_type="stl")
    return raw if isinstance(raw, bytes) else bytes(raw)


def test_expanded_12_material_library_api(app_client: TestClient) -> None:
    """Verify GET /api/v1/materials returns all 12 enriched presets with metadata."""
    resp = app_client.get("/api/v1/materials?unit_system=mm_N_MPa")
    assert resp.status_code == 200
    items = resp.json()
    ids = {m["id"] for m in items}
    expected = {
        "steel_aisi_1020",
        "aluminum_6061_t6",
        "aluminum_7075_t6",
        "stainless_304",
        "titanium_ti6al4v",
        "pla_generic",
        "petg_generic",
        "abs_generic",
        "asa_generic",
        "nylon_pa12",
        "petg_cf",
        "tough_resin_sla",
    }
    assert expected.issubset(ids)
    assert len(items) == 12
    for mat in items:
        assert mat["provenance"] in ("catalog", "measured", "estimated")
        assert mat["cost_per_kg"] is not None and mat["cost_per_kg"] > 0
        assert mat["fatigue_endurance_limit"] is not None and mat["fatigue_endurance_limit"] > 0
        assert mat["fatigue_basquin_slope"] is not None and mat["fatigue_basquin_slope"] < 0


def test_fdm_orthotropy_matrix_spd_and_layer_axis_deflection() -> None:
    """Verify transversely isotropic C is symmetric SPD and weakens loading along layer axis."""
    for axis in (LayerOrientation.X, LayerOrientation.Y, LayerOrientation.Z):
        c_mat = transversely_isotropic_constitutive_matrix(
            e_par=3000.0,
            nu_par=0.36,
            e_perp=1800.0,
            g_perp=600.0,
            layer_axis=axis,
        )
        assert np.allclose(c_mat, c_mat.T, atol=1e-10)
        eigvals = np.linalg.eigvalsh(c_mat)
        assert float(np.min(eigvals)) > 0.0

    # Cube under uniaxial tension along Z: layer_axis=Z must deform more than layer_axis=X
    cube = trimesh.creation.box(extents=(10.0, 10.0, 10.0))
    cube.apply_translation((5.0, 5.0, 5.0))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(cube),
        geometry_id="ortho-cube",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    regions = (
        BoundaryRegion("bot", "Bottom", PlaneSelector((0.0, 0.0, 0.0), (0.0, 0.0, -1.0), 1e-4)),
        BoundaryRegion("top", "Top", PlaneSelector((0.0, 0.0, 10.0), (0.0, 0.0, 1.0), 1e-4)),
    )
    lc = LoadCase("lc-1", "Tension Z", (ForceLoad("top", (0.0, 0.0, 100.0)),))
    sup = (SupportBC("bot", SupportType.FIXED),)

    def _solve_with_axis(axis: LayerOrientation) -> tuple[float, float]:
        mat = IsotropicMaterial(
            name="FDM PLA",
            youngs_modulus=3200.0,
            poissons_ratio=0.36,
            yield_strength=50.0,
            density=1.24e-9,
            unit_system=UnitSystem.MM_N_MPA,
            orthotropy=FdmOrthotropyConfig(
                enabled=True,
                layer_axis=axis,
                e_interlayer_ratio=0.5,
                g_interlayer_ratio=0.5,
                yield_interlayer_ratio=0.4,
            ),
        )
        study = FemStudyConfig(
            geometry_id="ortho-cube",
            material=mat,
            regions=regions,
            supports=sup,
            load_cases=(lc,),
            element_type=ElementType.H8,
        )
        summary, _ = StaticFemSolver().run_static_analysis(
            job_id=f"ortho-{axis.value}",
            mesh_payload=mesh_bytes,
            study=study,
            cancellation_token=ThreadingCancellationToken(),
        )
        r = summary.load_case_results[0]
        return r.displacement_stats.max_value, r.min_safety_factor

    u_z, sf_z = _solve_with_axis(LayerOrientation.Z)
    u_x, sf_x = _solve_with_axis(LayerOrientation.X)
    assert u_z > 1.5 * u_x
    assert sf_z < sf_x


def test_region_materials_stiffness_override() -> None:
    """Assigning a much stiffer material to half the bar reduces peak displacement."""
    bar = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
    bar.apply_translation((10.0, 5.0, 5.0))
    _, mesh_bytes = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(bar),
        geometry_id="rm-bar",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    regions = (
        BoundaryRegion("root", "Root", PlaneSelector((0.0, 0.0, 0.0), (-1.0, 0.0, 0.0), 1e-4)),
        BoundaryRegion("tip", "Tip", PlaneSelector((20.0, 0.0, 0.0), (1.0, 0.0, 0.0), 1e-4)),
    )
    soft = IsotropicMaterial("Soft", 2000.0, 0.35, 40.0, 1.2e-9, UnitSystem.MM_N_MPA)
    stiff = IsotropicMaterial("Stiff", 200_000.0, 0.3, 350.0, 7.8e-9, UnitSystem.MM_N_MPA)
    lc = LoadCase("lc-1", "Load", (ForceLoad("tip", (100.0, 0.0, 0.0)),))
    sup = (SupportBC("root", SupportType.FIXED),)

    base_study = FemStudyConfig("rm-bar", soft, regions, sup, (lc,))
    override_study = FemStudyConfig(
        "rm-bar",
        soft,
        regions,
        sup,
        (lc,),
        region_materials=(RegionMaterialAssignment("tip", stiff),),
    )
    s0, _ = StaticFemSolver().run_static_analysis(
        job_id="rm-0",
        mesh_payload=mesh_bytes,
        study=base_study,
        cancellation_token=ThreadingCancellationToken(),
    )
    s1, _ = StaticFemSolver().run_static_analysis(
        job_id="rm-1",
        mesh_payload=mesh_bytes,
        study=override_study,
        cancellation_token=ThreadingCancellationToken(),
    )
    assert s1.load_case_results[0].displacement_stats.max_value < (
        s0.load_case_results[0].displacement_stats.max_value
    )
