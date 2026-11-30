"""Tests for Phase 4.5 domain selectors, TorqueLoad, scale-invariant sizing, and Gmsh/H8 meshing."""

from __future__ import annotations

import io
import math
import time

import numpy as np
import pytest
import trimesh
from scipy import ndimage

from topo_logic.domain import (
    BoundaryRegion,
    ElementType,
    FemStudyConfig,
    ForceLoad,
    IsotropicMaterial,
    LoadCase,
    MeshQuality,
    PlaneSelector,
    SolverKind,
    SupportBC,
    SupportType,
    SurfacePatchSelector,
    TorqueLoad,
    UnitSystem,
    recommend_element_size,
)
from topo_logic.infrastructure.execution import ThreadingCancellationToken
from topo_logic.infrastructure.fem import StaticFemSolver
from topo_logic.infrastructure.mesh import (
    GmshCliMesher,
    TrimeshSurfaceRepairer,
    VoxelH8Mesher,
    deserialize_volume_mesh,
    discover_gmsh_executable,
)


def _export_stl(mesh: trimesh.Trimesh) -> bytes:
    raw = mesh.export(file_type="stl")
    return raw if isinstance(raw, bytes) else bytes(raw)


def _make_l_bracket_stl(arm: float = 40.0, width: float = 12.0, wall: float = 1.5) -> bytes:
    leg_a = trimesh.creation.box(extents=(arm, width, wall))
    leg_a.apply_translation((0.5 * arm, 0.5 * width, 0.5 * wall))
    leg_b = trimesh.creation.box(extents=(wall, width, arm))
    leg_b.apply_translation((0.5 * wall, 0.5 * width, 0.5 * arm))
    combined = trimesh.util.concatenate([leg_a, leg_b])
    return _export_stl(combined)


def test_recommend_element_size_scales_to_micro_and_meter_parts() -> None:
    repairer = TrimeshSurfaceRepairer()

    small_mm = _export_stl(trimesh.creation.box(extents=(5.0, 2.0, 1.0)))
    res_small = repairer.diagnose_and_repair(
        small_mm, unit_system=UnitSystem.MM_N_MPA, auto_repair=True
    )
    h_small = recommend_element_size(res_small.diagnostics, ElementType.H8, MeshQuality.MEDIUM)
    assert 0.1 < h_small < 0.8

    small_m = _export_stl(trimesh.creation.box(extents=(0.05, 0.02, 0.01)))
    res_m = repairer.diagnose_and_repair(
        small_m, unit_system=UnitSystem.M_N_PA, auto_repair=True
    )
    h_m = recommend_element_size(res_m.diagnostics, ElementType.C3D10, MeshQuality.MEDIUM)
    assert 0.001 < h_m < 0.01


def test_voxel_mesher_thin_part_has_zero_floating_islands() -> None:
    # Thin cylinder shell / shaft in mm where single-center sampling used to under-sample
    cyl = trimesh.creation.cylinder(radius=2.0, height=10.0, sections=24)
    stl_bytes = _export_stl(cyl)
    mesher = VoxelH8Mesher()
    summary, payload = mesher.generate_volume_mesh(
        stl_bytes,
        geometry_id="geom-small-cyl",
        element_type=ElementType.H8,
        target_element_size=0.45,
    )
    assert summary.element_count > 100
    mesh_data = deserialize_volume_mesh(payload)
    assert mesh_data.voxel_shape is not None
    assert mesh_data.active_voxel_ijk is not None

    occ = np.zeros(mesh_data.voxel_shape, dtype=bool)
    ijk = mesh_data.active_voxel_ijk
    occ[ijk[:, 0], ijk[:, 1], ijk[:, 2]] = True
    six_conn = ndimage.generate_binary_structure(3, 1)
    _, n_comp = ndimage.label(occ, structure=six_conn)
    assert n_comp == 1


