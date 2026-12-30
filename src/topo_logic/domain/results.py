"""Result summary value objects for FEM post-processing and TopOpt iteration streaming."""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import StrEnum

from topo_logic.domain.exceptions import DomainValidationError
from topo_logic.domain.geometry import ElementType, MeshQuality
from topo_logic.domain.materials import IsotropicMaterial
from topo_logic.domain.units import UnitSystem


@dataclass(frozen=True)
class EquilibriumCheck:
    """Global static equilibrium balance check between applied loads and reactions."""

    force_residual_norm: float
    applied_force_norm: float
    relative_force_error: float
    moment_residual_norm: float
    is_balanced: bool


@dataclass(frozen=True)
class FieldStats:
    """Scalar field range summary in explicit physical units."""

    min_value: float
    max_value: float
    mean_value: float
    unit: str


class EquilibriumStatus(StrEnum):
    """Static equilibrium validation status against configurable tolerances."""

    PASSED = "passed"
    WARNING = "warning"
    FAILED = "failed"


@dataclass(frozen=True)
class SupportReactionSummary:
    """Integrated reaction force and moment vector for a single restrained region."""

    region_id: str
    support_name: str
    support_set_name: str | None
    support_type: str
    node_count: int
    centroid: tuple[float, float, float]
    force_global: tuple[float, float, float]
    moment_global: tuple[float, float, float]
    moment_about_centroid: tuple[float, float, float]
    force_magnitude: float
    moment_magnitude: float
    force_local: tuple[float, float, float] | None = None
    moment_local: tuple[float, float, float] | None = None


@dataclass(frozen=True)
class ReactionSetSummary:
    """Grouped reaction resultant across supports sharing a support_set_name."""

    set_name: str
    support_count: int
    centroid: tuple[float, float, float]
    force_global: tuple[float, float, float]
    moment_global: tuple[float, float, float]
    force_magnitude: float
    moment_magnitude: float


@dataclass(frozen=True)
class StaticEquilibriumReport:
    """Full 3D vector equilibrium audit of external loads and recovered reactions."""

    reference_origin: tuple[float, float, float]
    external_force_sum: tuple[float, float, float]
    reaction_force_sum: tuple[float, float, float]
    force_residual: tuple[float, float, float]
    force_residual_norm: float
    relative_force_error: float
    external_moment_sum: tuple[float, float, float]
    reaction_moment_sum: tuple[float, float, float]
    moment_residual: tuple[float, float, float]
    moment_residual_norm: float
    relative_moment_error: float
    force_tolerance: float
    moment_tolerance: float
    status: EquilibriumStatus
    diagnostics: tuple[str, ...]


@dataclass(frozen=True)
class LoadCaseReactionsReport:
    """Per-support, per-set, total reaction resultants and equilibrium validation."""

    load_case_id: str
    force_unit: str
    moment_unit: str
    supports: tuple[SupportReactionSummary, ...]
    support_sets: tuple[ReactionSetSummary, ...]
    total_reaction_force: tuple[float, float, float]
    total_reaction_moment: tuple[float, float, float]
    total_force_magnitude: float
    total_moment_magnitude: float
    equilibrium: StaticEquilibriumReport


@dataclass(frozen=True)
class LoadCaseFemSummary:
    """Post-processed FEM summary for a single load case."""

    load_case_id: str
    compliance: float
    displacement_stats: FieldStats
    von_mises_stats: FieldStats
    min_safety_factor: float
    equilibrium: EquilibriumCheck
    reactions: LoadCaseReactionsReport | None = None


@dataclass(frozen=True)
class ConvergenceLevelResult:
    """Single refinement level outcome in a mesh convergence study."""

    quality: MeshQuality
    mesh_id: str
    element_type: ElementType
    target_element_size: float
    node_count: int
    element_count: int
    dof_count: int
    max_displacement: float
    max_von_mises: float
    strain_energy: float
    disp_rel_change_percent: float | None = None
    stress_rel_change_percent: float | None = None
    energy_rel_change_percent: float | None = None
    solve_time_ms: float = 0.0


@dataclass(frozen=True)
class MeshConvergenceReport:
    """Multi-level mesh convergence report flagging stress singularities."""

    geometry_id: str
    element_type: ElementType
    load_case_id: str
    displacement_unit: str
    stress_unit: str
    levels: tuple[ConvergenceLevelResult, ...]
    displacement_converged: bool
    energy_converged: bool
    stress_converged: bool
    singularity_suspected: bool
    summary_message: str


