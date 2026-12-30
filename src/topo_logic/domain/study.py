"""FEM and Topology Optimization study configurations and engineering invariants."""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import StrEnum

from topo_logic.domain.boundary import (
    BoundaryRegion,
    DesignZone,
    GravityLoad,
    LoadCase,
    LoadCombination,
    SupportBC,
)
from topo_logic.domain.exceptions import DomainValidationError
from topo_logic.domain.geometry import ElementType
from topo_logic.domain.materials import IsotropicMaterial


class StudyType(StrEnum):
    """Simulation study categories."""

    STATIC_FEM = "static_fem"
    TOPOLOGY_OPTIMIZATION = "topology_optimization"
    MODAL = "modal"
    BUCKLING = "buckling"


class BandAxis(StrEnum):
    """Coordinate axis along which the 2-plane section band is sliced."""

    X = "X"
    Y = "Y"
    Z = "Z"


@dataclass(frozen=True)
class SectionBandConfig:
    """Two-plane axial section band isolating deformation (FEM) or optimization (TopOpt)."""

    axis: BandAxis = BandAxis.Z
    plane1_coord: float = 0.0
    plane2_coord: float = 1.0
    fix_lower_cap: bool = True
    rigid_lower_cap: bool = False
    rigid_upper_cap: bool = True
    protect_outside_in_topopt: bool = True
    rigid_stiffness_factor: float = 500.0

    def __post_init__(self) -> None:
        if not (math.isfinite(self.plane1_coord) and math.isfinite(self.plane2_coord)):
            raise DomainValidationError("SectionBand plane coordinates must be finite.")
        if self.plane1_coord >= self.plane2_coord:
            raise DomainValidationError(
                "SectionBand plane1_coord must be strictly smaller than plane2_coord.",
                details={"plane1_coord": self.plane1_coord, "plane2_coord": self.plane2_coord},
            )
        if (
            not math.isfinite(self.rigid_stiffness_factor)
            or self.rigid_stiffness_factor < 1.0
            or self.rigid_stiffness_factor > 1e5
        ):
            raise DomainValidationError(
                "SectionBand rigid_stiffness_factor must be within [1.0, 1e5]."
            )


class SolverKind(StrEnum):
    """Linear elasticity solver selection strategy."""

    AUTO = "auto"
    DIRECT = "direct"
    PCG_AMG = "pcg_amg"


class H8Formulation(StrEnum):
    """Element integration formulation for 8-node hexahedral (H8) bricks."""

    STANDARD = "standard"
    B_BAR = "b_bar"


class OptimizerKind(StrEnum):
    """Topology optimization update algorithm."""

    OC = "oc"
    MMA = "mma"


class FilterKind(StrEnum):
    """Density/sensitivity filtering strategy to avoid checkerboarding."""

    CONE_DENSITY = "cone_density"
    HEAVISIDE_PROJECTION = "heaviside_projection"


@dataclass(frozen=True)
class StressConstraintConfig:
    """Optional P-norm aggregated Von Mises stress constraint configuration."""

    enabled: bool = False
    max_von_mises: float | None = None
    p_norm_exponent: float = 8.0
    use_adaptive_scaling: bool = True

    def __post_init__(self) -> None:
        if not self.enabled:
            return
        if (
            self.max_von_mises is None
            or not math.isfinite(self.max_von_mises)
            or self.max_von_mises <= 0.0
        ):
            raise DomainValidationError(
                "StressConstraintConfig requires a finite positive max_von_mises when enabled."
            )
        if not math.isfinite(self.p_norm_exponent) or self.p_norm_exponent < 2.0:
            raise DomainValidationError(
                "StressConstraintConfig p_norm_exponent must be >= 2.0 when enabled."
            )


@dataclass(frozen=True)
class RegionMaterialAssignment:
    """Optional material override applied to elements touching a named region."""

    region_id: str
    material: IsotropicMaterial

    def __post_init__(self) -> None:
        if not self.region_id.strip():
            raise DomainValidationError("RegionMaterialAssignment region_id must not be empty.")


