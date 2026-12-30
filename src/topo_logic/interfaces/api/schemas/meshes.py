"""Pydantic schemas for volumetric mesh generation and exterior surface picking."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from topo_logic.domain.geometry import (
    ElementType,
    LocalRefinementZone,
    MeshQuality,
    MeshQualityMetricSummary,
    MeshQualityReport,
    QualityHistogramBin,
    RefinementZoneKind,
    VolumeMeshSummary,
)


class LocalRefinementZoneRequest(BaseModel):
    """Localized Gmsh volumetric mesh refinement field specification."""

    id: str = Field(min_length=1)
    kind: RefinementZoneKind
    target_size: float = Field(gt=0.0)
    center: tuple[float, float, float] | None = None
    radius: float | None = Field(default=None, gt=0.0)
    transition_distance: float | None = Field(default=None, gt=0.0)
    sample_points: list[tuple[float, float, float]] = Field(default_factory=list)

    def to_domain(self) -> LocalRefinementZone:
        return LocalRefinementZone(
            id=self.id,
            kind=self.kind,
            target_size=self.target_size,
            center=self.center,
            radius=self.radius,
            transition_distance=self.transition_distance,
            sample_points=tuple(self.sample_points),
        )


class MeshGenerateRequest(BaseModel):
    """Request payload to volumetrically mesh an ingested watertight geometry."""

    geometry_id: str = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    target_element_size: float | None = Field(default=None, gt=0.0)
    quality: MeshQuality | None = None
    refinement_zones: list[LocalRefinementZoneRequest] = Field(default_factory=list)


class MeshEstimateResponse(BaseModel):
    """Estimated target element size and element count for a geometry/quality pair."""

    geometry_id: str
    element_type: ElementType
    quality: MeshQuality
    estimated_element_size: float
    estimated_element_count: int
    length_unit: str


class QualityHistogramBinResponse(BaseModel):
    bin_start: float
    bin_end: float
    count: int

    @classmethod
    def from_domain(cls, b: QualityHistogramBin) -> QualityHistogramBinResponse:
        return cls(bin_start=b.bin_start, bin_end=b.bin_end, count=b.count)


class MeshQualityMetricSummaryResponse(BaseModel):
    min_value: float
    max_value: float
    mean_value: float
    p05_value: float
    p95_value: float
    histogram: list[QualityHistogramBinResponse]

    @classmethod
    def from_domain(cls, m: MeshQualityMetricSummary) -> MeshQualityMetricSummaryResponse:
        return cls(
            min_value=m.min_value,
            max_value=m.max_value,
            mean_value=m.mean_value,
            p05_value=m.p05_value,
            p95_value=m.p95_value,
            histogram=[QualityHistogramBinResponse.from_domain(b) for b in m.histogram],
        )


class MeshQualityReportResponse(BaseModel):
    mesh_id: str
    element_type: ElementType
    element_count: int
    poor_element_count: int
    poor_element_percent: float
    scaled_jacobian: MeshQualityMetricSummaryResponse
    aspect_ratio: MeshQualityMetricSummaryResponse
    element_size: MeshQualityMetricSummaryResponse

    @classmethod
    def from_domain(cls, report: MeshQualityReport) -> MeshQualityReportResponse:
        return cls(
            mesh_id=report.mesh_id,
            element_type=report.element_type,
            element_count=report.element_count,
            poor_element_count=report.poor_element_count,
            poor_element_percent=report.poor_element_percent,
            scaled_jacobian=MeshQualityMetricSummaryResponse.from_domain(report.scaled_jacobian),
            aspect_ratio=MeshQualityMetricSummaryResponse.from_domain(report.aspect_ratio),
            element_size=MeshQualityMetricSummaryResponse.from_domain(report.element_size),
        )


class VolumeMeshResponse(BaseModel):
    """Summary metadata for a generated volumetric FEM/TopOpt mesh."""

    id: str
    project_id: str
    geometry_id: str
    element_type: ElementType
    node_count: int
    element_count: int
    total_volume: float
    min_scaled_jacobian: float
    surface_triangle_count: int
    volume_fidelity_percent: float | None = None
    created_at: datetime | None = None

    @classmethod
    def from_domain(
        cls,
        summary: VolumeMeshSummary,
        *,
        volume_fidelity_percent: float | None = None,
    ) -> VolumeMeshResponse:
        return cls(
            id=summary.id,
            project_id=summary.project_id,
            geometry_id=summary.geometry_id,
            element_type=summary.element_type,
            node_count=summary.node_count,
            element_count=summary.element_count,
            total_volume=summary.total_volume,
            min_scaled_jacobian=summary.min_scaled_jacobian,
            surface_triangle_count=summary.surface_triangle_count,
            volume_fidelity_percent=volume_fidelity_percent,
            created_at=summary.created_at,
        )


class MeshSurfaceResponse(BaseModel):
    """Indexed exterior boundary surface triangles mapped directly to volume node IDs."""

    mesh_id: str
    element_type: ElementType
    node_count: int
    surface_triangle_count: int
    nodes: list[list[float]]
    surface_triangles: list[list[int]]
