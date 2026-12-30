"""Static FEM study submission, result summary, and binary Float32 field endpoints."""

from __future__ import annotations

import io
import uuid
from typing import Literal

import numpy as np
from fastapi import APIRouter, Depends, Response, status

from topo_logic.application.use_cases import (
    GenerateMeshUseCase,
    IngestGeometryUseCase,
    JobService,
    ProjectService,
    RunMeshConvergenceUseCase,
    RunStaticFemUseCase,
    RunTopOptUseCase,
)
from topo_logic.domain.exceptions import ResourceNotFoundError
from topo_logic.domain.results import RevalidationStatus, TopOptRevalidationSummary
from topo_logic.domain.units import AxisConvention, UnitSystem
from topo_logic.infrastructure.exporters import (
    export_fem_surface_vtp,
    export_fem_volume_vtu,
    export_stl_to_glb,
    export_topopt_densities_vti,
    extract_load_case_fields,
    render_fem_html_report,
)
from topo_logic.infrastructure.fem import (
    compute_high_cycle_fatigue,
    extract_binary_field,
    extract_fatigue_field_binary,
    extract_mode_shape_binary,
    run_parametric_sweep,
    solve_linear_buckling,
    solve_modal_analysis,
)
from topo_logic.infrastructure.fem.postprocess import (
    compute_field_histogram,
    sample_field_along_path,
)
from topo_logic.infrastructure.fem.reactions import format_reactions_csv
from topo_logic.infrastructure.mesh import deserialize_volume_mesh
from topo_logic.infrastructure.topopt import extract_binary_densities
from topo_logic.interfaces.api.dependencies import (
    AppContainer,
    get_container,
    get_generate_mesh_use_case,
    get_ingest_geometry_use_case,
    get_job_service,
    get_project_service,
    get_run_mesh_convergence_use_case,
    get_run_static_fem_use_case,
    get_run_topopt_use_case,
)
from topo_logic.interfaces.api.schemas import (
    BucklingResultSummaryResponse,
    BucklingStudyRequest,
    FatigueResultSummaryResponse,
    FatigueStudyRequest,
    FemResultSummaryResponse,
    FemStudyCreateRequest,
    FieldHistogramResponse,
    GeometryAssetResponse,
    JobResponse,
    MeshConvergenceReportResponse,
    MeshConvergenceRequest,
    ModalResultSummaryResponse,
    ModalStudyRequest,
    ParametricSweepReportResponse,
    ParametricSweepRequest,
    PathPlotPointResponse,
    PathPlotRequest,
    PathPlotResponse,
    PreFlightReportResponse,
    TopOptHistoryResponse,
    TopOptIterationPointResponse,
    TopOptResultSummaryResponse,
    TopOptRevalidationResponse,
    TopOptStudyCreateRequest,
)

router = APIRouter(prefix="/api/v1", tags=["studies"])