@dataclass(frozen=True)
class FemStudyConfig:
    """Complete specification for a multi-loadcase 3D linear static FEM study."""

    geometry_id: str
    material: IsotropicMaterial
    regions: tuple[BoundaryRegion, ...]
    supports: tuple[SupportBC, ...]
    load_cases: tuple[LoadCase, ...]
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    section_band: SectionBandConfig | None = None
    soft_springs: bool = False
    h8_formulation: H8Formulation = H8Formulation.B_BAR
    region_materials: tuple[RegionMaterialAssignment, ...] = ()
    load_combinations: tuple[LoadCombination, ...] = ()

    def __post_init__(self) -> None:
        if not self.geometry_id.strip():
            raise DomainValidationError("FemStudyConfig geometry_id must not be empty.")
        has_band_clamp = self.section_band is not None and self.section_band.fix_lower_cap
        if not self.supports and not has_band_clamp and not self.soft_springs:
            raise DomainValidationError("FemStudyConfig requires at least one SupportBC.")
        if not self.load_cases:
            raise DomainValidationError("FemStudyConfig requires at least one LoadCase.")

        region_ids = [region.id for region in self.regions]
        if len(region_ids) != len(set(region_ids)):
            raise DomainValidationError("BoundaryRegion IDs within a study must be unique.")
        known_regions = set(region_ids)

        for rm in self.region_materials:
            if rm.region_id not in known_regions:
                raise DomainValidationError(
                    f"RegionMaterialAssignment references unknown region_id '{rm.region_id}'."
                )

        for support in self.supports:
            if support.region_id not in known_regions:
                raise DomainValidationError(
                    f"SupportBC references unknown region_id '{support.region_id}'."
                )

        load_case_ids = [lc.id for lc in self.load_cases]
        if len(load_case_ids) != len(set(load_case_ids)):
            raise DomainValidationError("LoadCase IDs within a study must be unique.")

        for load_case in self.load_cases:
            for load in load_case.loads:
                if isinstance(load, GravityLoad):
                    continue
                if load.region_id not in known_regions:
                    raise DomainValidationError(
                        f"Load '{load_case.id}' references unknown region_id '{load.region_id}'."
                    )

        known_load_cases = set(load_case_ids)
        combo_ids = [combo.id for combo in self.load_combinations]
        if len(combo_ids) != len(set(combo_ids)):
            raise DomainValidationError("LoadCombination IDs within a study must be unique.")
        for combo in self.load_combinations:
            if combo.id in known_load_cases:
                raise DomainValidationError(
                    f"LoadCombination id '{combo.id}' collides with an existing LoadCase id."
                )
            for lc_id, _coeff in combo.factors:
                if lc_id not in known_load_cases:
                    raise DomainValidationError(
                        f"LoadCombination '{combo.id}' references unknown load_case_id '{lc_id}'."
                    )


@dataclass(frozen=True)
class ManufacturingConstraintsConfig:
    """Geometric & process manufacturing constraints for 3D SIMP topology optimization."""

    symmetry_planes: tuple[BandAxis, ...] = ()
    min_member_thickness_ratio: float | None = None
    overhang_enabled: bool = False
    build_axis: BandAxis = BandAxis.Z
    build_direction_sign: int = 1
    max_overhang_angle_deg: float = 45.0
    draw_direction_enabled: bool = False
    draw_axis: BandAxis = BandAxis.Z
    draw_direction_sign: int = 1

    def __post_init__(self) -> None:
        if self.min_member_thickness_ratio is not None and (
            not math.isfinite(self.min_member_thickness_ratio)
            or self.min_member_thickness_ratio < 1.5
        ):
            raise DomainValidationError("min_member_thickness_ratio must be >= 1.5.")
        if self.build_direction_sign not in (-1, 1):
            raise DomainValidationError("build_direction_sign must be -1 or +1.")
        if self.draw_direction_sign not in (-1, 1):
            raise DomainValidationError("draw_direction_sign must be -1 or +1.")
        if not (15.0 <= self.max_overhang_angle_deg <= 75.0):
            raise DomainValidationError("max_overhang_angle_deg must be within [15, 75].")


@dataclass(frozen=True)
class TopOptStudyConfig:
    """Complete specification for a 3D SIMP Topology Optimization study."""

    fem_config: FemStudyConfig
    target_volume_fraction: float
    penalty: float = 3.0
    e_min_ratio: float = 1e-9
    filter_kind: FilterKind = FilterKind.CONE_DENSITY
    filter_radius_ratio: float = 1.5
    optimizer_kind: OptimizerKind = OptimizerKind.OC
    move_limit: float = 0.2
    max_iterations: int = 80
    convergence_tol: float = 0.01
    use_continuation: bool = True
    stress_constraint: StressConstraintConfig = StressConstraintConfig()
    design_zones: tuple[DesignZone, ...] = ()
    preserve_boundary_regions: bool = False
    manufacturing_constraints: ManufacturingConstraintsConfig = ManufacturingConstraintsConfig()

    def __post_init__(self) -> None:
        if not (0.05 <= self.target_volume_fraction <= 0.95):
            raise DomainValidationError(
                "target_volume_fraction must be within [0.05, 0.95].",
                details={"target_volume_fraction": self.target_volume_fraction},
            )
        if not math.isfinite(self.penalty) or self.penalty < 1.0:
            raise DomainValidationError("SIMP penalty must be >= 1.0.")
        if not math.isfinite(self.e_min_ratio) or not (0.0 < self.e_min_ratio < 1e-3):
            raise DomainValidationError("e_min_ratio must satisfy 0 < e_min_ratio < 1e-3.")
        if not math.isfinite(self.filter_radius_ratio) or self.filter_radius_ratio < 1.5:
            raise DomainValidationError(
                "filter_radius_ratio must be >= 1.5 to prevent checkerboarding."
            )
        if not math.isfinite(self.move_limit) or not (0.0 < self.move_limit <= 0.5):
            raise DomainValidationError("move_limit must satisfy 0 < move_limit <= 0.5.")
        if self.max_iterations < 1:
            raise DomainValidationError("max_iterations must be >= 1.")
        if not math.isfinite(self.convergence_tol) or self.convergence_tol <= 0.0:
            raise DomainValidationError("convergence_tol must be strictly positive.")

        if self.stress_constraint.enabled and self.optimizer_kind is OptimizerKind.OC:
            raise DomainValidationError(
                "Stress-constrained topology optimization requires OptimizerKind.MMA "
                "(Optimality Criteria only supports a single volume constraint)."
            )

        known_regions = {region.id for region in self.fem_config.regions}
        for zone in self.design_zones:
            if zone.region_id not in known_regions:
                raise DomainValidationError(
                    f"DesignZone references unknown region_id '{zone.region_id}'."
                )


