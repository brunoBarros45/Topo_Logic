"""Surface geometry diagnostics, repair reports, and volumetric mesh summaries."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from topo_logic.domain.exceptions import DomainValidationError
from topo_logic.domain.units import AxisConvention, ScaleGuardWarning, UnitSystem


class GeometryFormat(StrEnum):
    """Supported 3D surface and CAD geometry formats across project phases."""

    STL = "stl"
    OBJ = "obj"
    PLY = "ply"
    STEP = "step"


class ElementType(StrEnum):
    """Volumetric finite element formulations."""

    H8 = "H8"
    HEX20 = "HEX20"
    C3D4 = "C3D4"
    C3D10 = "C3D10"


class MeshQuality(StrEnum):
    """User-facing volumetric mesh quality presets invariant to model scale."""

    COARSE = "coarse"
    MEDIUM = "medium"
    FINE = "fine"
    ULTRA = "ultra"


class RefinementZoneKind(StrEnum):
    """Local volumetric mesh refinement field types."""

    SPHERE = "sphere"
    FACE_REGION = "face_region"
    CURVATURE_FEATURES = "curvature_features"


@dataclass(frozen=True)
class LocalRefinementZone:
    """Localized element-size target applied during conformal meshing (e.g. Gmsh)."""

    id: str
    kind: RefinementZoneKind
    target_size: float
    center: tuple[float, float, float] | None = None
    radius: float | None = None
    transition_distance: float | None = None
    sample_points: tuple[tuple[float, float, float], ...] = ()

    def __post_init__(self) -> None:
        if not self.id.strip():
            raise DomainValidationError("LocalRefinementZone id must be non-empty.")
        if not math.isfinite(self.target_size) or self.target_size <= 0.0:
            raise DomainValidationError(
                "LocalRefinementZone target_size must be a finite positive number.",
                details={"id": self.id, "target_size": self.target_size},
            )
        if self.transition_distance is not None and (
            not math.isfinite(self.transition_distance) or self.transition_distance <= 0.0
        ):
            raise DomainValidationError(
                "LocalRefinementZone transition_distance must be finite and positive.",
                details={"id": self.id, "transition_distance": self.transition_distance},
            )
        if self.kind is RefinementZoneKind.SPHERE:
            if self.center is None or not all(math.isfinite(v) for v in self.center):
                raise DomainValidationError(
                    "Sphere refinement zone requires a finite 3D center coordinate."
                )
            if self.radius is None or not math.isfinite(self.radius) or self.radius <= 0.0:
                raise DomainValidationError(
                    "Sphere refinement zone requires a finite positive radius."
                )
        elif self.kind is RefinementZoneKind.FACE_REGION:
            has_center = self.center is not None and all(math.isfinite(v) for v in self.center)
            has_pts = len(self.sample_points) > 0 and all(
                math.isfinite(v) for pt in self.sample_points for v in pt
            )
            if not (has_center or has_pts):
                raise DomainValidationError(
                    "Face-region refinement zone requires a finite center or sample_points."
                )
            if self.radius is not None and (
                not math.isfinite(self.radius) or self.radius <= 0.0
            ):
                raise DomainValidationError(
                    "Face-region refinement zone radius must be finite and positive when set."
                )


@dataclass(frozen=True)
class QualityHistogramBin:
    """Single histogram bucket for a mesh quality metric."""

    bin_start: float
    bin_end: float
    count: int


@dataclass(frozen=True)
class MeshQualityMetricSummary:
    """Summary percentiles and histogram distribution for one mesh quality metric."""

    min_value: float
    max_value: float
    mean_value: float
    p05_value: float
    p95_value: float
    histogram: tuple[QualityHistogramBin, ...]


@dataclass(frozen=True)
class MeshQualityReport:
    """Comprehensive pre-solve quality audit across all volumetric elements."""

    mesh_id: str
    element_type: ElementType
    element_count: int
    poor_element_count: int
    poor_element_percent: float
    scaled_jacobian: MeshQualityMetricSummary
    aspect_ratio: MeshQualityMetricSummary
    element_size: MeshQualityMetricSummary


@dataclass(frozen=True)
class BoundingBox3D:
    """Axis-aligned 3D bounding box."""

    min_corner: tuple[float, float, float]
    max_corner: tuple[float, float, float]

    def __post_init__(self) -> None:
        for lo, hi in zip(self.min_corner, self.max_corner, strict=True):
            if not (math.isfinite(lo) and math.isfinite(hi)):
                raise DomainValidationError("Bounding-box coordinates must be finite.")
            if lo > hi:
                raise DomainValidationError(
                    "Bounding-box min_corner must be <= max_corner on every axis.",
                    details={"min_corner": self.min_corner, "max_corner": self.max_corner},
                )

    @property
    def size(self) -> tuple[float, float, float]:
        return (
            self.max_corner[0] - self.min_corner[0],
            self.max_corner[1] - self.min_corner[1],
            self.max_corner[2] - self.min_corner[2],
        )

    @property
    def center(self) -> tuple[float, float, float]:
        return (
            0.5 * (self.min_corner[0] + self.max_corner[0]),
            0.5 * (self.min_corner[1] + self.max_corner[1]),
            0.5 * (self.min_corner[2] + self.max_corner[2]),
        )

    @property
    def diagonal(self) -> float:
        dx, dy, dz = self.size
        return math.sqrt(dx * dx + dy * dy + dz * dz)


@dataclass(frozen=True)
class RepairReport:
    """Summary of automated surface mesh repair actions."""

    applied: bool
    merged_vertices_count: int
    removed_degenerate_faces: int
    removed_duplicate_faces: int
    filled_holes: bool
    normals_fixed: bool
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class MeshDiagnostics:
    """Topological and geometric audit report for an ingested surface mesh."""

    vertex_count: int
    triangle_count: int
    connected_components: int
    is_watertight: bool
    boundary_edge_count: int
    non_manifold_edge_count: int
    volume: float
    surface_area: float
    bounds: BoundingBox3D
    scale_guard: ScaleGuardWarning
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class GeometryAsset:
    """Persisted geometry asset owned by a project."""

    id: str
    project_id: str
    filename: str
    format: GeometryFormat
    unit_system: UnitSystem
    axis_convention: AxisConvention
    raw_artifact_key: str
    repaired_artifact_key: str | None
    diagnostics: MeshDiagnostics
    repair_report: RepairReport
    created_at: datetime


@dataclass(frozen=True)
class VolumeMeshSummary:
    """Verification summary of a generated 3D finite element mesh."""

    id: str
    geometry_id: str
    element_type: ElementType
    node_count: int
    element_count: int
    total_volume: float
    min_scaled_jacobian: float
    project_id: str = ""
    surface_triangle_count: int = 0
    artifact_key: str = ""
    created_at: datetime | None = None

    def __post_init__(self) -> None:
        if self.node_count <= 0 or self.element_count <= 0:
            raise DomainValidationError("Volume mesh must have positive node and element counts.")
        if self.min_scaled_jacobian <= 0.0:
            raise DomainValidationError(
                "Volume mesh contains inverted or degenerate elements (scaled Jacobian <= 0).",
                details={"min_scaled_jacobian": self.min_scaled_jacobian},
            )


def recommend_element_size(
    diagnostics: MeshDiagnostics,
    element_type: ElementType,
    quality: MeshQuality = MeshQuality.MEDIUM,
) -> float:
    """Compute a scale-invariant target element size from solid volume and wall thickness."""
    lx, ly, lz = diagnostics.bounds.size
    diag = max(diagnostics.bounds.diagonal, 1e-12)
    bbox_vol = max(lx * ly * lz, 1e-30)
    vol = max(diagnostics.volume, 1e-30)
    area = max(diagnostics.surface_area, 1e-30)

    positive_dims = [d for d in (lx, ly, lz) if d > 0.0]
    min_dim = min(positive_dims) if positive_dims else diag
    t_est = min((2.0 * vol) / area, min_dim)

    if element_type is ElementType.H8:
        budgets = {
            MeshQuality.COARSE: 800.0,
            MeshQuality.MEDIUM: 5000.0,
            MeshQuality.FINE: 12000.0,
            MeshQuality.ULTRA: 35000.0,
        }
        wall_divs = {
            MeshQuality.COARSE: 1.2,
            MeshQuality.MEDIUM: 2.5,
            MeshQuality.FINE: 3.0,
            MeshQuality.ULTRA: 4.0,
        }
        h_vol = float((vol / budgets[quality]) ** (1.0 / 3.0))
        h_wall = float(t_est / wall_divs[quality])
        h_grid_floor = float((bbox_vol / 180_000.0) ** (1.0 / 3.0))
        return float(max(min(h_vol, h_wall), h_grid_floor))

    if element_type is ElementType.HEX20:
        budgets = {
            MeshQuality.COARSE: 250.0,
            MeshQuality.MEDIUM: 1200.0,
            MeshQuality.FINE: 3200.0,
            MeshQuality.ULTRA: 8000.0,
        }
        wall_divs = {
            MeshQuality.COARSE: 1.0,
            MeshQuality.MEDIUM: 1.5,
            MeshQuality.FINE: 2.0,
            MeshQuality.ULTRA: 2.5,
        }
        h_vol = float((vol / budgets[quality]) ** (1.0 / 3.0))
        h_wall = float(t_est / wall_divs[quality])
        h_grid_floor = float((bbox_vol / 60_000.0) ** (1.0 / 3.0))
        return float(max(min(h_vol, h_wall), h_grid_floor))

    if element_type is ElementType.C3D10:
        budgets = {
            MeshQuality.COARSE: 600.0,
            MeshQuality.MEDIUM: 2200.0,
            MeshQuality.FINE: 6500.0,
            MeshQuality.ULTRA: 16000.0,
        }
        wall_divs = {
            MeshQuality.COARSE: 0.9,
            MeshQuality.MEDIUM: 1.4,
            MeshQuality.FINE: 2.0,
            MeshQuality.ULTRA: 2.8,
        }
        h_vol = float((8.5 * vol / budgets[quality]) ** (1.0 / 3.0))
        h_wall = float(t_est / wall_divs[quality])
        return float(max(min(h_vol, h_wall), diag / 120.0))

    budgets = {
        MeshQuality.COARSE: 1500.0,
        MeshQuality.MEDIUM: 5000.0,
        MeshQuality.FINE: 15000.0,
        MeshQuality.ULTRA: 35000.0,
    }
    wall_divs = {
        MeshQuality.COARSE: 1.2,
        MeshQuality.MEDIUM: 1.8,
        MeshQuality.FINE: 2.5,
        MeshQuality.ULTRA: 3.5,
    }
    h_vol = float((8.5 * vol / budgets[quality]) ** (1.0 / 3.0))
    h_wall = float(t_est / wall_divs[quality])
    return float(max(min(h_vol, h_wall), diag / 150.0))
