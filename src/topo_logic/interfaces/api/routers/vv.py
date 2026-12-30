"""REST endpoints for formal V&V benchmarks, Guided Templates, and Batch execution."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status

from topo_logic.application.use_cases import GenerateMeshUseCase, IngestGeometryUseCase
from topo_logic.domain.exceptions import ResourceNotFoundError
from topo_logic.domain.geometry import ElementType
from topo_logic.domain.units import AxisConvention, UnitSystem
from topo_logic.infrastructure.fem.batch_runner import execute_batch_spec
from topo_logic.infrastructure.fem.vv_benchmarks import run_vv_benchmark_suite
from topo_logic.infrastructure.mesh.templates import GUIDED_TEMPLATES, generate_template_stl
from topo_logic.interfaces.api.dependencies import (
    get_generate_mesh_use_case,
    get_ingest_geometry_use_case,
)

router = APIRouter(prefix="/api/v1", tags=["vv-templates-batch"])


@router.get("/vv/benchmarks")
def get_vv_benchmarks() -> dict[str, Any]:
    """Run and return formal V&V analytical benchmarks and module maturity badges."""
    return run_vv_benchmark_suite().to_dict()


@router.get("/templates")
def list_engineering_templates() -> list[dict[str, Any]]:
    """List available Guided Engineering Templates."""
    return [
        {
            "id": t.id,
            "name": t.name,
            "description": t.description,
            "filename": t.filename,
            "recommended_material": t.recommended_material,
            "recommended_study": t.recommended_study,
            "target_element_size": t.target_element_size,
        }
        for t in GUIDED_TEMPLATES
    ]


@router.post(
    "/projects/{project_id}/templates/{template_id}",
    status_code=status.HTTP_201_CREATED,
)
def instantiate_engineering_template(
    project_id: str,
    template_id: str,
    ingest_uc: IngestGeometryUseCase = Depends(get_ingest_geometry_use_case),  # noqa: B008
    mesh_uc: GenerateMeshUseCase = Depends(get_generate_mesh_use_case),  # noqa: B008
) -> dict[str, Any]:
    """Ingest a Guided Engineering Template STL and generate its default H8 mesh."""
    try:
        spec, stl_bytes = generate_template_stl(template_id)
    except KeyError as exc:
        raise ResourceNotFoundError(str(exc)) from exc

    geom = ingest_uc.execute(
        project_id=project_id,
        filename=spec.filename,
        raw_bytes=stl_bytes,
        unit_system=UnitSystem.MM_N_MPA,
        axis_convention=AxisConvention.Z_UP,
        auto_repair=True,
    )
    mesh = mesh_uc.execute(
        project_id=project_id,
        geometry_id=geom.id,
        element_type=ElementType.H8,
        target_element_size=spec.target_element_size,
    )
    return {
        "template_id": spec.id,
        "geometry_id": geom.id,
        "mesh_id": mesh.id,
        "recommended_material": spec.recommended_material,
        "recommended_study": spec.recommended_study,
    }


@router.post("/batch/execute")
def run_batch_endpoint(spec: dict[str, Any]) -> dict[str, Any]:
    """Execute a reproducible JSON batch specification (zero AI)."""
    return execute_batch_spec(spec)
