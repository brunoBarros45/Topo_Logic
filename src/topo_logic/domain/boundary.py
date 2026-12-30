"""Client-agnostic boundary region selectors, supports, multi-loadcases, and design zones."""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import StrEnum

from topo_logic.domain.exceptions import DomainValidationError


@dataclass(frozen=True)
class TriangleSetSelector:
    """Select surface triangles explicitly (used by interactive Web viewport flood-fill)."""

    triangle_indices: tuple[int, ...]

    def __post_init__(self) -> None:
        if not self.triangle_indices:
            raise DomainValidationError("TriangleSetSelector requires at least one triangle index.")
        if any(idx < 0 for idx in self.triangle_indices):
            raise DomainValidationError("Triangle indices must be non-negative.")


@dataclass(frozen=True)
class PlaneSelector:
    """Select boundary entities lying within tolerance of a plane (CLI & benchmarks)."""

    point: tuple[float, float, float]
    normal: tuple[float, float, float]
    tolerance: float

    def __post_init__(self) -> None:
        if not all(math.isfinite(v) for v in (*self.point, *self.normal)):
            raise DomainValidationError("PlaneSelector coordinates and normal must be finite.")
        nx, ny, nz = self.normal
        norm = math.sqrt(nx * nx + ny * ny + nz * nz)
        if norm <= 0.0:
            raise DomainValidationError("PlaneSelector normal vector must have non-zero length.")
        if not math.isfinite(self.tolerance) or self.tolerance <= 0.0:
            raise DomainValidationError("PlaneSelector tolerance must be strictly positive.")


@dataclass(frozen=True)
class BoundingBoxSelector:
    """Select boundary entities enclosed by an axis-aligned 3D box."""

    min_corner: tuple[float, float, float]
    max_corner: tuple[float, float, float]

    def __post_init__(self) -> None:
        for lo, hi in zip(self.min_corner, self.max_corner, strict=True):
            if not (math.isfinite(lo) and math.isfinite(hi)):
                raise DomainValidationError("BoundingBoxSelector coordinates must be finite.")
            if lo > hi:
                raise DomainValidationError(
                    "BoundingBoxSelector min_corner must be <= max_corner on every axis."
                )


@dataclass(frozen=True)
class CadFaceTagSelector:
    """Select native CAD B-Rep faces by persistent tag (STEP & Fusion 360 Add-In)."""

    face_tags: tuple[str, ...]

    def __post_init__(self) -> None:
        if not self.face_tags or any(not tag.strip() for tag in self.face_tags):
            raise DomainValidationError("CadFaceTagSelector requires non-empty face tags.")


@dataclass(frozen=True)
class SurfacePatchSelector:
    """Select mesh boundary triangles near sampled CAD surface points and normals."""

    sample_points: tuple[tuple[float, float, float], ...]
    sample_normals: tuple[tuple[float, float, float], ...]
    search_radius: float

    def __post_init__(self) -> None:
        if not self.sample_points:
            raise DomainValidationError("SurfacePatchSelector requires at least one sample point.")
        if len(self.sample_points) != len(self.sample_normals):
            raise DomainValidationError(
                "SurfacePatchSelector sample_points and sample_normals must have identical lengths."
            )
        for pt in self.sample_points:
            if not all(math.isfinite(v) for v in pt):
                raise DomainValidationError("SurfacePatchSelector sample_points must be finite.")
        for normal in self.sample_normals:
            if not all(math.isfinite(v) for v in normal):
                raise DomainValidationError("SurfacePatchSelector sample_normals must be finite.")
        if not math.isfinite(self.search_radius) or self.search_radius <= 0.0:
            raise DomainValidationError(
                "SurfacePatchSelector search_radius must be finite and strictly positive."
            )


@dataclass(frozen=True)
class PointProximitySelector:
    """Select volume nodes within radius of picked vertices/edges."""

    points: tuple[tuple[float, float, float], ...]
    radius: float

    def __post_init__(self) -> None:
        if not self.points:
            raise DomainValidationError("PointProximitySelector requires at least one point.")
        for pt in self.points:
            if not all(math.isfinite(v) for v in pt):
                raise DomainValidationError("PointProximitySelector points must be finite.")
        if not math.isfinite(self.radius) or self.radius <= 0.0:
            raise DomainValidationError(
                "PointProximitySelector radius must be finite and strictly positive."
            )


