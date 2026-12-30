"""Volumetric meshing and indexed exterior surface endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status

from topo_logic.application.use_cases import GenerateMeshUseCase, IngestGeometryUseCase
from topo_logic.domain.geometry import ElementType, MeshQuality
from topo_logic.infrastructure.exporters import (
    export_mesh_quality_vtp,
    export_mesh_surface_vtp,
    export_volume_surface_to_glb,
)
from topo_logic.infrastructure.fem.diagnostics import (
    compute_element_quality_arrays,
    compute_mesh_quality_report,
    project_element_quality_to_nodes,
)
from topo_logic.infrastructure.mesh import deserialize_volume_mesh, extract_surface_arrays
from topo_logic.interfaces.api.dependencies import (
    get_generate_mesh_use_case,
    get_ingest_geometry_use_case,
)
from topo_logic.interfaces.api.schemas import (
    MeshEstimateResponse,
    MeshGenerateRequest,
    MeshQualityReportResponse,
    MeshSurfaceResponse,
    VolumeMeshResponse,
)

router = APIRouter(prefix="/api/v1", tags=["meshes"])


def _compute_volume_fidelity(mesh_volume: float, geometry_volume: float) -> float | None:
    if geometry_volume <= 0.0:
        return None
    fidelity = 100.0 * (1.0 - abs(mesh_volume - geometry_volume) / geometry_volume)
    return round(max(0.0, min(100.0, fidelity)), 1)


@router.post(
    "/projects/{project_id}/meshes",
    response_model=VolumeMeshResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_mesh(
    project_id: str,
    body: MeshGenerateRequest,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
) -> VolumeMeshResponse:
    """Generate a volumetric H8 (or Gmsh C3D4/C3D10) mesh from a watertight STL."""
    summary = generate_mesh_uc.execute(
        project_id=project_id,
        geometry_id=body.geometry_id,
        element_type=body.element_type,
        target_element_size=body.target_element_size,
        quality=body.quality,
        refinement_zones=tuple(z.to_domain() for z in body.refinement_zones),
    )
    geom = ingest_uc.get_geometry(body.geometry_id)
    fidelity = _compute_volume_fidelity(summary.total_volume, geom.diagnostics.volume)
    return VolumeMeshResponse.from_domain(summary, volume_fidelity_percent=fidelity)


@router.get("/projects/{project_id}/meshes", response_model=list[VolumeMeshResponse])
def list_project_meshes(
    project_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
) -> list[VolumeMeshResponse]:
    """List all volumetric meshes belonging to a project."""
    geom_volumes = {
        g.id: g.diagnostics.volume for g in ingest_uc.list_project_geometries(project_id)
    }
    return [
        VolumeMeshResponse.from_domain(
            item,
            volume_fidelity_percent=_compute_volume_fidelity(
                item.total_volume, geom_volumes.get(item.geometry_id, 0.0)
            ),
        )
        for item in generate_mesh_uc.list_project_meshes(project_id)
    ]


@router.get("/meshes/{mesh_id}", response_model=VolumeMeshResponse)
def get_mesh(
    mesh_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
) -> VolumeMeshResponse:
    """Retrieve metadata for a volumetric mesh."""
    summary = generate_mesh_uc.get_mesh(mesh_id)
    geom = ingest_uc.get_geometry(summary.geometry_id)
    fidelity = _compute_volume_fidelity(summary.total_volume, geom.diagnostics.volume)
    return VolumeMeshResponse.from_domain(summary, volume_fidelity_percent=fidelity)


@router.get("/meshes/{mesh_id}/surface", response_model=MeshSurfaceResponse)
def get_mesh_surface(
    mesh_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> MeshSurfaceResponse:
    """Serve exterior boundary triangles indexed to volume mesh nodes for viewport picking."""
    summary, raw_bytes = generate_mesh_uc.read_mesh_bytes(mesh_id)
    mesh_data = deserialize_volume_mesh(raw_bytes)
    nodes_f32, tris_i32 = extract_surface_arrays(mesh_data)
    return MeshSurfaceResponse(
        mesh_id=summary.id,
        element_type=summary.element_type,
        node_count=len(nodes_f32),
        surface_triangle_count=len(tris_i32),
        nodes=nodes_f32.tolist(),
        surface_triangles=tris_i32.tolist(),
    )


@router.get("/meshes/{mesh_id}/surface.glb")
def get_mesh_surface_glb(
    mesh_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> Response:
    """Download exterior boundary surface as binary .glb preserving exact vertex indices."""
    summary, raw_bytes = generate_mesh_uc.read_mesh_bytes(mesh_id)
    mesh_data = deserialize_volume_mesh(raw_bytes)
    glb_bytes = export_volume_surface_to_glb(mesh_data)
    return Response(
        content=glb_bytes,
        media_type="model/gltf-binary",
        headers={"Content-Disposition": f'inline; filename="mesh_{summary.id}_surface.glb"'},
    )


@router.get(
    "/projects/{project_id}/geometries/{geometry_id}/mesh-estimate",
    response_model=MeshEstimateResponse,
)
def get_mesh_estimate(
    project_id: str,
    geometry_id: str,
    element_type: ElementType = ElementType.H8,
    quality: MeshQuality = MeshQuality.MEDIUM,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> MeshEstimateResponse:
    """Estimate target element size and element count before generating a mesh."""
    est_size, est_count, length_unit = generate_mesh_uc.estimate_mesh(
        project_id=project_id,
        geometry_id=geometry_id,
        element_type=element_type,
        quality=quality,
    )
    return MeshEstimateResponse(
        geometry_id=geometry_id,
        element_type=element_type,
        quality=quality,
        estimated_element_size=est_size,
        estimated_element_count=est_count,
        length_unit=length_unit,
    )


@router.get("/meshes/{mesh_id}/quality", response_model=MeshQualityReportResponse)
def get_mesh_quality(
    mesh_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> MeshQualityReportResponse:
    """Compute element quality metrics and histograms for a generated mesh."""
    summary, raw_bytes = generate_mesh_uc.read_mesh_bytes(mesh_id)
    mesh_data = deserialize_volume_mesh(raw_bytes)
    report = compute_mesh_quality_report(summary.id, mesh_data)
    return MeshQualityReportResponse.from_domain(report)


@router.get("/meshes/{mesh_id}/quality.vtp")
def get_mesh_quality_vtp(
    mesh_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> Response:
    """Export exterior boundary surface with projected mesh quality metrics as .vtp."""
    summary, raw_bytes = generate_mesh_uc.read_mesh_bytes(mesh_id)
    mesh_data = deserialize_volume_mesh(raw_bytes)
    elem_arrays = compute_element_quality_arrays(mesh_data)
    nodal_quality = project_element_quality_to_nodes(mesh_data, elem_arrays)
    vtp_bytes = export_mesh_quality_vtp(mesh_data, nodal_quality)
    return Response(
        content=vtp_bytes,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="mesh_{summary.id}_quality.vtp"'
        },
    )


@router.get("/meshes/{mesh_id}/surface.vtp")
def get_mesh_surface_vtp(
    mesh_id: str,
    generate_mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> Response:
    """Download exterior boundary surface as compressed VTK PolyData (.vtp) for VTK.js."""
    summary, raw_bytes = generate_mesh_uc.read_mesh_bytes(mesh_id)
    mesh_data = deserialize_volume_mesh(raw_bytes)
    vtp_bytes = export_mesh_surface_vtp(mesh_data)
    return Response(
        content=vtp_bytes,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="mesh_{summary.id}_surface.vtp"'},
    )
