"""Pydantic schemas for FEM study submissions and post-processed result summaries."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from topo_logic.domain.boundary import (
    BoundaryRegion,
    BoundingBoxSelector,
    CadFaceTagSelector,
    DesignZone,
    DesignZoneType,
    ForceLoad,
    GravityLoad,
    LoadCase,
    LoadCombination,
    LoadDefinition,
    LocalCoordinateFrame,
    PlaneSelector,
    PointProximitySelector,
    PressureLoad,
    RegionSelector,
    SupportBC,
    SupportType,
    SurfacePatchSelector,
    TorqueLoad,
    TriangleSetSelector,
)
from topo_logic.domain.exceptions import DomainValidationError, ResourceNotFoundError
from topo_logic.domain.geometry import ElementType, MeshQuality
from topo_logic.domain.materials import (
    MATERIAL_PRESETS_MM,
    FdmOrthotropyConfig,
    InfillPattern,
    IsotropicMaterial,
    LayerOrientation,
    MaterialProvenance,
)
from topo_logic.domain.results import (
    BucklingModeSummary,
    BucklingResultSummary,
    ConvergenceLevelResult,
    DiagnosticSeverity,
    EquilibriumCheck,
    EquilibriumStatus,
    FatigueBlockDamageSummary,
    FatigueResultSummary,
    FemResultSummary,
    FieldStats,
    LoadCaseFemSummary,
    LoadCaseReactionsReport,
    MeshConvergenceReport,
    ModalResultSummary,
    ModeShapeSummary,
    ParametricSampleResult,
    ParametricSweepReport,
    PreFlightCheckItem,
    PreFlightReport,
    ReactionSetSummary,
    RevalidationStatus,
    SolverTelemetry,
    StaticEquilibriumReport,
    SupportReactionSummary,
    TopOptIterationEvent,
    TopOptResultSummary,
    TopOptRevalidationSummary,
    TornadoSensitivityItem,
    WeightSavingsMetrics,
)
from topo_logic.domain.study import (
    BandAxis,
    BucklingStudyConfig,
    FatigueLoadBlock,
    FatigueStudyConfig,
    FemStudyConfig,
    FilterKind,
    H8Formulation,
    ManufacturingConstraintsConfig,
    MeanStressCorrection,
    ModalStudyConfig,
    OptimizerKind,
    RegionMaterialAssignment,
    SectionBandConfig,
    SolverKind,
    StressConstraintConfig,
    TopOptStudyConfig,
)
from topo_logic.domain.units import UnitSystem
from topo_logic.interfaces.api.schemas.meshes import LocalRefinementZoneRequest


class TriangleSetSelectorSchema(BaseModel):
    kind: Literal["triangle_set"] = "triangle_set"
    triangle_indices: list[int] = Field(min_length=1)


class PlaneSelectorSchema(BaseModel):
    kind: Literal["plane"] = "plane"
    point: tuple[float, float, float]
    normal: tuple[float, float, float]
    tolerance: float = Field(gt=0.0)


class BoundingBoxSelectorSchema(BaseModel):
    kind: Literal["bounding_box"] = "bounding_box"
    min_corner: tuple[float, float, float]
    max_corner: tuple[float, float, float]


class CadFaceTagSelectorSchema(BaseModel):
    kind: Literal["cad_face_tag"] = "cad_face_tag"
    face_tags: list[str] = Field(min_length=1)


class SurfacePatchSelectorSchema(BaseModel):
    kind: Literal["surface_patch"] = "surface_patch"
    sample_points: list[tuple[float, float, float]] = Field(min_length=1)
    sample_normals: list[tuple[float, float, float]] = Field(min_length=1)
    search_radius: float = Field(gt=0.0)


class PointProximitySelectorSchema(BaseModel):
    kind: Literal["point_proximity"] = "point_proximity"
    points: list[tuple[float, float, float]] = Field(min_length=1)
    radius: float = Field(gt=0.0)


class LocalCoordinateFrameSchema(BaseModel):
    origin: tuple[float, float, float] = (0.0, 0.0, 0.0)
    x_axis: tuple[float, float, float] = (1.0, 0.0, 0.0)
    y_axis: tuple[float, float, float] = (0.0, 1.0, 0.0)

    def to_domain(self) -> LocalCoordinateFrame:
        return LocalCoordinateFrame(
            origin=self.origin,
            x_axis=self.x_axis,
            y_axis=self.y_axis,
        )


RegionSelectorSchema = Annotated[
    TriangleSetSelectorSchema
    | PlaneSelectorSchema
    | BoundingBoxSelectorSchema
    | CadFaceTagSelectorSchema
    | SurfacePatchSelectorSchema
    | PointProximitySelectorSchema,
    Field(discriminator="kind"),
]


class BoundaryRegionSchema(BaseModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    selector: RegionSelectorSchema

    def to_domain(self) -> BoundaryRegion:
        sel: RegionSelector
        if isinstance(self.selector, TriangleSetSelectorSchema):
            sel = TriangleSetSelector(tuple(self.selector.triangle_indices))
        elif isinstance(self.selector, PlaneSelectorSchema):
            sel = PlaneSelector(
                point=self.selector.point,
                normal=self.selector.normal,
                tolerance=self.selector.tolerance,
            )
        elif isinstance(self.selector, BoundingBoxSelectorSchema):
            sel = BoundingBoxSelector(
                min_corner=self.selector.min_corner,
                max_corner=self.selector.max_corner,
            )
        elif isinstance(self.selector, SurfacePatchSelectorSchema):
            sel = SurfacePatchSelector(
                sample_points=tuple(self.selector.sample_points),
                sample_normals=tuple(self.selector.sample_normals),
                search_radius=self.selector.search_radius,
            )
        elif isinstance(self.selector, PointProximitySelectorSchema):
            sel = PointProximitySelector(
                points=tuple(self.selector.points),
                radius=self.selector.radius,
            )
        else:
            sel = CadFaceTagSelector(tuple(self.selector.face_tags))
        return BoundaryRegion(id=self.id, name=self.name, selector=sel)


class SupportBCSchema(BaseModel):
    region_id: str = Field(min_length=1)
    support_type: SupportType = SupportType.FIXED
    restrained_dofs: tuple[bool, bool, bool] = (True, True, True)
    prescribed_displacement: tuple[float, float, float] = (0.0, 0.0, 0.0)
    support_set_name: str | None = None
    local_frame: LocalCoordinateFrameSchema | None = None
    normal_axis: tuple[float, float, float] | None = None

    def to_domain(self) -> SupportBC:
        return SupportBC(
            region_id=self.region_id,
            support_type=self.support_type,
            restrained_dofs=self.restrained_dofs,
            prescribed_displacement=self.prescribed_displacement,
            support_set_name=self.support_set_name,
            local_frame=self.local_frame.to_domain() if self.local_frame is not None else None,
            normal_axis=self.normal_axis,
        )


class ForceLoadSchema(BaseModel):
    kind: Literal["force"] = "force"
    region_id: str = Field(min_length=1)
    force_vector: tuple[float, float, float]


class PressureLoadSchema(BaseModel):
    kind: Literal["pressure"] = "pressure"
    region_id: str = Field(min_length=1)
    magnitude: float


class TorqueLoadSchema(BaseModel):
    kind: Literal["torque"] = "torque"
    region_id: str = Field(min_length=1)
    torque_magnitude: float
    axis: tuple[float, float, float] | None = None
    origin: tuple[float, float, float] | None = None


class GravityLoadSchema(BaseModel):
    kind: Literal["gravity"] = "gravity"
    acceleration_vector: tuple[float, float, float]


class LoadCombinationSchema(BaseModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    factors: list[tuple[str, float]] = Field(min_length=1)

    def to_domain(self) -> LoadCombination:
        return LoadCombination(
            id=self.id,
            name=self.name,
            factors=tuple(self.factors),
        )


LoadDefinitionSchema = Annotated[
    ForceLoadSchema | PressureLoadSchema | TorqueLoadSchema | GravityLoadSchema,
    Field(discriminator="kind"),
]


class LoadCaseSchema(BaseModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    loads: list[LoadDefinitionSchema] = Field(min_length=1)
    weight: float = Field(default=1.0, gt=0.0)

    def to_domain(self) -> LoadCase:
        domain_loads: list[LoadDefinition] = []
        for load in self.loads:
            if isinstance(load, ForceLoadSchema):
                domain_loads.append(
                    ForceLoad(region_id=load.region_id, force_vector=load.force_vector)
                )
            elif isinstance(load, PressureLoadSchema):
                domain_loads.append(
                    PressureLoad(region_id=load.region_id, magnitude=load.magnitude)
                )
            elif isinstance(load, GravityLoadSchema):
                domain_loads.append(GravityLoad(acceleration_vector=load.acceleration_vector))
            else:
                domain_loads.append(
                    TorqueLoad(
                        region_id=load.region_id,
                        torque_magnitude=load.torque_magnitude,
                        axis=load.axis,
                        origin=load.origin,
                    )
                )
        return LoadCase(
            id=self.id,
            name=self.name,
            loads=tuple(domain_loads),
            weight=self.weight,
        )


class FdmOrthotropySchema(BaseModel):
    enabled: bool = False
    layer_axis: LayerOrientation = LayerOrientation.Z
    e_interlayer_ratio: float = Field(default=0.65, ge=0.1, le=1.0)
    g_interlayer_ratio: float = Field(default=0.55, ge=0.1, le=1.0)
    yield_interlayer_ratio: float = Field(default=0.50, ge=0.1, le=1.0)

    def to_domain(self) -> FdmOrthotropyConfig:
        return FdmOrthotropyConfig(
            enabled=self.enabled,
            layer_axis=self.layer_axis,
            e_interlayer_ratio=self.e_interlayer_ratio,
            g_interlayer_ratio=self.g_interlayer_ratio,
            yield_interlayer_ratio=self.yield_interlayer_ratio,
        )


class MaterialInputSchema(BaseModel):
    """Select an engineering preset by ID or supply custom isotropic/orthotropic constants."""

    preset_id: str | None = None
    name: str | None = None
    youngs_modulus: float | None = Field(default=None, gt=0.0)
    poissons_ratio: float | None = Field(default=None, ge=0.0, lt=0.5)
    yield_strength: float | None = Field(default=None, gt=0.0)
    density: float | None = Field(default=None, gt=0.0)
    relative_density: float = Field(default=1.0, ge=0.05, le=1.0)
    shell_fraction: float = Field(default=0.0, ge=0.0, le=1.0)
    infill_pattern: InfillPattern = InfillPattern.GYROID
    provenance: MaterialProvenance = MaterialProvenance.CATALOG
    cost_per_kg: float | None = Field(default=None, gt=0.0)
    fatigue_endurance_limit: float | None = Field(default=None, gt=0.0)
    fatigue_basquin_slope: float | None = Field(default=None, lt=0.0)
    orthotropy: FdmOrthotropySchema | None = None

    def to_domain(self, unit_system: UnitSystem) -> IsotropicMaterial:
        ortho = self.orthotropy.to_domain() if self.orthotropy is not None else None
        if self.preset_id is not None:
            preset = MATERIAL_PRESETS_MM.get(self.preset_id)
            if preset is None:
                raise ResourceNotFoundError(
                    f"Material preset '{self.preset_id}' was not found.",
                    details={"preset_id": self.preset_id},
                )
            base = preset.to_unit_system(unit_system)
            if ortho is not None:
                base = IsotropicMaterial(
                    name=base.name,
                    youngs_modulus=base.youngs_modulus,
                    poissons_ratio=base.poissons_ratio,
                    yield_strength=base.yield_strength,
                    density=base.density,
                    unit_system=base.unit_system,
                    provenance=base.provenance,
                    cost_per_kg=base.cost_per_kg,
                    fatigue_endurance_limit=base.fatigue_endurance_limit,
                    fatigue_basquin_slope=base.fatigue_basquin_slope,
                    orthotropy=ortho,
                )
            return base.with_infill(
                self.relative_density,
                self.infill_pattern,
                shell_fraction=self.shell_fraction,
            )

        if (
            self.name is None
            or self.youngs_modulus is None
            or self.poissons_ratio is None
            or self.yield_strength is None
            or self.density is None
        ):
            raise DomainValidationError(
                "Custom material requires name, youngs_modulus, poissons_ratio, "
                "yield_strength, and density when preset_id is omitted."
            )
        return IsotropicMaterial(
            name=self.name,
            youngs_modulus=self.youngs_modulus,
            poissons_ratio=self.poissons_ratio,
            yield_strength=self.yield_strength,
            density=self.density,
            unit_system=unit_system,
            provenance=self.provenance,
            cost_per_kg=self.cost_per_kg,
            fatigue_endurance_limit=self.fatigue_endurance_limit,
            fatigue_basquin_slope=self.fatigue_basquin_slope,
            orthotropy=ortho,
        ).with_infill(
            self.relative_density,
            self.infill_pattern,
            shell_fraction=self.shell_fraction,
        )


class RegionMaterialAssignmentSchema(BaseModel):
    region_id: str = Field(min_length=1)
    material: MaterialInputSchema

    def to_domain(self, unit_system: UnitSystem) -> RegionMaterialAssignment:
        return RegionMaterialAssignment(
            region_id=self.region_id,
            material=self.material.to_domain(unit_system),
        )


class SectionBandSchema(BaseModel):
    axis: BandAxis = BandAxis.Z
    plane1_coord: float
    plane2_coord: float
    fix_lower_cap: bool = True
    rigid_lower_cap: bool = False
    rigid_upper_cap: bool = True
    protect_outside_in_topopt: bool = True
    rigid_stiffness_factor: float = Field(default=500.0, ge=1.0, le=1e5)

    def to_domain(self) -> SectionBandConfig:
        return SectionBandConfig(
            axis=self.axis,
            plane1_coord=self.plane1_coord,
            plane2_coord=self.plane2_coord,
            fix_lower_cap=self.fix_lower_cap,
            rigid_lower_cap=self.rigid_lower_cap,
            rigid_upper_cap=self.rigid_upper_cap,
            protect_outside_in_topopt=self.protect_outside_in_topopt,
            rigid_stiffness_factor=self.rigid_stiffness_factor,
        )


class FemStudyCreateRequest(BaseModel):
    """Request payload to submit a multi-loadcase 3D linear static FEM job."""

    geometry_id: str = Field(min_length=1)
    mesh_id: str = Field(min_length=1)
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    material: MaterialInputSchema
    regions: list[BoundaryRegionSchema] = Field(min_length=1)
    supports: list[SupportBCSchema] = Field(default_factory=list)
    load_cases: list[LoadCaseSchema] = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    section_band: SectionBandSchema | None = None
    soft_springs: bool = False
    h8_formulation: H8Formulation = H8Formulation.B_BAR
    region_materials: list[RegionMaterialAssignmentSchema] = Field(default_factory=list)
    load_combinations: list[LoadCombinationSchema] = Field(default_factory=list)

    def to_domain(self) -> FemStudyConfig:
        return FemStudyConfig(
            geometry_id=self.geometry_id,
            material=self.material.to_domain(self.unit_system),
            regions=tuple(r.to_domain() for r in self.regions),
            supports=tuple(s.to_domain() for s in self.supports),
            load_cases=tuple(lc.to_domain() for lc in self.load_cases),
            element_type=self.element_type,
            solver_kind=self.solver_kind,
            section_band=self.section_band.to_domain() if self.section_band is not None else None,
            soft_springs=self.soft_springs,
            h8_formulation=self.h8_formulation,
            region_materials=tuple(rm.to_domain(self.unit_system) for rm in self.region_materials),
            load_combinations=tuple(c.to_domain() for c in self.load_combinations),
        )


class EquilibriumCheckResponse(BaseModel):
    force_residual_norm: float
    applied_force_norm: float
    relative_force_error: float
    moment_residual_norm: float
    is_balanced: bool

    @classmethod
    def from_domain(cls, eq: EquilibriumCheck) -> EquilibriumCheckResponse:
        return cls(
            force_residual_norm=eq.force_residual_norm,
            applied_force_norm=eq.applied_force_norm,
            relative_force_error=eq.relative_force_error,
            moment_residual_norm=eq.moment_residual_norm,
            is_balanced=eq.is_balanced,
        )


class FieldStatsResponse(BaseModel):
    min_value: float
    max_value: float
    mean_value: float
    unit: str

    @classmethod
    def from_domain(cls, stats: FieldStats) -> FieldStatsResponse:
        return cls(
            min_value=stats.min_value,
            max_value=stats.max_value,
            mean_value=stats.mean_value,
            unit=stats.unit,
        )


class SupportReactionResponse(BaseModel):
    region_id: str
    support_name: str
    support_set_name: str | None = None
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

    @classmethod
    def from_domain(cls, s: SupportReactionSummary) -> SupportReactionResponse:
        return cls(
            region_id=s.region_id,
            support_name=s.support_name,
            support_set_name=s.support_set_name,
            support_type=s.support_type,
            node_count=s.node_count,
            centroid=s.centroid,
            force_global=s.force_global,
            moment_global=s.moment_global,
            moment_about_centroid=s.moment_about_centroid,
            force_magnitude=s.force_magnitude,
            moment_magnitude=s.moment_magnitude,
            force_local=s.force_local,
            moment_local=s.moment_local,
        )


class ReactionSetResponse(BaseModel):
    set_name: str
    support_count: int
    centroid: tuple[float, float, float]
    force_global: tuple[float, float, float]
    moment_global: tuple[float, float, float]
    force_magnitude: float
    moment_magnitude: float

    @classmethod
    def from_domain(cls, st: ReactionSetSummary) -> ReactionSetResponse:
        return cls(
            set_name=st.set_name,
            support_count=st.support_count,
            centroid=st.centroid,
            force_global=st.force_global,
            moment_global=st.moment_global,
            force_magnitude=st.force_magnitude,
            moment_magnitude=st.moment_magnitude,
        )


class StaticEquilibriumReportResponse(BaseModel):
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
    diagnostics: list[str]

    @classmethod
    def from_domain(cls, eq: StaticEquilibriumReport) -> StaticEquilibriumReportResponse:
        return cls(
            reference_origin=eq.reference_origin,
            external_force_sum=eq.external_force_sum,
            reaction_force_sum=eq.reaction_force_sum,
            force_residual=eq.force_residual,
            force_residual_norm=eq.force_residual_norm,
            relative_force_error=eq.relative_force_error,
            external_moment_sum=eq.external_moment_sum,
            reaction_moment_sum=eq.reaction_moment_sum,
            moment_residual=eq.moment_residual,
            moment_residual_norm=eq.moment_residual_norm,
            relative_moment_error=eq.relative_moment_error,
            force_tolerance=eq.force_tolerance,
            moment_tolerance=eq.moment_tolerance,
            status=eq.status,
            diagnostics=list(eq.diagnostics),
        )


class LoadCaseReactionsResponse(BaseModel):
    load_case_id: str
    force_unit: str
    moment_unit: str
    supports: list[SupportReactionResponse]
    support_sets: list[ReactionSetResponse]
    total_reaction_force: tuple[float, float, float]
    total_reaction_moment: tuple[float, float, float]
    total_force_magnitude: float
    total_moment_magnitude: float
    equilibrium: StaticEquilibriumReportResponse

    @classmethod
    def from_domain(cls, rxn: LoadCaseReactionsReport) -> LoadCaseReactionsResponse:
        return cls(
            load_case_id=rxn.load_case_id,
            force_unit=rxn.force_unit,
            moment_unit=rxn.moment_unit,
            supports=[SupportReactionResponse.from_domain(s) for s in rxn.supports],
            support_sets=[ReactionSetResponse.from_domain(st) for st in rxn.support_sets],
            total_reaction_force=rxn.total_reaction_force,
            total_reaction_moment=rxn.total_reaction_moment,
            total_force_magnitude=rxn.total_force_magnitude,
            total_moment_magnitude=rxn.total_moment_magnitude,
            equilibrium=StaticEquilibriumReportResponse.from_domain(rxn.equilibrium),
        )


class PathPlotRequest(BaseModel):
    field: str = "von_mises"
    point_a: tuple[float, float, float]
    point_b: tuple[float, float, float]
    n_samples: int = Field(default=40, ge=2, le=200)


class PathPlotPointResponse(BaseModel):
    distance: float
    position: tuple[float, float, float]
    value: float


class PathPlotResponse(BaseModel):
    load_case_id: str
    field: str
    unit: str
    points: list[PathPlotPointResponse]


class FieldHistogramResponse(BaseModel):
    load_case_id: str
    field: str
    unit: str
    bins: list[dict[str, float | int]]


class LoadCaseFemSummaryResponse(BaseModel):
    load_case_id: str
    compliance: float
    displacement_stats: FieldStatsResponse
    von_mises_stats: FieldStatsResponse
    min_safety_factor: float
    equilibrium: EquilibriumCheckResponse
    reactions: LoadCaseReactionsResponse | None = None

    @classmethod
    def from_domain(cls, lc: LoadCaseFemSummary) -> LoadCaseFemSummaryResponse:
        return cls(
            load_case_id=lc.load_case_id,
            compliance=lc.compliance,
            displacement_stats=FieldStatsResponse.from_domain(lc.displacement_stats),
            von_mises_stats=FieldStatsResponse.from_domain(lc.von_mises_stats),
            min_safety_factor=lc.min_safety_factor,
            equilibrium=EquilibriumCheckResponse.from_domain(lc.equilibrium),
            reactions=(
                LoadCaseReactionsResponse.from_domain(lc.reactions)
                if lc.reactions is not None
                else None
            ),
        )


class SolverTelemetryResponse(BaseModel):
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

    @classmethod
    def from_domain(cls, tel: SolverTelemetry) -> SolverTelemetryResponse:
        return cls(
            solver_used=tel.solver_used,
            element_type=tel.element_type,
            h8_formulation=tel.h8_formulation,
            total_dofs=tel.total_dofs,
            free_dofs=tel.free_dofs,
            iterations=tel.iterations,
            relative_residual=tel.relative_residual,
            condition_estimate=tel.condition_estimate,
            solve_time_ms=tel.solve_time_ms,
            engine_version=tel.engine_version,
        )


class PreFlightCheckItemResponse(BaseModel):
    code: str
    severity: DiagnosticSeverity
    title: str
    message: str

    @classmethod
    def from_domain(cls, item: PreFlightCheckItem) -> PreFlightCheckItemResponse:
        return cls(
            code=item.code,
            severity=item.severity,
            title=item.title,
            message=item.message,
        )


class PreFlightReportResponse(BaseModel):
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
    checks: list[PreFlightCheckItemResponse]

    @classmethod
    def from_domain(cls, report: PreFlightReport) -> PreFlightReportResponse:
        return cls(
            is_ready=report.is_ready,
            element_type=report.element_type,
            node_count=report.node_count,
            element_count=report.element_count,
            total_dofs=report.total_dofs,
            free_dofs=report.free_dofs,
            fixed_dofs=report.fixed_dofs,
            connected_components=report.connected_components,
            unrestrained_rigid_modes=report.unrestrained_rigid_modes,
            min_scaled_jacobian=report.min_scaled_jacobian,
            max_aspect_ratio=report.max_aspect_ratio,
            estimated_memory_mb=report.estimated_memory_mb,
            recommended_solver=report.recommended_solver,
            checks=[PreFlightCheckItemResponse.from_domain(c) for c in report.checks],
        )


class FemResultSummaryResponse(BaseModel):
    job_id: str
    mesh_id: str | None = None
    load_case_results: list[LoadCaseFemSummaryResponse]
    telemetry: SolverTelemetryResponse | None = None

    @classmethod
    def from_domain(cls, summary: FemResultSummary) -> FemResultSummaryResponse:
        return cls(
            job_id=summary.job_id,
            mesh_id=summary.mesh_id,
            load_case_results=[
                LoadCaseFemSummaryResponse.from_domain(item) for item in summary.load_case_results
            ],
            telemetry=(
                SolverTelemetryResponse.from_domain(summary.telemetry)
                if summary.telemetry is not None
                else None
            ),
        )


class DesignZoneSchema(BaseModel):
    region_id: str = Field(min_length=1)
    zone_type: DesignZoneType

    def to_domain(self) -> DesignZone:
        return DesignZone(region_id=self.region_id, zone_type=self.zone_type)


class StressConstraintSchema(BaseModel):
    enabled: bool = False
    max_von_mises: float | None = Field(default=None, gt=0.0)
    p_norm_exponent: float = Field(default=8.0, ge=2.0)
    use_adaptive_scaling: bool = True

    def to_domain(self) -> StressConstraintConfig:
        return StressConstraintConfig(
            enabled=self.enabled,
            max_von_mises=self.max_von_mises,
            p_norm_exponent=self.p_norm_exponent,
            use_adaptive_scaling=self.use_adaptive_scaling,
        )


class ManufacturingConstraintsRequest(BaseModel):
    symmetry_planes: list[BandAxis] = Field(default_factory=list)
    min_member_thickness_ratio: float | None = Field(default=None, ge=1.5)
    overhang_enabled: bool = False
    build_axis: BandAxis = BandAxis.Z
    build_direction_sign: Literal[-1, 1] = 1
    max_overhang_angle_deg: float = Field(default=45.0, ge=15.0, le=75.0)
    draw_direction_enabled: bool = False
    draw_axis: BandAxis = BandAxis.Z
    draw_direction_sign: Literal[-1, 1] = 1

    def to_domain(self) -> ManufacturingConstraintsConfig:
        return ManufacturingConstraintsConfig(
            symmetry_planes=tuple(self.symmetry_planes),
            min_member_thickness_ratio=self.min_member_thickness_ratio,
            overhang_enabled=self.overhang_enabled,
            build_axis=self.build_axis,
            build_direction_sign=self.build_direction_sign,
            max_overhang_angle_deg=self.max_overhang_angle_deg,
            draw_direction_enabled=self.draw_direction_enabled,
            draw_axis=self.draw_axis,
            draw_direction_sign=self.draw_direction_sign,
        )


class TopOptStudyCreateRequest(BaseModel):
    """Request payload to submit a 3D SIMP Topology Optimization job."""

    geometry_id: str = Field(min_length=1)
    mesh_id: str = Field(min_length=1)
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    material: MaterialInputSchema
    regions: list[BoundaryRegionSchema] = Field(min_length=1)
    supports: list[SupportBCSchema] = Field(default_factory=list)
    load_cases: list[LoadCaseSchema] = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    section_band: SectionBandSchema | None = None
    soft_springs: bool = False

    target_volume_fraction: float = Field(ge=0.05, le=0.95)
    penalty: float = Field(default=3.0, ge=1.0)
    e_min_ratio: float = Field(default=1e-9, gt=0.0, lt=1e-3)
    filter_kind: FilterKind = FilterKind.CONE_DENSITY
    filter_radius_ratio: float = Field(default=1.5, ge=1.5)
    optimizer_kind: OptimizerKind = OptimizerKind.OC
    move_limit: float = Field(default=0.2, gt=0.0, le=0.5)
    max_iterations: int = Field(default=80, ge=1)
    convergence_tol: float = Field(default=0.01, gt=0.0)
    use_continuation: bool = True
    stress_constraint: StressConstraintSchema = Field(default_factory=StressConstraintSchema)
    design_zones: list[DesignZoneSchema] = Field(default_factory=list)
    preserve_boundary_regions: bool = False
    manufacturing_constraints: ManufacturingConstraintsRequest = Field(
        default_factory=ManufacturingConstraintsRequest
    )

    def to_domain(self) -> TopOptStudyConfig:
        fem_config = FemStudyConfig(
            geometry_id=self.geometry_id,
            material=self.material.to_domain(self.unit_system),
            regions=tuple(r.to_domain() for r in self.regions),
            supports=tuple(s.to_domain() for s in self.supports),
            load_cases=tuple(lc.to_domain() for lc in self.load_cases),
            element_type=self.element_type,
            solver_kind=self.solver_kind,
            section_band=self.section_band.to_domain() if self.section_band is not None else None,
            soft_springs=self.soft_springs,
        )
        return TopOptStudyConfig(
            fem_config=fem_config,
            target_volume_fraction=self.target_volume_fraction,
            penalty=self.penalty,
            e_min_ratio=self.e_min_ratio,
            filter_kind=self.filter_kind,
            filter_radius_ratio=self.filter_radius_ratio,
            optimizer_kind=self.optimizer_kind,
            move_limit=self.move_limit,
            max_iterations=self.max_iterations,
            convergence_tol=self.convergence_tol,
            use_continuation=self.use_continuation,
            stress_constraint=self.stress_constraint.to_domain(),
            design_zones=tuple(z.to_domain() for z in self.design_zones),
            preserve_boundary_regions=self.preserve_boundary_regions,
            manufacturing_constraints=self.manufacturing_constraints.to_domain(),
        )


class WeightSavingsResponse(BaseModel):
    original_mass_kg: float
    optimized_mass_kg: float
    mass_saved_kg: float
    original_mass_g: float
    optimized_mass_g: float
    mass_saved_g: float
    mass_reduction_percent: float

    @classmethod
    def from_domain(cls, metrics: WeightSavingsMetrics) -> WeightSavingsResponse:
        return cls(
            original_mass_kg=metrics.original_mass_kg,
            optimized_mass_kg=metrics.optimized_mass_kg,
            mass_saved_kg=metrics.mass_saved_kg,
            original_mass_g=metrics.original_mass_g,
            optimized_mass_g=metrics.optimized_mass_g,
            mass_saved_g=metrics.mass_saved_g,
            mass_reduction_percent=metrics.mass_reduction_percent,
        )


class TopOptRevalidationResponse(BaseModel):
    status: RevalidationStatus
    max_von_mises: float
    max_displacement: float
    min_safety_factor: float
    equilibrium_status: str
    message: str

    @classmethod
    def from_domain(cls, r: TopOptRevalidationSummary) -> TopOptRevalidationResponse:
        return cls(
            status=r.status,
            max_von_mises=r.max_von_mises,
            max_displacement=r.max_displacement,
            min_safety_factor=r.min_safety_factor,
            equilibrium_status=r.equilibrium_status,
            message=r.message,
        )


class TopOptResultSummaryResponse(BaseModel):
    job_id: str
    mesh_id: str | None = None
    iterations_completed: int
    converged: bool
    final_compliance: float
    final_volume_fraction: float
    weight_savings: WeightSavingsResponse | None = None
    pnorm_stress_value: float | None = None
    true_peak_von_mises: float | None = None
    revalidation_status: RevalidationStatus = RevalidationStatus.PENDING
    revalidation: TopOptRevalidationResponse | None = None

    @classmethod
    def from_domain(cls, summary: TopOptResultSummary) -> TopOptResultSummaryResponse:
        return cls(
            job_id=summary.job_id,
            mesh_id=summary.mesh_id,
            iterations_completed=summary.iterations_completed,
            converged=summary.converged,
            final_compliance=summary.final_compliance,
            final_volume_fraction=summary.final_volume_fraction,
            weight_savings=(
                WeightSavingsResponse.from_domain(summary.weight_savings)
                if summary.weight_savings is not None
                else None
            ),
            pnorm_stress_value=summary.pnorm_stress_value,
            true_peak_von_mises=summary.true_peak_von_mises,
            revalidation_status=summary.revalidation_status,
            revalidation=(
                TopOptRevalidationResponse.from_domain(summary.revalidation)
                if summary.revalidation is not None
                else None
            ),
        )


class TopOptIterationPointResponse(BaseModel):
    iteration: int
    compliance: float
    volume_fraction: float
    max_density_change: float
    max_von_mises: float | None = None
    strain_energy: float | None = None
    remaining_mass_kg: float | None = None

    @classmethod
    def from_domain(cls, event: TopOptIterationEvent) -> TopOptIterationPointResponse:
        return cls(
            iteration=event.iteration,
            compliance=event.compliance,
            volume_fraction=event.volume_fraction,
            max_density_change=event.max_density_change,
            max_von_mises=event.max_von_mises,
            strain_energy=event.strain_energy,
            remaining_mass_kg=event.remaining_mass_kg,
        )


class TopOptHistoryResponse(BaseModel):
    job_id: str
    points: list[TopOptIterationPointResponse]


class MeshConvergenceRequest(BaseModel):
    """Request payload to run a multi-level mesh convergence study."""

    geometry_id: str = Field(min_length=1)
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    material: MaterialInputSchema
    regions: list[BoundaryRegionSchema] = Field(min_length=1)
    supports: list[SupportBCSchema] = Field(default_factory=list)
    load_cases: list[LoadCaseSchema] = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    section_band: SectionBandSchema | None = None
    soft_springs: bool = False
    h8_formulation: H8Formulation = H8Formulation.B_BAR
    qualities: list[MeshQuality] = Field(
        default_factory=lambda: [MeshQuality.COARSE, MeshQuality.MEDIUM, MeshQuality.FINE],
        min_length=2,
    )
    refinement_zones: list[LocalRefinementZoneRequest] = Field(default_factory=list)

    def to_domain(self) -> FemStudyConfig:
        return FemStudyConfig(
            geometry_id=self.geometry_id,
            material=self.material.to_domain(self.unit_system),
            regions=tuple(r.to_domain() for r in self.regions),
            supports=tuple(s.to_domain() for s in self.supports),
            load_cases=tuple(lc.to_domain() for lc in self.load_cases),
            element_type=self.element_type,
            solver_kind=self.solver_kind,
            section_band=self.section_band.to_domain() if self.section_band is not None else None,
            soft_springs=self.soft_springs,
            h8_formulation=self.h8_formulation,
        )


class ConvergenceLevelResponse(BaseModel):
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

    @classmethod
    def from_domain(cls, lvl: ConvergenceLevelResult) -> ConvergenceLevelResponse:
        return cls(
            quality=lvl.quality,
            mesh_id=lvl.mesh_id,
            element_type=lvl.element_type,
            target_element_size=lvl.target_element_size,
            node_count=lvl.node_count,
            element_count=lvl.element_count,
            dof_count=lvl.dof_count,
            max_displacement=lvl.max_displacement,
            max_von_mises=lvl.max_von_mises,
            strain_energy=lvl.strain_energy,
            disp_rel_change_percent=lvl.disp_rel_change_percent,
            stress_rel_change_percent=lvl.stress_rel_change_percent,
            energy_rel_change_percent=lvl.energy_rel_change_percent,
            solve_time_ms=lvl.solve_time_ms,
        )


class MeshConvergenceReportResponse(BaseModel):
    geometry_id: str
    element_type: ElementType
    load_case_id: str
    displacement_unit: str
    stress_unit: str
    levels: list[ConvergenceLevelResponse]
    displacement_converged: bool
    energy_converged: bool
    stress_converged: bool
    singularity_suspected: bool
    summary_message: str

    @classmethod
    def from_domain(cls, report: MeshConvergenceReport) -> MeshConvergenceReportResponse:
        return cls(
            geometry_id=report.geometry_id,
            element_type=report.element_type,
            load_case_id=report.load_case_id,
            displacement_unit=report.displacement_unit,
            stress_unit=report.stress_unit,
            levels=[ConvergenceLevelResponse.from_domain(lvl) for lvl in report.levels],
            displacement_converged=report.displacement_converged,
            energy_converged=report.energy_converged,
            stress_converged=report.stress_converged,
            singularity_suspected=report.singularity_suspected,
            summary_message=report.summary_message,
        )


class ModalStudyRequest(BaseModel):
    """Request payload for synchronous 3D natural frequency (modal) analysis."""

    geometry_id: str = Field(min_length=1)
    mesh_id: str = Field(min_length=1)
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    material: MaterialInputSchema
    regions: list[BoundaryRegionSchema] = Field(min_length=1)
    supports: list[SupportBCSchema] = Field(default_factory=list)
    load_cases: list[LoadCaseSchema] = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    section_band: SectionBandSchema | None = None
    soft_springs: bool = False
    h8_formulation: H8Formulation = H8Formulation.B_BAR
    num_modes: int = Field(default=6, ge=1, le=20)
    mass_formulation: Literal["lumped", "consistent"] = "lumped"

    def to_domain(self) -> ModalStudyConfig:
        fem_config = FemStudyConfig(
            geometry_id=self.geometry_id,
            material=self.material.to_domain(self.unit_system),
            regions=tuple(r.to_domain() for r in self.regions),
            supports=tuple(s.to_domain() for s in self.supports),
            load_cases=tuple(lc.to_domain() for lc in self.load_cases),
            element_type=self.element_type,
            solver_kind=self.solver_kind,
            section_band=self.section_band.to_domain() if self.section_band is not None else None,
            soft_springs=self.soft_springs,
            h8_formulation=self.h8_formulation,
        )
        return ModalStudyConfig(
            fem_config=fem_config,
            num_modes=self.num_modes,
            mass_formulation=self.mass_formulation,
        )


class ModeShapeSummaryResponse(BaseModel):
    mode_index: int
    frequency_hz: float
    angular_frequency_rad_s: float
    participation_x: float
    participation_y: float
    participation_z: float
    max_displacement: float

    @classmethod
    def from_domain(cls, m: ModeShapeSummary) -> ModeShapeSummaryResponse:
        return cls(
            mode_index=m.mode_index,
            frequency_hz=m.frequency_hz,
            angular_frequency_rad_s=m.angular_frequency_rad_s,
            participation_x=m.participation_x,
            participation_y=m.participation_y,
            participation_z=m.participation_z,
            max_displacement=m.max_displacement,
        )


class ModalResultSummaryResponse(BaseModel):
    mesh_id: str
    num_modes: int
    mass_formulation: str
    total_mass: float
    modes: list[ModeShapeSummaryResponse]
    mode_fields_key: str
    solve_time_ms: float

    @classmethod
    def from_domain(cls, r: ModalResultSummary) -> ModalResultSummaryResponse:
        return cls(
            mesh_id=r.mesh_id,
            num_modes=r.num_modes,
            mass_formulation=r.mass_formulation,
            total_mass=r.total_mass,
            modes=[ModeShapeSummaryResponse.from_domain(m) for m in r.modes],
            mode_fields_key=r.mode_fields_key,
            solve_time_ms=r.solve_time_ms,
        )


class BucklingStudyRequest(BaseModel):
    """Request payload for synchronous 3D linear Euler buckling analysis."""

    geometry_id: str = Field(min_length=1)
    mesh_id: str = Field(min_length=1)
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    material: MaterialInputSchema
    regions: list[BoundaryRegionSchema] = Field(min_length=1)
    supports: list[SupportBCSchema] = Field(default_factory=list)
    load_cases: list[LoadCaseSchema] = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    section_band: SectionBandSchema | None = None
    soft_springs: bool = False
    h8_formulation: H8Formulation = H8Formulation.B_BAR
    num_modes: int = Field(default=4, ge=1, le=12)
    load_case_id: str | None = None

    def to_domain(self) -> BucklingStudyConfig:
        fem_config = FemStudyConfig(
            geometry_id=self.geometry_id,
            material=self.material.to_domain(self.unit_system),
            regions=tuple(r.to_domain() for r in self.regions),
            supports=tuple(s.to_domain() for s in self.supports),
            load_cases=tuple(lc.to_domain() for lc in self.load_cases),
            element_type=self.element_type,
            solver_kind=self.solver_kind,
            section_band=self.section_band.to_domain() if self.section_band is not None else None,
            soft_springs=self.soft_springs,
            h8_formulation=self.h8_formulation,
        )
        return BucklingStudyConfig(
            fem_config=fem_config,
            num_modes=self.num_modes,
            load_case_id=self.load_case_id,
        )


class BucklingModeSummaryResponse(BaseModel):
    mode_index: int
    load_factor: float
    is_positive_load: bool
    max_displacement: float

    @classmethod
    def from_domain(cls, m: BucklingModeSummary) -> BucklingModeSummaryResponse:
        return cls(
            mode_index=m.mode_index,
            load_factor=m.load_factor,
            is_positive_load=m.is_positive_load,
            max_displacement=m.max_displacement,
        )


class BucklingResultSummaryResponse(BaseModel):
    mesh_id: str
    load_case_id: str
    num_modes: int
    critical_load_factor: float | None
    modes: list[BucklingModeSummaryResponse]
    mode_fields_key: str
    solve_time_ms: float

    @classmethod
    def from_domain(cls, r: BucklingResultSummary) -> BucklingResultSummaryResponse:
        return cls(
            mesh_id=r.mesh_id,
            load_case_id=r.load_case_id,
            num_modes=r.num_modes,
            critical_load_factor=r.critical_load_factor,
            modes=[BucklingModeSummaryResponse.from_domain(m) for m in r.modes],
            mode_fields_key=r.mode_fields_key,
            solve_time_ms=r.solve_time_ms,
        )


class FatigueLoadBlockRequest(BaseModel):
    load_case_id: str = Field(min_length=1)
    cycles: float = Field(gt=0.0)
    load_ratio_r: float = Field(default=0.0, le=1.0)
    scale_factor: float = Field(default=1.0)

    def to_domain(self) -> FatigueLoadBlock:
        return FatigueLoadBlock(
            load_case_id=self.load_case_id,
            cycles=self.cycles,
            load_ratio_r=self.load_ratio_r,
            scale_factor=self.scale_factor,
        )


class FatigueStudyRequest(BaseModel):
    blocks: list[FatigueLoadBlockRequest] = Field(min_length=1)
    mean_stress_correction: MeanStressCorrection = MeanStressCorrection.GOODMAN
    surface_finish_factor: float = Field(default=1.0, ge=0.1, le=1.0)
    fdm_anisotropy_factor: float = Field(default=1.0, ge=0.1, le=1.0)
    yield_strength: float | None = Field(default=None, gt=0.0)
    ultimate_strength: float | None = Field(default=None, gt=0.0)
    endurance_limit: float | None = Field(default=None, gt=0.0)
    basquin_slope: float | None = Field(default=None, lt=0.0)
    knee_cycles: float = Field(default=1e6, gt=10.0)

    def to_domain(self) -> FatigueStudyConfig:
        return FatigueStudyConfig(
            blocks=tuple(b.to_domain() for b in self.blocks),
            mean_stress_correction=self.mean_stress_correction,
            surface_finish_factor=self.surface_finish_factor,
            fdm_anisotropy_factor=self.fdm_anisotropy_factor,
            ultimate_strength=self.ultimate_strength,
            endurance_limit=self.endurance_limit,
            basquin_slope=self.basquin_slope,
            knee_cycles=self.knee_cycles,
        )


class FatigueBlockDamageResponse(BaseModel):
    load_case_id: str
    cycles: float
    load_ratio_r: float
    max_damage: float
    min_life_cycles: float

    @classmethod
    def from_domain(cls, b: FatigueBlockDamageSummary) -> FatigueBlockDamageResponse:
        return cls(
            load_case_id=b.load_case_id,
            cycles=b.cycles,
            load_ratio_r=b.load_ratio_r,
            max_damage=b.max_damage,
            min_life_cycles=b.min_life_cycles,
        )


class FatigueResultSummaryResponse(BaseModel):
    job_id: str
    mean_stress_correction: str
    min_life_cycles: float
    min_log10_life: float
    min_safety_factor: float
    max_miner_damage: float
    is_infinite_life: bool
    effective_endurance_limit: float
    stress_unit: str
    assumptions: list[str]
    block_damages: list[FatigueBlockDamageResponse]
    fields_artifact_key: str

    @classmethod
    def from_domain(cls, r: FatigueResultSummary) -> FatigueResultSummaryResponse:
        return cls(
            job_id=r.job_id,
            mean_stress_correction=r.mean_stress_correction,
            min_life_cycles=r.min_life_cycles,
            min_log10_life=r.min_log10_life,
            min_safety_factor=r.min_safety_factor,
            max_miner_damage=r.max_miner_damage,
            is_infinite_life=r.is_infinite_life,
            effective_endurance_limit=r.effective_endurance_limit,
            stress_unit=r.stress_unit,
            assumptions=list(r.assumptions),
            block_damages=[FatigueBlockDamageResponse.from_domain(b) for b in r.block_damages],
            fields_artifact_key=r.fields_artifact_key,
        )


class ParametricSweepRequest(BaseModel):
    geometry_id: str = Field(min_length=1)
    mesh_id: str = Field(min_length=1)
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    material: MaterialInputSchema
    regions: list[BoundaryRegionSchema] = Field(min_length=1)
    supports: list[SupportBCSchema] = Field(default_factory=list)
    load_cases: list[LoadCaseSchema] = Field(min_length=1)
    element_type: ElementType = ElementType.H8
    solver_kind: SolverKind = SolverKind.AUTO
    h8_formulation: H8Formulation = H8Formulation.B_BAR
    infill_values: list[float] = Field(default_factory=lambda: [0.3, 0.6, 1.0])
    load_scales: list[float] = Field(default_factory=lambda: [0.8, 1.0, 1.25])
    load_angles_deg: list[float] = Field(default_factory=lambda: [0.0])
    material_names: list[str] = Field(default_factory=list)
    output_metric: Literal[
        "max_von_mises", "max_displacement", "compliance", "mass_g"
    ] = "max_von_mises"

    def to_fem_domain(self) -> FemStudyConfig:
        return FemStudyConfig(
            geometry_id=self.geometry_id,
            material=self.material.to_domain(self.unit_system),
            regions=tuple(r.to_domain() for r in self.regions),
            supports=tuple(s.to_domain() for s in self.supports),
            load_cases=tuple(lc.to_domain() for lc in self.load_cases),
            element_type=self.element_type,
            solver_kind=self.solver_kind,
            h8_formulation=self.h8_formulation,
        )


class ParametricSampleResponse(BaseModel):
    sample_id: str
    label: str
    parameters: dict[str, float | str]
    mass_g: float
    compliance: float
    max_displacement: float
    max_von_mises: float
    min_safety_factor: float
    estimated_cost_usd: float | None
    is_pareto_optimal: bool

    @classmethod
    def from_domain(cls, s: ParametricSampleResult) -> ParametricSampleResponse:
        return cls(
            sample_id=s.sample_id,
            label=s.label,
            parameters=dict(s.parameters),
            mass_g=s.mass_g,
            compliance=s.compliance,
            max_displacement=s.max_displacement,
            max_von_mises=s.max_von_mises,
            min_safety_factor=s.min_safety_factor,
            estimated_cost_usd=s.estimated_cost_usd,
            is_pareto_optimal=s.is_pareto_optimal,
        )


class TornadoSensitivityResponse(BaseModel):
    parameter: str
    low_label: str
    high_label: str
    baseline_output: float
    low_output: float
    high_output: float
    swing_abs: float
    swing_pct: float

    @classmethod
    def from_domain(cls, item: TornadoSensitivityItem) -> TornadoSensitivityResponse:
        return cls(
            parameter=item.parameter,
            low_label=item.low_label,
            high_label=item.high_label,
            baseline_output=item.baseline_output,
            low_output=item.low_output,
            high_output=item.high_output,
            swing_abs=item.swing_abs,
            swing_pct=item.swing_pct,
        )


class ParametricSweepReportResponse(BaseModel):
    output_metric: str
    displacement_unit: str
    stress_unit: str
    samples: list[ParametricSampleResponse]
    tornado_items: list[TornadoSensitivityResponse]
    pareto_front_ids: list[str]
    solve_time_ms: float

    @classmethod
    def from_domain(cls, r: ParametricSweepReport) -> ParametricSweepReportResponse:
        return cls(
            output_metric=r.output_metric,
            displacement_unit=r.displacement_unit,
            stress_unit=r.stress_unit,
            samples=[ParametricSampleResponse.from_domain(s) for s in r.samples],
            tornado_items=[TornadoSensitivityResponse.from_domain(t) for t in r.tornado_items],
            pareto_front_ids=list(r.pareto_front_ids),
            solve_time_ms=r.solve_time_ms,
        )