class DiagnosticSeverity(StrEnum):
    """Severity level for pre-flight FEM diagnostic checks."""

    OK = "ok"
    WARNING = "warning"
    BLOCKING = "blocking"


@dataclass(frozen=True)
class PreFlightCheckItem:
    """Single pre-flight verification item before running a FEM solver."""

    code: str
    severity: DiagnosticSeverity
    title: str
    message: str


@dataclass(frozen=True)
class PreFlightReport:
    """Comprehensive pre-flight model audit prior to stiffness assembly and solve."""

    is_ready: bool
    element_type: str
    node_count: int
    element_count: int
    total_dofs: int
    free_dofs: int
    fixed_dofs: int
    connected_components: int
    unrestrained_rigid_modes: int
    min_scaled_jacobian: float
    max_aspect_ratio: float
    estimated_memory_mb: float
    recommended_solver: str
    checks: tuple[PreFlightCheckItem, ...]


@dataclass(frozen=True)
class SolverTelemetry:
    """Reproducibility and convergence telemetry recorded for every FEM solve."""

    solver_used: str
    element_type: str
    h8_formulation: str
    total_dofs: int
    free_dofs: int
    iterations: int
    relative_residual: float
    condition_estimate: float
    solve_time_ms: float
    engine_version: str


@dataclass(frozen=True)
class FemResultSummary:
    """Complete FEM study output summary referencing binary Float32 field artifacts."""

    job_id: str
    load_case_results: tuple[LoadCaseFemSummary, ...]
    fields_artifact_key: str
    mesh_id: str | None = None
    telemetry: SolverTelemetry | None = None


@dataclass(frozen=True)
class TopOptIterationEvent:
    """Lightweight per-iteration progress update streamed during optimization."""

    job_id: str
    iteration: int
    compliance: float
    volume_fraction: float
    max_density_change: float
    max_von_mises: float | None = None
    preview_artifact_key: str | None = None
    strain_energy: float | None = None
    remaining_mass_kg: float | None = None


@dataclass(frozen=True)
class WeightSavingsMetrics:
    """Mass comparison and percentage reduction between original and optimized designs."""

    original_mass_kg: float
    optimized_mass_kg: float
    mass_saved_kg: float
    original_mass_g: float
    optimized_mass_g: float
    mass_saved_g: float
    mass_reduction_percent: float

    def __post_init__(self) -> None:
        values = (
            self.original_mass_kg,
            self.optimized_mass_kg,
            self.mass_saved_kg,
            self.original_mass_g,
            self.optimized_mass_g,
            self.mass_saved_g,
            self.mass_reduction_percent,
        )
        if not all(math.isfinite(val) for val in values):
            raise DomainValidationError("Weight savings metrics must all be finite.")
        if self.original_mass_kg <= 0.0 or self.original_mass_g <= 0.0:
            raise DomainValidationError(
                "Original mass must be strictly positive.",
                details={"original_mass_kg": self.original_mass_kg},
            )
        if self.optimized_mass_kg < 0.0 or self.optimized_mass_g < 0.0:
            raise DomainValidationError(
                "Optimized mass must be non-negative.",
                details={"optimized_mass_kg": self.optimized_mass_kg},
            )

    @classmethod
    def from_volumes_and_material(
        cls,
        *,
        original_volume: float,
        optimized_volume: float,
        material: IsotropicMaterial,
    ) -> WeightSavingsMetrics:
        """Compute unit-consistent original, optimized, and saved mass in kg, g, and %."""
        if not math.isfinite(original_volume) or original_volume <= 0.0:
            raise DomainValidationError(
                "Original volume must be finite and strictly positive.",
                details={"original_volume": original_volume},
            )
        if not math.isfinite(optimized_volume) or optimized_volume < 0.0:
            raise DomainValidationError(
                "Optimized volume must be finite and non-negative.",
                details={"optimized_volume": optimized_volume},
            )

        kg_factor = 1000.0 if material.unit_system is UnitSystem.MM_N_MPA else 1.0
        original_mass_kg = original_volume * material.density * kg_factor
        optimized_mass_kg = optimized_volume * material.density * kg_factor
        mass_saved_kg = original_mass_kg - optimized_mass_kg

        original_mass_g = original_mass_kg * 1000.0
        optimized_mass_g = optimized_mass_kg * 1000.0
        mass_saved_g = mass_saved_kg * 1000.0
        mass_reduction_percent = (mass_saved_kg / original_mass_kg) * 100.0

        return cls(
            original_mass_kg=original_mass_kg,
            optimized_mass_kg=optimized_mass_kg,
            mass_saved_kg=mass_saved_kg,
            original_mass_g=original_mass_g,
            optimized_mass_g=optimized_mass_g,
            mass_saved_g=mass_saved_g,
            mass_reduction_percent=mass_reduction_percent,
        )