@dataclass(frozen=True)
class LocalCoordinateFrame:
    """Orthonormal local coordinate frame attached to a support or support set."""

    origin: tuple[float, float, float] = (0.0, 0.0, 0.0)
    x_axis: tuple[float, float, float] = (1.0, 0.0, 0.0)
    y_axis: tuple[float, float, float] = (0.0, 1.0, 0.0)

    def __post_init__(self) -> None:
        if not all(math.isfinite(v) for v in (*self.origin, *self.x_axis, *self.y_axis)):
            raise DomainValidationError("LocalCoordinateFrame vectors must be finite.")
        xx, xy, xz = self.x_axis
        yx, yy, yz = self.y_axis
        cx = xy * yz - xz * yy
        cy = xz * yx - xx * yz
        cz = xx * yy - xy * yx
        if math.sqrt(cx * cx + cy * cy + cz * cz) <= 1e-9:
            raise DomainValidationError(
                "LocalCoordinateFrame x_axis and y_axis must be non-collinear."
            )


RegionSelector = (
    TriangleSetSelector
    | PlaneSelector
    | BoundingBoxSelector
    | CadFaceTagSelector
    | SurfacePatchSelector
    | PointProximitySelector
)


@dataclass(frozen=True)
class BoundaryRegion:
    """Named boundary selection decoupled from client geometry representation."""

    id: str
    name: str
    selector: RegionSelector

    def __post_init__(self) -> None:
        if not self.id.strip() or not self.name.strip():
            raise DomainValidationError("BoundaryRegion id and name must not be empty.")


class SupportType(StrEnum):
    """Supported Dirichlet restraint types."""

    FIXED = "fixed"
    DISPLACEMENT = "displacement"
    SYMMETRY = "symmetry"
    ROLLER = "roller"
    PINNED = "pinned"


@dataclass(frozen=True)
class SupportBC:
    """Dirichlet boundary condition applied to a boundary region."""

    region_id: str
    support_type: SupportType
    restrained_dofs: tuple[bool, bool, bool] = (True, True, True)
    prescribed_displacement: tuple[float, float, float] = (0.0, 0.0, 0.0)
    support_set_name: str | None = None
    local_frame: LocalCoordinateFrame | None = None
    normal_axis: tuple[float, float, float] | None = None

    def __post_init__(self) -> None:
        if not self.region_id.strip():
            raise DomainValidationError("SupportBC region_id must not be empty.")
        if (
            self.support_type not in (SupportType.ROLLER, SupportType.SYMMETRY)
            and not any(self.restrained_dofs)
        ):
            raise DomainValidationError("SupportBC must restrain at least one translational DOF.")
        if not all(math.isfinite(v) for v in self.prescribed_displacement):
            raise DomainValidationError("Prescribed displacements must be finite.")
        if self.normal_axis is not None:
            if not all(math.isfinite(v) for v in self.normal_axis):
                raise DomainValidationError("SupportBC normal_axis must be finite.")
            nx, ny, nz = self.normal_axis
            if math.sqrt(nx * nx + ny * ny + nz * nz) <= 0.0:
                raise DomainValidationError("SupportBC normal_axis must be non-zero.")


@dataclass(frozen=True)
class ForceLoad:
    """Total resultant nodal force distributed consistently over a surface region."""

    region_id: str
    force_vector: tuple[float, float, float]

    def __post_init__(self) -> None:
        if not self.region_id.strip():
            raise DomainValidationError("ForceLoad region_id must not be empty.")
        if not all(math.isfinite(v) for v in self.force_vector):
            raise DomainValidationError("Force vector components must be finite.")
        fx, fy, fz = self.force_vector
        if math.sqrt(fx * fx + fy * fy + fz * fz) <= 0.0:
            raise DomainValidationError("ForceLoad force_vector must have non-zero magnitude.")