def test_surface_patch_selector_projects_onto_h8_and_solves_torque() -> None:
    box = trimesh.creation.box(extents=(40.0, 16.0, 16.0))
    box.apply_translation((20.0, 8.0, 8.0))
    stl_bytes = _export_stl(box)
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        stl_bytes,
        geometry_id="geom-torque-box",
        element_type=ElementType.H8,
        target_element_size=4.0,
    )

    sample_pts = ((40.0, 4.0, 4.0), (40.0, 12.0, 4.0), (40.0, 12.0, 12.0), (40.0, 4.0, 12.0))
    sample_norms = ((1.0, 0.0, 0.0),) * 4

    material = IsotropicMaterial(
        name="Steel",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    study = FemStudyConfig(
        geometry_id="geom-torque-box",
        material=material,
        regions=(
            BoundaryRegion(
                id="fix-root",
                name="Root",
                selector=PlaneSelector(
                    point=(0.0, 8.0, 8.0), normal=(1.0, 0.0, 0.0), tolerance=0.2
                ),
            ),
            BoundaryRegion(
                id="torque-tip",
                name="Tip",
                selector=SurfacePatchSelector(
                    sample_points=sample_pts,
                    sample_normals=sample_norms,
                    search_radius=2.5,
                ),
            ),
        ),
        supports=(SupportBC(region_id="fix-root", support_type=SupportType.FIXED),),
        load_cases=(
            LoadCase(
                id="lc-torsion",
                name="Pure Torque",
                loads=(
                    TorqueLoad(
                        region_id="torque-tip",
                        torque_magnitude=10_000.0,  # 10 N*m in mm_N_MPa
                        axis=(1.0, 0.0, 0.0),
                    ),
                ),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.DIRECT,
    )
    summary, fields_bytes = StaticFemSolver().run_static_analysis(
        job_id="job-torque-h8",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
    )
    res = summary.load_case_results[0]
    assert res.equilibrium.is_balanced
    assert res.displacement_stats.max_value > 0.0
    assert res.von_mises_stats.max_value > 0.0

    with np.load(io.BytesIO(fields_bytes), allow_pickle=False) as zf:
        u = zf["lc-torsion__displacement"]
        # Pure torque around +X must produce zero mean axial elongation along X at tip
        mesh_data = deserialize_volume_mesh(mesh_payload)
        tip_nodes = mesh_data.nodes[:, 0] > 39.5
        assert abs(float(np.mean(u[tip_nodes, 0]))) < 1e-4


@pytest.mark.skipif(
    discover_gmsh_executable() is None,
    reason="External Gmsh CLI binary not found",
)
def test_gmsh_c3d10_shaft_torsion_benchmark_and_surface_patch() -> None:
    radius = 6.0
    length = 30.0
    cyl = trimesh.creation.cylinder(radius=radius, height=length, sections=28)
    cyl.apply_translation((0.0, 0.0, 0.5 * length))
    stl_bytes = _export_stl(cyl)

    summary, mesh_payload = GmshCliMesher().generate_volume_mesh(
        stl_bytes,
        geometry_id="geom-cyl-gmsh",
        element_type=ElementType.C3D10,
        target_element_size=3.0,
    )
    assert summary.element_type is ElementType.C3D10
    assert summary.min_scaled_jacobian > 0.0
    assert abs(summary.total_volume - float(cyl.volume)) / float(cyl.volume) < 0.03

    material = IsotropicMaterial(
        name="Aluminum",
        youngs_modulus=69_000.0,
        poissons_ratio=0.33,
        yield_strength=275.0,
        density=2.7e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    top_pts = tuple(
        (3.5 * math.cos(a), 3.5 * math.sin(a), length)
        for a in (0.0, 1.5, 3.0, 4.5)
    )
    top_norms = ((0.0, 0.0, 1.0),) * len(top_pts)

    torque_nmm = 5_000.0  # 5 N*m
    study = FemStudyConfig(
        geometry_id="geom-cyl-gmsh",
        material=material,
        regions=(
            BoundaryRegion(
                id="base-clamp",
                name="Base",
                selector=PlaneSelector(
                    point=(0.0, 0.0, 0.0), normal=(0.0, 0.0, 1.0), tolerance=0.2
                ),
            ),
            BoundaryRegion(
                id="top-torque",
                name="TopFace",
                selector=SurfacePatchSelector(
                    sample_points=top_pts,
                    sample_normals=top_norms,
                    search_radius=3.5,
                ),
            ),
        ),
        supports=(SupportBC(region_id="base-clamp", support_type=SupportType.FIXED),),
        load_cases=(
            LoadCase(
                id="lc-twist",
                name="Torsion",
                loads=(
                    TorqueLoad(
                        region_id="top-torque",
                        torque_magnitude=torque_nmm,
                        axis=(0.0, 0.0, 1.0),
                    ),
                ),
            ),
            LoadCase(
                id="lc-bend",
                name="Side Shear",
                loads=(ForceLoad(region_id="top-torque", force_vector=(200.0, 0.0, 0.0)),),
            ),
        ),
        element_type=ElementType.C3D10,
        solver_kind=SolverKind.DIRECT,
    )
    fem_summary, fields_bytes = StaticFemSolver().run_static_analysis(
        job_id="job-gmsh-torsion",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
    )
    twist_res = fem_summary.load_case_results[0]
    assert twist_res.equilibrium.is_balanced

    # Analytical tip displacement magnitude at outer fiber: u_max = r * theta, theta = T*L/(G*J)
    shear_mod = material.youngs_modulus / (2.0 * (1.0 + material.poissons_ratio))
    j_polar = 0.5 * math.pi * (radius**4)
    theta_exact = (torque_nmm * length) / (shear_mod * j_polar)
    u_tip_exact = radius * theta_exact

    with np.load(io.BytesIO(fields_bytes), allow_pickle=False) as zf:
        u_twist = zf["lc-twist__displacement_magnitude"]
        u_max = float(np.max(u_twist))
    assert abs(u_max - u_tip_exact) / u_tip_exact < 0.15


def test_gmsh_c3d10_fast_on_repaired_box() -> None:
    mesher = GmshCliMesher()
    if not mesher.is_available():
        pytest.skip("External Gmsh CLI binary not found")

    box = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
    repaired = TrimeshSurfaceRepairer().diagnose_and_repair(
        _export_stl(box),
        unit_system=UnitSystem.MM_N_MPA,
        auto_repair=True,
    )
    t0 = time.perf_counter()
    summary, _ = mesher.generate_volume_mesh(
        repaired.repaired_stl_bytes,
        geometry_id="geom-repaired-box",
        element_type=ElementType.C3D10,
        target_element_size=2.5,
    )
    elapsed = time.perf_counter() - t0
    assert elapsed < 10.0
    assert summary.element_count > 0
    assert summary.min_scaled_jacobian > 0.0


def test_topopt_preserve_boundary_regions_keeps_bc_elements_solid() -> None:
    from topo_logic.domain import FilterKind, OptimizerKind, TopOptStudyConfig
    from topo_logic.infrastructure.topopt import SimpTopologyOptimizer

    box = trimesh.creation.box(extents=(24.0, 8.0, 8.0))
    box.apply_translation((12.0, 4.0, 4.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="geom-topopt-preserve",
        element_type=ElementType.H8,
        target_element_size=2.0,
    )
    material = IsotropicMaterial(
        name="Steel",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    fem_cfg = FemStudyConfig(
        geometry_id="geom-topopt-preserve",
        material=material,
        regions=(
            BoundaryRegion(
                id="fix-x0",
                name="Fixed",
                selector=PlaneSelector(
                    point=(0.0, 4.0, 4.0), normal=(1.0, 0.0, 0.0), tolerance=0.2
                ),
            ),
            BoundaryRegion(
                id="load-x24",
                name="Loaded",
                selector=PlaneSelector(
                    point=(24.0, 4.0, 4.0), normal=(1.0, 0.0, 0.0), tolerance=0.2
                ),
            ),
        ),
        supports=(SupportBC(region_id="fix-x0", support_type=SupportType.FIXED),),
        load_cases=(
            LoadCase(
                id="lc-1",
                name="Tip Shear",
                loads=(ForceLoad(region_id="load-x24", force_vector=(0.0, 0.0, -500.0)),),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.DIRECT,
    )
    study = TopOptStudyConfig(
        fem_config=fem_cfg,
        target_volume_fraction=0.5,
        filter_kind=FilterKind.HEAVISIDE_PROJECTION,
        optimizer_kind=OptimizerKind.OC,
        max_iterations=10,
        preserve_boundary_regions=True,
    )
    _, density_payload = SimpTopologyOptimizer().run_optimization(
        job_id="job-preserve-bc",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
        on_iteration=lambda _ev: None,
    )
    mesh = deserialize_volume_mesh(mesh_payload)
    fix_elem_mask = np.any(mesh.nodes[mesh.elements, 0] < 0.1, axis=1)
    load_elem_mask = np.any(mesh.nodes[mesh.elements, 0] > 23.9, axis=1)
    with np.load(io.BytesIO(density_payload), allow_pickle=False) as zf:
        densities = np.asarray(zf["densities_phys"], dtype=np.float64)
    assert np.all(densities[fix_elem_mask] >= 0.99)
    assert np.all(densities[load_elem_mask] >= 0.99)


def test_static_fem_solver_emits_monotonic_progress_callbacks() -> None:
    box = trimesh.creation.box(extents=(12.0, 4.0, 4.0))
    box.apply_translation((6.0, 2.0, 2.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="geom-progress",
        element_type=ElementType.H8,
        target_element_size=2.0,
    )
    material = IsotropicMaterial(
        name="Aluminum",
        youngs_modulus=69_000.0,
        poissons_ratio=0.33,
        yield_strength=275.0,
        density=2.7e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    study = FemStudyConfig(
        geometry_id="geom-progress",
        material=material,
        regions=(
            BoundaryRegion(
                id="r-fix",
                name="Fix",
                selector=PlaneSelector(
                    point=(0.0, 2.0, 2.0), normal=(1.0, 0.0, 0.0), tolerance=0.2
                ),
            ),
            BoundaryRegion(
                id="r-load",
                name="Load",
                selector=PlaneSelector(
                    point=(12.0, 2.0, 2.0), normal=(1.0, 0.0, 0.0), tolerance=0.2
                ),
            ),
        ),
        supports=(SupportBC(region_id="r-fix", support_type=SupportType.FIXED),),
        load_cases=(
            LoadCase(
                id="lc-1",
                name="Pull",
                loads=(ForceLoad(region_id="r-load", force_vector=(100.0, 0.0, 0.0)),),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.AUTO,
    )
    updates: list[tuple[float, str]] = []
    StaticFemSolver().run_static_analysis(
        job_id="job-progress",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
        on_progress=lambda p, m: updates.append((p, m)),
    )
    assert [p for p, _ in updates] == [0.25, 0.40, 0.60, 0.82]


def test_fem_section_band_clamps_lower_and_stiffens_upper_cap() -> None:
    from topo_logic.domain import BandAxis, SectionBandConfig

    cyl = trimesh.creation.cylinder(radius=6.0, height=30.0, sections=20)
    cyl.apply_translation((0.0, 0.0, 15.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(cyl),
        geometry_id="geom-band-fem",
        element_type=ElementType.H8,
        target_element_size=2.0,
    )
    material = IsotropicMaterial(
        name="Steel",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    band = SectionBandConfig(
        axis=BandAxis.Z,
        plane1_coord=10.0,
        plane2_coord=20.0,
        fix_lower_cap=True,
        rigid_upper_cap=True,
        protect_outside_in_topopt=True,
        rigid_stiffness_factor=500.0,
    )
    study = FemStudyConfig(
        geometry_id="geom-band-fem",
        material=material,
        regions=(
            BoundaryRegion(
                id="top-cap",
                name="Top",
                selector=PlaneSelector(
                    point=(0.0, 0.0, 30.0), normal=(0.0, 0.0, 1.0), tolerance=0.3
                ),
            ),
        ),
        supports=(),
        load_cases=(
            LoadCase(
                id="lc-twist",
                name="Torque",
                loads=(
                    TorqueLoad(
                        region_id="top-cap",
                        torque_magnitude=15_000.0,
                        axis=(0.0, 0.0, 1.0),
                    ),
                ),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.AUTO,
        section_band=band,
    )
    summary, fields_bytes = StaticFemSolver().run_static_analysis(
        job_id="job-band-fem",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
    )
    assert summary.load_case_results[0].equilibrium.is_balanced
    mesh = deserialize_volume_mesh(mesh_payload)
    with np.load(io.BytesIO(fields_bytes), allow_pickle=False) as zf:
        u = zf["lc-twist__displacement_magnitude"]
    lower_nodes = mesh.nodes[:, 2] <= 10.001
    mid_nodes = (mesh.nodes[:, 2] > 12.0) & (mesh.nodes[:, 2] < 18.0)
    upper_nodes = mesh.nodes[:, 2] >= 22.0
    assert np.max(u[lower_nodes]) < 1e-8
    assert np.max(u[upper_nodes]) > np.mean(u[mid_nodes]) > 0.0


def test_topopt_section_band_protects_outside_caps_as_solid() -> None:
    from topo_logic.domain import (
        BandAxis,
        FilterKind,
        OptimizerKind,
        SectionBandConfig,
        TopOptStudyConfig,
    )
    from topo_logic.infrastructure.topopt import SimpTopologyOptimizer

    box = trimesh.creation.box(extents=(24.0, 8.0, 8.0))
    box.apply_translation((12.0, 4.0, 4.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="geom-band-topopt",
        element_type=ElementType.H8,
        target_element_size=2.0,
    )
    material = IsotropicMaterial(
        name="Steel",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    band = SectionBandConfig(
        axis=BandAxis.X,
        plane1_coord=6.0,
        plane2_coord=18.0,
        fix_lower_cap=True,
        rigid_upper_cap=True,
        protect_outside_in_topopt=True,
    )
    fem_cfg = FemStudyConfig(
        geometry_id="geom-band-topopt",
        material=material,
        regions=(
            BoundaryRegion(
                id="tip",
                name="Tip",
                selector=PlaneSelector(
                    point=(24.0, 4.0, 4.0), normal=(1.0, 0.0, 0.0), tolerance=0.2
                ),
            ),
        ),
        supports=(),
        load_cases=(
            LoadCase(
                id="lc-1",
                name="Shear",
                loads=(ForceLoad(region_id="tip", force_vector=(0.0, 0.0, -500.0)),),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.AUTO,
        section_band=band,
    )
    study = TopOptStudyConfig(
        fem_config=fem_cfg,
        target_volume_fraction=0.45,
        filter_kind=FilterKind.HEAVISIDE_PROJECTION,
        optimizer_kind=OptimizerKind.OC,
        max_iterations=8,
    )
    _, density_payload = SimpTopologyOptimizer().run_optimization(
        job_id="job-band-topopt",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
        on_iteration=lambda _ev: None,
    )
    mesh = deserialize_volume_mesh(mesh_payload)
    centers_x = mesh.nodes[mesh.elements, 0].mean(axis=1)
    outside = (centers_x <= 6.0) | (centers_x >= 18.0)
    with np.load(io.BytesIO(density_payload), allow_pickle=False) as zf:
        densities = np.asarray(zf["densities_phys"], dtype=np.float64)
    assert np.all(densities[outside] >= 0.99)
    assert float(np.mean(densities[~outside])) < 0.70


def test_fem_soft_springs_counter_torsion_twists_both_ends_oppositely() -> None:
    """Free-body soft_springs + opposing end torques twist +Z and -Z in opposite directions."""
    from topo_logic.domain import (
        BandAxis,
        BoundaryRegion,
        FemStudyConfig,
        IsotropicMaterial,
        LoadCase,
        PlaneSelector,
        SectionBandConfig,
        SolverKind,
        TorqueLoad,
        UnitSystem,
    )
    from topo_logic.infrastructure.fem import StaticFemSolver

    cyl = trimesh.creation.cylinder(radius=6.0, height=24.0, sections=24)
    cyl.apply_translation((0.0, 0.0, 12.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(cyl),
        geometry_id="geom-wring",
        element_type=ElementType.H8,
        target_element_size=2.0,
    )
    material = IsotropicMaterial(
        name="Aluminum",
        youngs_modulus=69_000.0,
        poissons_ratio=0.33,
        yield_strength=276.0,
        density=2.7e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    band = SectionBandConfig(
        axis=BandAxis.Z,
        plane1_coord=4.0,
        plane2_coord=20.0,
        fix_lower_cap=False,
        rigid_lower_cap=True,
        rigid_upper_cap=True,
    )
    study = FemStudyConfig(
        geometry_id="geom-wring",
        material=material,
        regions=(
            BoundaryRegion(
                id="top-cap",
                name="Top",
                selector=PlaneSelector(
                    point=(0.0, 0.0, 24.0), normal=(0.0, 0.0, 1.0), tolerance=0.25
                ),
            ),
            BoundaryRegion(
                id="bot-cap",
                name="Bot",
                selector=PlaneSelector(
                    point=(0.0, 0.0, 0.0), normal=(0.0, 0.0, 1.0), tolerance=0.25
                ),
            ),
        ),
        supports=(),
        load_cases=(
            LoadCase(
                id="lc-1",
                name="Counter Torsion",
                loads=(
                    TorqueLoad(
                        region_id="top-cap",
                        torque_magnitude=10_000.0,
                        axis=(0.0, 0.0, 1.0),
                        origin=(0.0, 0.0, 12.0),
                    ),
                    TorqueLoad(
                        region_id="bot-cap",
                        torque_magnitude=-10_000.0,
                        axis=(0.0, 0.0, 1.0),
                        origin=(0.0, 0.0, 12.0),
                    ),
                ),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.AUTO,
        section_band=band,
        soft_springs=True,
    )
    summary, bundle = StaticFemSolver().run_static_analysis(
        job_id="job-wring-fem",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
    )
    lc = summary.load_case_results[0]
    assert lc.equilibrium.is_balanced
    assert lc.von_mises_stats.max_value > 0.0

    mesh = deserialize_volume_mesh(mesh_payload)
    with np.load(io.BytesIO(bundle), allow_pickle=False) as zf:
        disp = np.asarray(zf["lc-1__displacement"], dtype=np.float64)
    r_xy = np.hypot(mesh.nodes[:, 0], mesh.nodes[:, 1])
    outer = r_xy > 3.5
    top_nodes = (mesh.nodes[:, 2] >= 23.0) & outer
    bot_nodes = (mesh.nodes[:, 2] <= 1.0) & outer
    mid_nodes = (np.abs(mesh.nodes[:, 2] - 12.0) <= 1.2) & outer

    # Tangential displacement u_theta = (-y * ux + x * uy) / r
    u_theta = (-mesh.nodes[:, 1] * disp[:, 0] + mesh.nodes[:, 0] * disp[:, 1]) / np.maximum(
        r_xy, 1e-6
    )
    mean_top_ut = float(np.mean(u_theta[top_nodes]))
    mean_bot_ut = float(np.mean(u_theta[bot_nodes]))
    mean_mid_ut = float(np.mean(u_theta[mid_nodes]))

    assert mean_top_ut > 1e-4
    assert mean_bot_ut < -1e-4
    assert abs(mean_mid_ut) < 0.25 * mean_top_ut


def test_topopt_soft_springs_counter_torsion_converges() -> None:
    """SIMP TopOpt runs cleanly with soft_springs=True (no fixed support) and protects both caps."""
    from topo_logic.domain import (
        BandAxis,
        BoundaryRegion,
        FilterKind,
        OptimizerKind,
        PlaneSelector,
        SectionBandConfig,
        TopOptStudyConfig,
        TorqueLoad,
    )
    from topo_logic.infrastructure.topopt import SimpTopologyOptimizer

    cyl = trimesh.creation.cylinder(radius=6.0, height=24.0, sections=20)
    cyl.apply_translation((0.0, 0.0, 12.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(cyl),
        geometry_id="geom-wring-topopt",
        element_type=ElementType.H8,
        target_element_size=2.0,
    )
    material = IsotropicMaterial(
        name="Steel",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
    )
    band = SectionBandConfig(
        axis=BandAxis.Z,
        plane1_coord=5.0,
        plane2_coord=19.0,
        fix_lower_cap=False,
        rigid_lower_cap=True,
        rigid_upper_cap=True,
        protect_outside_in_topopt=True,
    )
    fem_cfg = FemStudyConfig(
        geometry_id="geom-wring-topopt",
        material=material,
        regions=(
            BoundaryRegion(
                id="top-cap",
                name="Top",
                selector=PlaneSelector(
                    point=(0.0, 0.0, 24.0), normal=(0.0, 0.0, 1.0), tolerance=0.25
                ),
            ),
            BoundaryRegion(
                id="bot-cap",
                name="Bot",
                selector=PlaneSelector(
                    point=(0.0, 0.0, 0.0), normal=(0.0, 0.0, 1.0), tolerance=0.25
                ),
            ),
        ),
        supports=(),
        load_cases=(
            LoadCase(
                id="lc-1",
                name="Counter Torsion",
                loads=(
                    TorqueLoad(region_id="top-cap", torque_magnitude=8000.0, axis=(0.0, 0.0, 1.0)),
                    TorqueLoad(region_id="bot-cap", torque_magnitude=-8000.0, axis=(0.0, 0.0, 1.0)),
                ),
            ),
        ),
        element_type=ElementType.H8,
        solver_kind=SolverKind.AUTO,
        section_band=band,
        soft_springs=True,
    )
    study = TopOptStudyConfig(
        fem_config=fem_cfg,
        target_volume_fraction=0.5,
        filter_kind=FilterKind.CONE_DENSITY,
        optimizer_kind=OptimizerKind.OC,
        max_iterations=6,
    )
    _, density_payload = SimpTopologyOptimizer().run_optimization(
        job_id="job-wring-topopt",
        mesh_payload=mesh_payload,
        study=study,
        cancellation_token=ThreadingCancellationToken(),
        on_iteration=lambda _ev: None,
    )
    mesh = deserialize_volume_mesh(mesh_payload)
    centers_z = mesh.nodes[mesh.elements, 2].mean(axis=1)
    outside = (centers_z <= 5.0) | (centers_z >= 19.0)
    with np.load(io.BytesIO(density_payload), allow_pickle=False) as zf:
        densities = np.asarray(zf["densities_phys"], dtype=np.float64)
    assert np.all(densities[outside] >= 0.99)
    assert float(np.mean(densities[~outside])) < 0.80


def test_material_with_infill_scales_stiffness_strength_and_density_gibson_ashby() -> None:
    """Partial 3D-print infill scales Young's modulus, yield strength, and density consistently."""
    from topo_logic.domain import MATERIAL_PRESETS_MM, InfillPattern

    pla = MATERIAL_PRESETS_MM["pla_generic"]
    assert pla.with_infill(1.0) is pla

    pla_20 = pla.with_infill(0.20, InfillPattern.GYROID)
    assert pla_20.youngs_modulus == pytest.approx(pla.youngs_modulus * (0.20**2.00))
    assert pla_20.yield_strength == pytest.approx(pla.yield_strength * (0.20**1.50))
    assert pla_20.density == pytest.approx(pla.density * 0.20)
    assert "20% gyroid" in pla_20.name

    petg = MATERIAL_PRESETS_MM["petg_generic"]
    assert petg.with_infill(0.15, InfillPattern.GYROID, shell_fraction=1.0) is petg
    e_core = petg.youngs_modulus * (0.15**2.00)
    petg_walled = petg.with_infill(0.15, InfillPattern.GYROID, shell_fraction=0.455)
    assert e_core < petg_walled.youngs_modulus < 200.0
    assert petg_walled.yield_strength < 8.0
    assert petg_walled.density == pytest.approx(petg.density * (0.455 + 0.545 * 0.15))


def test_fem_pla_20_percent_infill_deforms_much_more_than_solid() -> None:
    """A small PLA cube at 20% infill under 70 kg compression deforms >8x more than 100% solid."""
    from topo_logic.domain import (
        MATERIAL_PRESETS_MM,
        BoundaryRegion,
        FemStudyConfig,
        ForceLoad,
        InfillPattern,
        LoadCase,
        PlaneSelector,
        SolverKind,
        SupportBC,
        SupportType,
    )
    from topo_logic.infrastructure.fem import StaticFemSolver

    cube = trimesh.creation.box(extents=(20.0, 20.0, 20.0))
    cube.apply_translation((10.0, 10.0, 10.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(cube),
        geometry_id="geom-pla-infill",
        element_type=ElementType.H8,
        target_element_size=5.0,
    )
    pla = MATERIAL_PRESETS_MM["pla_generic"]
    regions = (
        BoundaryRegion(
            id="base",
            name="Base",
            selector=PlaneSelector(point=(0.0, 0.0, 0.0), normal=(0.0, 0.0, 1.0), tolerance=0.1),
        ),
        BoundaryRegion(
            id="top",
            name="Top",
            selector=PlaneSelector(
                point=(0.0, 0.0, 20.0), normal=(0.0, 0.0, 1.0), tolerance=0.1
            ),
        ),
    )
    supports = (SupportBC(region_id="base", support_type=SupportType.FIXED),)
    load_cases = (
        LoadCase(
            id="lc-1",
            name="70kg Compression",
            loads=(ForceLoad(region_id="top", force_vector=(0.0, 0.0, -686.4655)),),
        ),
    )

    summary_solid, _ = StaticFemSolver().run_static_analysis(
        job_id="job-pla-100",
        mesh_payload=mesh_payload,
        study=FemStudyConfig(
            geometry_id="geom-pla-infill",
            material=pla,
            regions=regions,
            supports=supports,
            load_cases=load_cases,
            element_type=ElementType.H8,
            solver_kind=SolverKind.AUTO,
        ),
        cancellation_token=ThreadingCancellationToken(),
    )
    summary_infill, _ = StaticFemSolver().run_static_analysis(
        job_id="job-pla-20",
        mesh_payload=mesh_payload,
        study=FemStudyConfig(
            geometry_id="geom-pla-infill",
            material=pla.with_infill(0.20, InfillPattern.GYROID),
            regions=regions,
            supports=supports,
            load_cases=load_cases,
            element_type=ElementType.H8,
            solver_kind=SolverKind.AUTO,
        ),
        cancellation_token=ThreadingCancellationToken(),
    )
    u_solid = summary_solid.load_case_results[0].displacement_stats.max_value
    u_infill = summary_infill.load_case_results[0].displacement_stats.max_value
    assert u_infill > 20.0 * u_solid


def test_surface_patch_selector_fixes_100_percent_of_planar_face_nodes_without_sidewall_leak() -> (
    None
):
    """Coplanar SurfacePatchSelector fixes 100% of nodes on z=0 with zero sidewall leak."""
    from topo_logic.domain import BoundaryRegion, SurfacePatchSelector
    from topo_logic.infrastructure.fem.boundary_conditions import resolve_regions
    from topo_logic.infrastructure.mesh.volume_mesh import deserialize_volume_mesh

    box = trimesh.creation.box(extents=(40.0, 20.0, 10.0))
    box.apply_translation((20.0, 10.0, 5.0))
    _, mesh_payload = VoxelH8Mesher().generate_volume_mesh(
        _export_stl(box),
        geometry_id="geom-planar-100",
        element_type=ElementType.H8,
        target_element_size=2.5,
    )
    mesh = deserialize_volume_mesh(mesh_payload)

    xs = np.linspace(0.0, 40.0, 17)
    ys = np.linspace(0.0, 20.0, 9)
    sample_pts = tuple((float(x), float(y), 0.0) for x in xs for y in ys)
    sample_nrms = tuple((0.0, 0.0, -1.0) for _ in sample_pts)

    reg = BoundaryRegion(
        id="bottom",
        name="Bottom",
        selector=SurfacePatchSelector(
            sample_points=sample_pts,
            sample_normals=sample_nrms,
            search_radius=3.5,
        ),
    )
    resolved = resolve_regions(mesh, (reg,))["bottom"]
    selected_nodes = set(resolved.node_indices.tolist())

    expected_z0_nodes = set(np.flatnonzero(mesh.nodes[:, 2] < 1e-6).tolist())
    assert len(expected_z0_nodes) > 0
    assert expected_z0_nodes.issubset(selected_nodes)
    assert np.all(mesh.nodes[resolved.node_indices, 2] < 1e-6)