class RevalidationStatus(StrEnum):
    """Mandatory independent FEM re-validation status for optimized designs."""

    PENDING = "pending"
    VERIFIED = "verified"
    FAILED = "failed"


@dataclass(frozen=True)
class TopOptRevalidationSummary:
    """Outcome of mandatory FEM re-validation on a reconstructed TopOpt design."""

    status: RevalidationStatus
    max_von_mises: float
    max_displacement: float
    min_safety_factor: float
    equilibrium_status: str
    message: str


@dataclass(frozen=True)
class TopOptResultSummary:
    """Final topology optimization outcome and reconstructed geometry artifact keys."""

    job_id: str
    iterations_completed: int
    converged: bool
    final_compliance: float
    final_volume_fraction: float
    reconstructed_stl_key: str
    density_field_key: str
    weight_savings: WeightSavingsMetrics | None = None
    mesh_id: str | None = None
    history_artifact_key: str | None = None
    pnorm_stress_value: float | None = None
    true_peak_von_mises: float | None = None
    revalidation_status: RevalidationStatus = RevalidationStatus.PENDING
    revalidation: TopOptRevalidationSummary | None = None


@dataclass(frozen=True)
class ModeShapeSummary:
    """Summary of a single natural vibration mode from 3D modal analysis."""

    mode_index: int
    frequency_hz: float
    angular_frequency_rad_s: float
    participation_x: float
    participation_y: float
    participation_z: float
    max_displacement: float


@dataclass(frozen=True)
class ModalResultSummary:
    """Output summary of a 3D modal eigenvalue analysis."""

    mesh_id: str
    num_modes: int
    mass_formulation: str
    total_mass: float
    modes: tuple[ModeShapeSummary, ...]
    mode_fields_key: str
    solve_time_ms: float


@dataclass(frozen=True)
class BucklingModeSummary:
    """Summary of a single linear buckling instability mode."""

    mode_index: int
    load_factor: float
    is_positive_load: bool
    max_displacement: float


@dataclass(frozen=True)
class BucklingResultSummary:
    """Output summary of a 3D linear Euler buckling analysis."""

    mesh_id: str
    load_case_id: str
    num_modes: int
    critical_load_factor: float | None
    modes: tuple[BucklingModeSummary, ...]
    mode_fields_key: str
    solve_time_ms: float


@dataclass(frozen=True)
class FatigueBlockDamageSummary:
    """Cumulative Palmgren-Miner damage contribution for one cyclic block."""

    load_case_id: str
    cycles: float
    load_ratio_r: float
    max_damage: float
    min_life_cycles: float


@dataclass(frozen=True)
class FatigueResultSummary:
    """Summary of high-cycle Basquin S-N fatigue analysis and nodal field artifact."""

    job_id: str
    mean_stress_correction: str
    min_life_cycles: float
    min_log10_life: float
    min_safety_factor: float
    max_miner_damage: float
    is_infinite_life: bool
    effective_endurance_limit: float
    stress_unit: str
    assumptions: tuple[str, ...]
    block_damages: tuple[FatigueBlockDamageSummary, ...]
    fields_artifact_key: str


@dataclass(frozen=True)
class ParametricSampleResult:
    """Single evaluated design point in a parametric sweep / Pareto study."""

    sample_id: str
    label: str
    parameters: tuple[tuple[str, float | str], ...]
    mass_g: float
    compliance: float
    max_displacement: float
    max_von_mises: float
    min_safety_factor: float
    estimated_cost_usd: float | None
    is_pareto_optimal: bool = False


@dataclass(frozen=True)
class TornadoSensitivityItem:
    """One-at-a-time sensitivity swing for a Tornado diagram."""

    parameter: str
    low_label: str
    high_label: str
    baseline_output: float
    low_output: float
    high_output: float
    swing_abs: float
    swing_pct: float


@dataclass(frozen=True)
class ParametricSweepReport:
    """Complete parametric sweep, Tornado sensitivity ranking, and Pareto front."""

    output_metric: str
    displacement_unit: str
    stress_unit: str
    samples: tuple[ParametricSampleResult, ...]
    tornado_items: tuple[TornadoSensitivityItem, ...]
    pareto_front_ids: tuple[str, ...]
    solve_time_ms: float
