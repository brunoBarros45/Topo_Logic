"""Project CRUD endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Response, UploadFile, status

from topo_logic.application.use_cases import (
    GenerateMeshUseCase,
    IngestGeometryUseCase,
    JobService,
    ProjectService,
)
from topo_logic.domain.units import AxisConvention, UnitSystem
from topo_logic.infrastructure.exporters import (
    build_project_zip_bundle,
    parse_project_zip_bundle,
)
from topo_logic.interfaces.api.dependencies import (
    AppContainer,
    get_container,
    get_generate_mesh_use_case,
    get_ingest_geometry_use_case,
    get_job_service,
    get_project_service,
)
from topo_logic.interfaces.api.schemas import ProjectCreateRequest, ProjectResponse

router = APIRouter(prefix="/api/v1/projects", tags=["projects"])


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    body: ProjectCreateRequest,
    project_service: ProjectService = Depends(get_project_service),  # noqa: B008
) -> ProjectResponse:
    """Create a new Topo_Logic project workspace."""
    record = project_service.create_project(name=body.name, description=body.description)
    return ProjectResponse.from_domain(record)


@router.get("", response_model=list[ProjectResponse])
def list_projects(
    project_service: ProjectService = Depends(get_project_service),  # noqa: B008
) -> list[ProjectResponse]:
    """List all projects."""
    return [ProjectResponse.from_domain(item) for item in project_service.list_projects()]


@router.post("/import-bundle", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def import_project_bundle(
    file: UploadFile = File(...),  # noqa: B008
    project_service: ProjectService = Depends(get_project_service),  # noqa: B008
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
) -> ProjectResponse:
    """Restore a project workspace and geometries from a .topologic.zip archive."""
    raw_bytes = await file.read()
    manifest, geometries = parse_project_zip_bundle(raw_bytes)
    proj_meta = manifest.get("project", {})
    record = project_service.create_project(
        name=str(proj_meta.get("name") or "Imported Project"),
        description=str(proj_meta.get("description") or ""),
    )
    for g_meta, g_bytes in geometries:
        try:
            unit_sys = UnitSystem(str(g_meta.get("unit_system", "mm_N_MPa")))
        except ValueError:
            unit_sys = UnitSystem.MM_N_MPA
        try:
            axis_conv = AxisConvention(str(g_meta.get("axis_convention", "Z_up")))
        except ValueError:
            axis_conv = AxisConvention.Z_UP
        ingest_uc.execute(
            project_id=record.id,
            filename=str(g_meta.get("filename") or "geometry.stl"),
            raw_bytes=g_bytes,
            unit_system=unit_sys,
            axis_convention=axis_conv,
            auto_repair=True,
        )
    return ProjectResponse.from_domain(record)


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    project_id: str,
    project_service: ProjectService = Depends(get_project_service),  # noqa: B008
) -> ProjectResponse:
    """Fetch a single project by ID."""
    return ProjectResponse.from_domain(project_service.get_project(project_id))


@router.get("/{project_id}/export.topologic.zip")
def export_project_bundle(
    project_id: str,
    project_service: ProjectService = Depends(get_project_service),  # noqa: B008
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
    mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
    job_service: JobService = Depends(get_job_service),  # noqa: B008
    container: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    """Export a portable .topologic.zip bundle containing metadata and raw geometries."""
    project = project_service.get_project(project_id)
    geometries = ingest_uc.list_project_geometries(project_id)
    meshes = mesh_uc.list_project_meshes(project_id)
    jobs = job_service.list_project_jobs(project_id)
    zip_bytes = build_project_zip_bundle(
        project=project,
        geometries=geometries,
        meshes=meshes,
        jobs=jobs,
        storage=container.storage,
    )
    safe_name = (
        "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in project.name) or "project"
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}.topologic.zip"'
        },
    )