@dataclass(frozen=True)
class ModalStudyConfig:
    """Configuration for 3D natural frequency (modal) eigenvalue analysis."""

    fem_config: FemStudyConfig
    num_modes: int = 6
    mass_formulation: str = "lumped"

    def __post_init__(self) -> None:
        if not (1 <= self.num_modes <= 20):
            raise DomainValidationError(
                "ModalStudyConfig num_modes must be within [1, 20].",
                details={"num_modes": self.num_modes},
            )
        if self.mass_formulation not in {"lumped", "consistent"}:
            raise DomainValidationError(
                "ModalStudyConfig mass_formulation must be 'lumped' or 'consistent'.",
                details={"mass_formulation": self.mass_formulation},
            )


@dataclass(frozen=True)
class BucklingStudyConfig:
    """Configuration for 3D linear Euler buckling eigenvalue analysis."""

    fem_config: FemStudyConfig
    num_modes: int = 4
    load_case_id: str | None = None

    def __post_init__(self) -> None:
        if not (1 <= self.num_modes <= 12):
            raise DomainValidationError(
                "BucklingStudyConfig num_modes must be within [1, 12].",
                details={"num_modes": self.num_modes},
            )
        if self.load_case_id is not None:
            known = {lc.id for lc in self.fem_config.load_cases}
            if self.load_case_id not in known:
                raise DomainValidationError(
                    f"BucklingStudyConfig load_case_id '{self.load_case_id}' not found."
                )


class MeanStressCorrection(StrEnum):
    """Mean-stress correction theory for high-cycle S-N fatigue evaluation."""

    GOODMAN = "goodman"
    GERBER = "gerber"
    SODERBERG = "soderberg"
    NONE = "none"


@dataclass(frozen=True)
class FatigueLoadBlock:
    """Single cyclic loading block contributing to a Palmgren-Miner spectrum."""

    load_case_id: str
    cycles: float
    load_ratio_r: float = 0.0
    scale_factor: float = 1.0

    def __post_init__(self) -> None:
        if not self.load_case_id.strip():
            raise DomainValidationError("FatigueLoadBlock load_case_id must not be empty.")
        if not math.isfinite(self.cycles) or self.cycles <= 0.0:
            raise DomainValidationError("FatigueLoadBlock cycles must be finite and positive.")
        if not math.isfinite(self.load_ratio_r) or self.load_ratio_r > 1.0:
            raise DomainValidationError("FatigueLoadBlock load_ratio_r must be finite and <= 1.0.")
        if not math.isfinite(self.scale_factor) or self.scale_factor == 0.0:
            raise DomainValidationError("FatigueLoadBlock scale_factor must be finite and nonzero.")


@dataclass(frozen=True)
class FatigueStudyConfig:
    """High-cycle Basquin S-N fatigue configuration with mean-stress & knock-down factors."""

    blocks: tuple[FatigueLoadBlock, ...]
    mean_stress_correction: MeanStressCorrection = MeanStressCorrection.GOODMAN
    surface_finish_factor: float = 1.0
    fdm_anisotropy_factor: float = 1.0
    ultimate_strength: float | None = None
    endurance_limit: float | None = None
    basquin_slope: float | None = None
    knee_cycles: float = 1e6

    def __post_init__(self) -> None:
        if not self.blocks:
            raise DomainValidationError("FatigueStudyConfig requires at least one load block.")
        if not (0.1 <= self.surface_finish_factor <= 1.0):
            raise DomainValidationError("surface_finish_factor must be within [0.1, 1.0].")
        if not (0.1 <= self.fdm_anisotropy_factor <= 1.0):
            raise DomainValidationError("fdm_anisotropy_factor must be within [0.1, 1.0].")
        if self.ultimate_strength is not None and (
            not math.isfinite(self.ultimate_strength) or self.ultimate_strength <= 0.0
        ):
            raise DomainValidationError("ultimate_strength must be positive.")
        if self.endurance_limit is not None and (
            not math.isfinite(self.endurance_limit) or self.endurance_limit <= 0.0
        ):
            raise DomainValidationError("endurance_limit must be positive.")
        if self.basquin_slope is not None and (
            not math.isfinite(self.basquin_slope) or self.basquin_slope >= 0.0
        ):
            raise DomainValidationError("basquin_slope must be negative (e.g. -0.09).")
        if not math.isfinite(self.knee_cycles) or self.knee_cycles <= 10.0:
            raise DomainValidationError("knee_cycles must be > 10.")