@dataclass(frozen=True)
class PressureLoad:
    """Uniform normal surface pressure load (positive along inward/outward normal)."""

    region_id: str
    magnitude: float

    def __post_init__(self) -> None:
        if not self.region_id.strip():
            raise DomainValidationError("PressureLoad region_id must not be empty.")
        if not math.isfinite(self.magnitude) or self.magnitude == 0.0:
            raise DomainValidationError("PressureLoad magnitude must be finite and non-zero.")


@dataclass(frozen=True)
class TorqueLoad:
    """Pure torsional moment distributed tangentially over a surface region (zero net force)."""

    region_id: str
    torque_magnitude: float
    axis: tuple[float, float, float] | None = None
    origin: tuple[float, float, float] | None = None

    def __post_init__(self) -> None:
        if not self.region_id.strip():
            raise DomainValidationError("TorqueLoad region_id must not be empty.")
        if not math.isfinite(self.torque_magnitude) or self.torque_magnitude == 0.0:
            raise DomainValidationError("TorqueLoad torque_magnitude must be finite and non-zero.")
        if self.axis is not None:
            if not all(math.isfinite(v) for v in self.axis):
                raise DomainValidationError("TorqueLoad axis components must be finite.")
            ax, ay, az = self.axis
            if math.sqrt(ax * ax + ay * ay + az * az) <= 0.0:
                raise DomainValidationError("TorqueLoad axis must have non-zero length.")
        if self.origin is not None and not all(math.isfinite(v) for v in self.origin):
            raise DomainValidationError("TorqueLoad origin coordinates must be finite.")


@dataclass(frozen=True)
class GravityLoad:
    """Volumetric gravity or linear acceleration body load applied to all elements."""

    acceleration_vector: tuple[float, float, float]

    def __post_init__(self) -> None:
        if not all(math.isfinite(v) for v in self.acceleration_vector):
            raise DomainValidationError("GravityLoad acceleration_vector must be finite.")
        ax, ay, az = self.acceleration_vector
        if math.sqrt(ax * ax + ay * ay + az * az) <= 0.0:
            raise DomainValidationError(
                "GravityLoad acceleration_vector must have non-zero magnitude."
            )


LoadDefinition = ForceLoad | PressureLoad | TorqueLoad | GravityLoad


@dataclass(frozen=True)
class LoadCombination:
    """Linear superposition combination of base load cases."""

    id: str
    name: str
    factors: tuple[tuple[str, float], ...]

    def __post_init__(self) -> None:
        if not self.id.strip() or not self.name.strip():
            raise DomainValidationError("LoadCombination id and name must not be empty.")
        if not self.factors:
            raise DomainValidationError("LoadCombination requires at least one factor entry.")
        for lc_id, coeff in self.factors:
            if not lc_id.strip():
                raise DomainValidationError("LoadCombination load_case_id must be non-empty.")
            if not math.isfinite(coeff):
                raise DomainValidationError("LoadCombination factor must be finite.")


@dataclass(frozen=True)
class LoadCase:
    """Independent structural load case for linear static FEM and multi-loadcase TopOpt."""

    id: str
    name: str
    loads: tuple[LoadDefinition, ...]
    weight: float = 1.0

    def __post_init__(self) -> None:
        if not self.id.strip() or not self.name.strip():
            raise DomainValidationError("LoadCase id and name must not be empty.")
        if not self.loads:
            raise DomainValidationError("LoadCase must contain at least one load definition.")
        if not math.isfinite(self.weight) or self.weight <= 0.0:
            raise DomainValidationError("LoadCase weight must be finite and strictly positive.")


class DesignZoneType(StrEnum):
    """Non-design domain tags preserved or excluded during Topology Optimization."""

    PASSIVE_SOLID = "passive_solid"
    PASSIVE_VOID = "passive_void"


@dataclass(frozen=True)
class DesignZone:
    """Non-design region assignment inside a Topology Optimization study."""

    region_id: str
    zone_type: DesignZoneType

    def __post_init__(self) -> None:
        if not self.region_id.strip():
            raise DomainValidationError("DesignZone region_id must not be empty.")