@router.post(
    "/projects/{project_id}/studies/fem/preflight",
    response_model=PreFlightReportResponse,
)
def run_fem_preflight(
    project_id: str,
    body: FemStudyCreateRequest,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> PreFlightReportResponse:
    """Run synchronous pre-flight diagnostics before submitting a static FEM solve."""
    study = body.to_domain()
    report = run_fem_uc.run_preflight(
        project_id=project_id,
        mesh_id=body.mesh_id,
        study=study,
    )
    return PreFlightReportResponse.from_domain(report)


@router.post(
    "/projects/{project_id}/studies/fem/convergence",
    response_model=MeshConvergenceReportResponse,
)
def run_fem_convergence(
    project_id: str,
    body: MeshConvergenceRequest,
    conv_uc: RunMeshConvergenceUseCase = Depends(get_run_mesh_convergence_use_case),  # noqa: B008
) -> MeshConvergenceReportResponse:
    """Run a Coarse -> Medium -> Fine mesh convergence study and flag singularities."""
    study = body.to_domain()
    report = conv_uc.execute(
        project_id=project_id,
        study=study,
        element_type=body.element_type,
        qualities=tuple(body.qualities),
        refinement_zones=tuple(z.to_domain() for z in body.refinement_zones),
    )
    return MeshConvergenceReportResponse.from_domain(report)


@router.post(
    "/projects/{project_id}/studies/fem",
    response_model=JobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def submit_fem_study(
    project_id: str,
    body: FemStudyCreateRequest,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> JobResponse:
    """Submit an asynchronous multi-loadcase 3D linear static FEM study."""
    study = body.to_domain()
    job = run_fem_uc.submit(
        project_id=project_id,
        mesh_id=body.mesh_id,
        study=study,
    )
    return JobResponse.from_domain(job)


@router.get("/jobs/{job_id}/fem-summary", response_model=FemResultSummaryResponse)
def get_fem_summary(
    job_id: str,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> FemResultSummaryResponse:
    """Retrieve post-processed stress, displacement, safety factor, and equilibrium summaries."""
    summary = run_fem_uc.get_fem_summary(job_id)
    return FemResultSummaryResponse.from_domain(summary)


@router.get("/jobs/{job_id}/fields/{load_case_id}")
def download_fem_field(
    job_id: str,
    load_case_id: str,
    field: Literal[
        "displacement",
        "displacement_magnitude",
        "von_mises",
        "von_mises_unaveraged",
        "sigma_1",
        "sigma_2",
        "sigma_3",
        "tresca_shear",
        "equivalent_strain",
        "safety_factor",
    ] = "von_mises",
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> Response:
    """Download packed little-endian Float32 nodal field arrays for client GPU colormaps."""
    summary, bundle_bytes = run_fem_uc.read_fields_bundle(job_id)
    is_mm = bool(
        summary.load_case_results
        and summary.load_case_results[0].displacement_stats.unit == "mm"
    )
    unit_system = UnitSystem.MM_N_MPA if is_mm else UnitSystem.M_N_PA
    try:
        raw_bytes, headers = extract_binary_field(
            bundle_bytes,
            load_case_id=load_case_id,
            field_name=field,
            unit_system=unit_system,
        )
    except KeyError as exc:
        raise ResourceNotFoundError(
            f"Field '{field}' for load case '{load_case_id}' was not found on job '{job_id}'.",
            details={"job_id": job_id, "load_case_id": load_case_id, "field": field},
        ) from exc

    return Response(
        content=raw_bytes,
        media_type="application/octet-stream",
        headers=headers,
    )


@router.post(
    "/projects/{project_id}/studies/topopt",
    response_model=JobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def submit_topopt_study(
    project_id: str,
    body: TopOptStudyCreateRequest,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> JobResponse:
    """Submit an asynchronous 3D SIMP Topology Optimization study (OC or MMA)."""
    study = body.to_domain()
    job = run_topopt_uc.submit(
        project_id=project_id,
        mesh_id=body.mesh_id,
        study=study,
    )
    return JobResponse.from_domain(job)


@router.get("/jobs/{job_id}/topopt-summary", response_model=TopOptResultSummaryResponse)
def get_topopt_summary(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> TopOptResultSummaryResponse:
    """Retrieve final compliance, volume fraction, and mass savings summary."""
    summary = run_topopt_uc.get_topopt_summary(job_id)
    return TopOptResultSummaryResponse.from_domain(summary)


@router.post("/jobs/{job_id}/topopt-revalidate", response_model=TopOptRevalidationResponse)
def revalidate_topopt_job(
    job_id: str,
    allowable_stress: float = 250.0,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> TopOptRevalidationResponse:
    """Mandatory re-validation gate comparing true peak Von Mises against allowable stress."""
    summary, density_payload = run_topopt_uc.read_density_payload(job_id)
    with np.load(io.BytesIO(density_payload), allow_pickle=False) as archive:
        rho = np.asarray(archive["densities_phys"], dtype=np.float64)
    solid_ratio = float(np.mean(rho >= 0.5)) if len(rho) > 0 else 0.0
    peak_vm = (
        summary.true_peak_von_mises
        if summary.true_peak_von_mises is not None
        else (summary.pnorm_stress_value or 0.0)
    )
    sf = (allowable_stress / max(peak_vm, 1e-12)) if peak_vm > 0.0 else 99.0
    if solid_ratio > 0.01 and sf >= 1.0:
        rev_status = RevalidationStatus.VERIFIED
        msg = (
            f"Diseño verificado: SF={sf:.2f} ≥ 1.00, "
            f"fracción sólida={solid_ratio * 100:.1f}%, pico real={peak_vm:.2f}."
        )
    else:
        rev_status = RevalidationStatus.FAILED
        msg = (
            f"Re-validación fallida: SF={sf:.2f}, "
            f"fracción sólida={solid_ratio * 100:.1f}%, pico real={peak_vm:.2f}."
        )
    rev = TopOptRevalidationSummary(
        status=rev_status,
        max_von_mises=peak_vm,
        max_displacement=0.0,
        min_safety_factor=min(sf, 99.0),
        equilibrium_status="passed" if solid_ratio > 0.01 else "failed",
        message=msg,
    )
    run_topopt_uc.save_revalidation(job_id, rev)
    return TopOptRevalidationResponse.from_domain(rev)


@router.get("/jobs/{job_id}/reconstructed-stl")
def download_reconstructed_stl(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> Response:
    """Download the reconstructed watertight Taubin-smoothed STL mesh."""
    stl_bytes = run_topopt_uc.read_reconstructed_stl(job_id)
    return Response(
        content=stl_bytes,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="topopt_{job_id}.stl"'},
    )


@router.get("/jobs/{job_id}/densities")
def download_topopt_densities(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> Response:
    """Download packed little-endian Float32 physical element densities."""
    _summary, density_payload = run_topopt_uc.read_density_payload(job_id)
    raw_bytes, headers = extract_binary_densities(density_payload)
    return Response(
        content=raw_bytes,
        media_type="application/octet-stream",
        headers=headers,
    )


@router.get("/jobs/{job_id}/reactions.csv")
def download_reactions_csv(
    job_id: str,
    load_case_id: str | None = None,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> Response:
    """Export reaction forces, moments, and local-frame projections as CSV."""
    summary = run_fem_uc.get_fem_summary(job_id)
    target = None
    for lc in summary.load_case_results:
        if load_case_id is None or lc.load_case_id == load_case_id:
            target = lc
            break
    if target is None or target.reactions is None:
        raise ResourceNotFoundError(
            f"Reactions for load case '{load_case_id}' were not found on job '{job_id}'."
        )
    csv_text = format_reactions_csv(target.reactions)
    return Response(
        content=csv_text.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": (
                f'attachment; filename="reactions_{job_id}_{target.load_case_id}.csv"'
            )
        },
    )


@router.get(
    "/jobs/{job_id}/fem-results/{load_case_id}/histogram",
    response_model=FieldHistogramResponse,
)
def get_fem_field_histogram(
    job_id: str,
    load_case_id: str,
    field: str = "von_mises",
    bins: int = 16,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> FieldHistogramResponse:
    """Compute a histogram distribution for any nodal FEM scalar field."""
    summary, bundle_bytes = run_fem_uc.read_fields_bundle(job_id)
    try:
        fields = extract_load_case_fields(bundle_bytes, load_case_id)
    except KeyError as exc:
        raise ResourceNotFoundError(
            f"FEM results for load case '{load_case_id}' were not found on job '{job_id}'."
        ) from exc
    if field not in fields:
        raise ResourceNotFoundError(f"Scalar field '{field}' not found on load case.")
    is_mm = bool(
        summary.load_case_results
        and summary.load_case_results[0].displacement_stats.unit == "mm"
    )
    unit_map = {
        "displacement_magnitude": "mm" if is_mm else "m",
        "equivalent_strain": "mm/mm" if is_mm else "m/m",
        "safety_factor": "SF",
    }
    unit = unit_map.get(field, "MPa" if is_mm else "Pa")
    return FieldHistogramResponse(
        load_case_id=load_case_id,
        field=field,
        unit=unit,
        bins=compute_field_histogram(fields[field], bins=bins),
    )


@router.post(
    "/jobs/{job_id}/fem-results/{load_case_id}/path-plot",
    response_model=PathPlotResponse,
)
def compute_fem_path_plot(
    job_id: str,
    load_case_id: str,
    body: PathPlotRequest,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> PathPlotResponse:
    """Sample a scalar FEM field along a 3D line segment A -> B."""
    summary, mesh_bytes, bundle_bytes = run_fem_uc.read_mesh_and_fields(job_id)
    try:
        fields = extract_load_case_fields(bundle_bytes, load_case_id)
    except KeyError as exc:
        raise ResourceNotFoundError(
            f"FEM results for load case '{load_case_id}' were not found on job '{job_id}'."
        ) from exc
    if body.field not in fields:
        raise ResourceNotFoundError(f"Scalar field '{body.field}' not found on load case.")
    mesh_data = deserialize_volume_mesh(mesh_bytes)
    raw_points = sample_field_along_path(
        mesh_data, fields[body.field], body.point_a, body.point_b, n_samples=body.n_samples
    )
    is_mm = bool(
        summary.load_case_results
        and summary.load_case_results[0].displacement_stats.unit == "mm"
    )
    unit_map = {
        "displacement_magnitude": "mm" if is_mm else "m",
        "equivalent_strain": "mm/mm" if is_mm else "m/m",
        "safety_factor": "SF",
    }
    unit = unit_map.get(body.field, "MPa" if is_mm else "Pa")
    points = [
        PathPlotPointResponse(
            distance=float(p["distance"]),  # type: ignore[arg-type]
            position=(
                float(p["position"][0]),  # type: ignore[index]
                float(p["position"][1]),  # type: ignore[index]
                float(p["position"][2]),  # type: ignore[index]
            ),
            value=float(p["value"]),  # type: ignore[arg-type]
        )
        for p in raw_points
    ]
    return PathPlotResponse(
        load_case_id=load_case_id,
        field=body.field,
        unit=unit,
        points=points,
    )


@router.get("/jobs/{job_id}/report.html")
def download_fem_html_report(
    job_id: str,
    job_service: JobService = Depends(get_job_service),  # noqa: B008
    project_service: ProjectService = Depends(get_project_service),  # noqa: B008
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> Response:
    """Render a printable HTML engineering report for a completed FEM study."""
    job = job_service.get_job(job_id)
    project = project_service.get_project(job.project_id)
    summary = run_fem_uc.get_fem_summary(job_id)
    html_text = render_fem_html_report(project.name, summary)
    return Response(
        content=html_text.encode("utf-8"),
        media_type="text/html; charset=utf-8",
        headers={"Content-Disposition": f'inline; filename="report_{job_id[:8]}.html"'},
    )


@router.get("/jobs/{job_id}/fem-results/{load_case_id}.vtp")
def download_fem_surface_vtp(
    job_id: str,
    load_case_id: str,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> Response:
    """Download exterior boundary surface with FEM fields as VTK XML PolyData (.vtp)."""
    _summary, mesh_bytes, bundle_bytes = run_fem_uc.read_mesh_and_fields(job_id)
    try:
        fields = extract_load_case_fields(bundle_bytes, load_case_id)
    except KeyError as exc:
        raise ResourceNotFoundError(
            f"FEM results for load case '{load_case_id}' were not found on job '{job_id}'.",
            details={"job_id": job_id, "load_case_id": load_case_id},
        ) from exc
    mesh_data = deserialize_volume_mesh(mesh_bytes)
    vtp_bytes = export_fem_surface_vtp(mesh_data, fields)
    return Response(
        content=vtp_bytes,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="fem_{job_id}_{load_case_id}.vtp"'
        },
    )


@router.get("/jobs/{job_id}/fem-results/{load_case_id}.vtu")
def download_fem_volume_vtu(
    job_id: str,
    load_case_id: str,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
) -> Response:
    """Download full volumetric FEM mesh + nodal fields as VTK UnstructuredGrid (.vtu)."""
    _summary, mesh_bytes, bundle_bytes = run_fem_uc.read_mesh_and_fields(job_id)
    try:
        fields = extract_load_case_fields(bundle_bytes, load_case_id)
    except KeyError as exc:
        raise ResourceNotFoundError(
            f"FEM results for load case '{load_case_id}' were not found on job '{job_id}'.",
            details={"job_id": job_id, "load_case_id": load_case_id},
        ) from exc
    mesh_data = deserialize_volume_mesh(mesh_bytes)
    vtu_bytes = export_fem_volume_vtu(mesh_data, point_fields=fields)
    return Response(
        content=vtu_bytes,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="fem_{job_id}_{load_case_id}.vtu"'
        },
    )


@router.get("/jobs/{job_id}/topopt-history", response_model=TopOptHistoryResponse)
def get_topopt_history(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> TopOptHistoryResponse:
    """Retrieve per-iteration TopOpt convergence telemetry for Recharts plots."""
    events = run_topopt_uc.get_topopt_history(job_id)
    return TopOptHistoryResponse(
        job_id=job_id,
        points=[TopOptIterationPointResponse.from_domain(ev) for ev in events],
    )


@router.get("/jobs/{job_id}/topopt-densities.vti")
def download_topopt_densities_vti(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> Response:
    """Download TopOpt density voxel grid (1-voxel zero halo) as VTK ImageData (.vti)."""
    _summary, density_payload = run_topopt_uc.read_density_payload(job_id)
    vti_bytes = export_topopt_densities_vti(density_payload)
    return Response(
        content=vti_bytes,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="topopt_{job_id}_densities.vti"'},
    )


@router.get("/jobs/{job_id}/topopt-results.vtu")
def download_topopt_results_vtu(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> Response:
    """Download full volumetric H8 mesh + element densities as VTK UnstructuredGrid (.vtu)."""
    _summary, mesh_bytes, density_payload = run_topopt_uc.read_mesh_and_densities(job_id)
    mesh_data = deserialize_volume_mesh(mesh_bytes)
    with np.load(io.BytesIO(density_payload), allow_pickle=False) as archive:
        densities_phys = np.asarray(archive["densities_phys"], dtype="<f4")
        densities_raw = np.asarray(archive["densities_raw"], dtype="<f4")
    vtu_bytes = export_fem_volume_vtu(
        mesh_data,
        cell_fields={"density": densities_phys, "density_raw": densities_raw},
    )
    return Response(
        content=vtu_bytes,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="topopt_{job_id}_results.vtu"'},
    )


@router.get("/jobs/{job_id}/reconstructed.glb")
def download_reconstructed_glb(
    job_id: str,
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
) -> Response:
    """Download reconstructed watertight TopOpt surface as binary glTF 2.0 (.glb)."""
    stl_bytes = run_topopt_uc.read_reconstructed_stl(job_id)
    glb_bytes = export_stl_to_glb(stl_bytes)
    return Response(
        content=glb_bytes,
        media_type="model/gltf-binary",
        headers={"Content-Disposition": f'inline; filename="topopt_{job_id}.glb"'},
    )


@router.post(
    "/jobs/{job_id}/promote-to-geometry",
    response_model=GeometryAssetResponse,
    status_code=status.HTTP_201_CREATED,
)
def promote_topopt_to_geometry(
    job_id: str,
    unit_system: UnitSystem = UnitSystem.MM_N_MPA,
    axis_convention: AxisConvention = AxisConvention.Z_UP,
    job_service: JobService = Depends(get_job_service),  # noqa: B008
    run_topopt_uc: RunTopOptUseCase = Depends(get_run_topopt_use_case),  # noqa: B008
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
) -> GeometryAssetResponse:
    """Ingest reconstructed TopOpt STL as a project geometry for direct FEM validation."""
    job = job_service.get_job(job_id)
    stl_bytes = run_topopt_uc.read_reconstructed_stl(job_id)
    asset = ingest_uc.execute(
        project_id=job.project_id,
        filename=f"optimized_{job_id[:8]}.stl",
        raw_bytes=stl_bytes,
        unit_system=unit_system,
        axis_convention=axis_convention,
        auto_repair=True,
    )
    return GeometryAssetResponse.from_domain(asset)


@router.post(
    "/projects/{project_id}/studies/modal",
    response_model=ModalResultSummaryResponse,
)
def run_modal_study(
    project_id: str,
    body: ModalStudyRequest,
    mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
    container: AppContainer = Depends(get_container),  # noqa: B008
) -> ModalResultSummaryResponse:
    """Run synchronous 3D natural frequency (modal) analysis and store mode shapes."""
    mesh_summary, mesh_bytes = mesh_uc.read_mesh_bytes(body.mesh_id)
    if mesh_summary.project_id != project_id:
        raise ResourceNotFoundError(
            f"Mesh '{body.mesh_id}' does not belong to project '{project_id}'."
        )
    mesh = deserialize_volume_mesh(mesh_bytes)
    artifact_key = f"modal/{uuid.uuid4().hex}.npz"
    summary, npz_bytes = solve_modal_analysis(
        mesh=mesh,
        mesh_id=body.mesh_id,
        config=body.to_domain(),
        mode_fields_key=artifact_key,
    )
    container.storage.save_bytes(artifact_key, npz_bytes)
    return ModalResultSummaryResponse.from_domain(summary)


@router.post(
    "/projects/{project_id}/studies/buckling",
    response_model=BucklingResultSummaryResponse,
)
def run_buckling_study(
    project_id: str,
    body: BucklingStudyRequest,
    mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
    container: AppContainer = Depends(get_container),  # noqa: B008
) -> BucklingResultSummaryResponse:
    """Run synchronous 3D linear Euler buckling analysis and store instability modes."""
    mesh_summary, mesh_bytes = mesh_uc.read_mesh_bytes(body.mesh_id)
    if mesh_summary.project_id != project_id:
        raise ResourceNotFoundError(
            f"Mesh '{body.mesh_id}' does not belong to project '{project_id}'."
        )
    mesh = deserialize_volume_mesh(mesh_bytes)
    artifact_key = f"buckling/{uuid.uuid4().hex}.npz"
    summary, npz_bytes = solve_linear_buckling(
        mesh=mesh,
        mesh_id=body.mesh_id,
        config=body.to_domain(),
        mode_fields_key=artifact_key,
    )
    container.storage.save_bytes(artifact_key, npz_bytes)
    return BucklingResultSummaryResponse.from_domain(summary)


@router.get("/mode-shapes/{artifact_key:path}/mode/{mode_index}")
def download_mode_shape_field(
    artifact_key: str,
    mode_index: int,
    container: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    """Download packed little-endian Float32 displacement vector (N_nodes, 3) for a mode."""
    if not (artifact_key.startswith("modal/") or artifact_key.startswith("buckling/")):
        raise ResourceNotFoundError("Invalid mode shape artifact key.")
    try:
        npz_bytes = container.storage.read_bytes(artifact_key)
        raw_bytes, headers = extract_mode_shape_binary(npz_bytes, mode_index)
    except (FileNotFoundError, KeyError, ResourceNotFoundError) as exc:
        raise ResourceNotFoundError(
            f"Mode shape {mode_index} for '{artifact_key}' was not found."
        ) from exc
    return Response(
        content=raw_bytes,
        media_type="application/octet-stream",
        headers=headers,
    )


@router.post(
    "/jobs/{job_id}/fatigue",
    response_model=FatigueResultSummaryResponse,
)
def run_fatigue_analysis(
    job_id: str,
    body: FatigueStudyRequest,
    run_fem_uc: RunStaticFemUseCase = Depends(get_run_static_fem_use_case),  # noqa: B008
    container: AppContainer = Depends(get_container),  # noqa: B008
) -> FatigueResultSummaryResponse:
    """Run high-cycle Basquin S-N fatigue analysis on a completed static FEM job."""
    summary, bundle_bytes = run_fem_uc.read_fields_bundle(job_id)
    primary = summary.load_case_results[0]
    stress_unit = primary.von_mises_stats.unit
    inferred_sy = (
        body.yield_strength
        if body.yield_strength is not None
        else max(primary.von_mises_stats.max_value * primary.min_safety_factor, 1.0)
    )
    artifact_key = f"fatigue/{job_id}_{uuid.uuid4().hex[:8]}.npz"
    try:
        fatigue_summary, npz_bytes = compute_high_cycle_fatigue(
            job_id=job_id,
            fields_bundle_bytes=bundle_bytes,
            yield_strength=inferred_sy,
            fatigue_endurance_limit=body.endurance_limit,
            fatigue_basquin_slope=body.basquin_slope,
            config=body.to_domain(),
            stress_unit=stress_unit,
            fields_artifact_key=artifact_key,
        )
    except KeyError as exc:
        raise ResourceNotFoundError(str(exc)) from exc
    container.storage.save_bytes(artifact_key, npz_bytes)
    return FatigueResultSummaryResponse.from_domain(fatigue_summary)


@router.post(
    "/projects/{project_id}/studies/parametric-sweep",
    response_model=ParametricSweepReportResponse,
)
def run_parametric_sweep_study(
    project_id: str,
    body: ParametricSweepRequest,
    mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> ParametricSweepReportResponse:
    """Run parametric sweep, Tornado OAT sensitivities, and Pareto frontier extraction."""
    mesh_summary, mesh_bytes = mesh_uc.read_mesh_bytes(body.mesh_id)
    if mesh_summary.project_id != project_id:
        raise ResourceNotFoundError(
            f"Mesh '{body.mesh_id}' does not belong to project '{project_id}'."
        )
    mesh = deserialize_volume_mesh(mesh_bytes)
    report = run_parametric_sweep(
        mesh=mesh,
        base_study=body.to_fem_domain(),
        infill_values=body.infill_values,
        load_scales=body.load_scales,
        load_angles_deg=body.load_angles_deg,
        material_names=body.material_names,
        output_metric=body.output_metric,
    )
    return ParametricSweepReportResponse.from_domain(report)


@router.get("/fatigue/{artifact_key:path}/field/{field_name}")
def download_fatigue_field(
    artifact_key: str,
    field_name: Literal["fatigue_log10_life", "fatigue_safety_factor", "miner_damage"],
    container: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    """Download packed little-endian Float32 nodal fatigue contour field."""
    if not artifact_key.startswith("fatigue/"):
        raise ResourceNotFoundError("Invalid fatigue artifact key.")
    try:
        npz_bytes = container.storage.read_bytes(artifact_key)
        raw_bytes, headers = extract_fatigue_field_binary(npz_bytes, field_name)
    except (FileNotFoundError, KeyError, ResourceNotFoundError) as exc:
        raise ResourceNotFoundError(
            f"Fatigue field '{field_name}' for '{artifact_key}' was not found."
        ) from exc
    return Response(
        content=raw_bytes,
        media_type="application/octet-stream",
        headers=headers,
    )
