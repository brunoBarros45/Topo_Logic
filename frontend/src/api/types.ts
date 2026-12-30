export type UnitSystem = "mm_N_MPa" | "m_N_Pa";
export type AxisConvention = "Z_up" | "Y_up";
export type GeometryFormat = "stl" | "obj" | "ply" | "step";
export type ElementType = "H8" | "HEX20" | "C3D4" | "C3D10";
export type H8Formulation = "standard" | "b_bar";
export type DiagnosticSeverity = "ok" | "warning" | "blocking";
export type MeshQuality = "coarse" | "medium" | "fine" | "ultra";
export type RefinementZoneKind = "sphere" | "face_region" | "curvature_features";
export type MeshQualityMetricKey = "scaled_jacobian" | "aspect_ratio" | "element_size";

export interface LocalRefinementZonePayload {
  id: string;
  kind: RefinementZoneKind;
  target_size: number;
  center?: [number, number, number] | null;
  radius?: number | null;
  transition_distance?: number | null;
  sample_points?: [number, number, number][];
}

export interface MeshEstimateResponse {
  geometry_id: string;
  element_type: ElementType;
  quality: MeshQuality;
  estimated_element_size: number;
  estimated_element_count: number;
  length_unit: string;
}

export interface QualityHistogramBin {
  bin_start: number;
  bin_end: number;
  count: number;
}

export interface MeshQualityMetricSummary {
  min_value: number;
  max_value: number;
  mean_value: number;
  p05_value: number;
  p95_value: number;
  histogram: QualityHistogramBin[];
}

export interface MeshQualityReportResponse {
  mesh_id: string;
  element_type: ElementType;
  element_count: number;
  poor_element_count: number;
  poor_element_percent: number;
  scaled_jacobian: MeshQualityMetricSummary;
  aspect_ratio: MeshQualityMetricSummary;
  element_size: MeshQualityMetricSummary;
}

export interface MeshConvergenceRequest {
  geometry_id: string;
  unit_system: UnitSystem;
  material: MaterialInputSchema;
  regions: BoundaryRegionSchema[];
  supports: SupportBCSchema[];
  load_cases: LoadCaseSchema[];
  element_type: ElementType;
  solver_kind: SolverKind;
  section_band?: SectionBandSchema | null;
  soft_springs?: boolean;
  h8_formulation?: H8Formulation;
  qualities?: MeshQuality[];
  refinement_zones?: LocalRefinementZonePayload[];
}

export interface ConvergenceLevelResponse {
  quality: MeshQuality;
  mesh_id: string;
  element_type: ElementType;
  target_element_size: number;
  node_count: number;
  element_count: number;
  dof_count: number;
  max_displacement: number;
  max_von_mises: number;
  strain_energy: number;
  disp_rel_change_percent: number | null;
  stress_rel_change_percent: number | null;
  energy_rel_change_percent: number | null;
  solve_time_ms: number;
}

export interface MeshConvergenceReportResponse {
  geometry_id: string;
  element_type: ElementType;
  load_case_id: string;
  displacement_unit: string;
  stress_unit: string;
  levels: ConvergenceLevelResponse[];
  displacement_converged: boolean;
  energy_converged: boolean;
  stress_converged: boolean;
  singularity_suspected: boolean;
  summary_message: string;
}
export type SolverKind = "auto" | "direct" | "pcg_amg";
export type FilterKind = "cone_density" | "heaviside_projection";
export type OptimizerKind = "oc" | "mma";
export type SupportType = "fixed" | "displacement" | "symmetry" | "roller" | "pinned";
export type DesignZoneType = "passive_solid" | "passive_void";
export type StudyType = "static_fem" | "topology_optimization";
export type JobStatus =
  | "pending"
  | "meshing"
  | "solving"
  | "optimizing"
  | "reconstructing"
  | "completed"
  | "cancelled"
  | "failed";

export interface HealthResponse {
  status: string;
  version: string;
  execution_mode: string;
  supported_formats: GeometryFormat[];
  gmsh_available?: boolean;
  supported_elements?: ElementType[];
}

export type MaterialProvenance = "catalog" | "measured" | "estimated";
export type LayerOrientation = "X" | "Y" | "Z";

export interface FdmOrthotropySchema {
  enabled: boolean;
  layer_axis: LayerOrientation;
  e_interlayer_ratio: number;
  g_interlayer_ratio: number;
  yield_interlayer_ratio: number;
}

export interface CustomMaterialEntry {
  id: string;
  name: string;
  youngs_modulus: number;
  poissons_ratio: number;
  yield_strength: number;
  density: number;
  provenance: MaterialProvenance;
  cost_per_kg?: number | null;
  fatigue_endurance_limit?: number | null;
  fatigue_basquin_slope?: number | null;
}

export interface MaterialPreset {
  id: string;
  name: string;
  youngs_modulus: number;
  poissons_ratio: number;
  yield_strength: number;
  density: number;
  density_kg_m3: number;
  unit_system: UnitSystem;
  stress_unit: string;
  density_unit: string;
  provenance?: MaterialProvenance;
  cost_per_kg?: number | null;
  fatigue_endurance_limit?: number | null;
  fatigue_basquin_slope?: number | null;
}

export interface ProjectResponse {
  id: string;
  name: string;
  description: string;
  created_at: string;
}

export interface BoundingBox3D {
  min_corner: [number, number, number];
  max_corner: [number, number, number];
  size: [number, number, number];
  center: [number, number, number];
  diagonal: number;
}

export interface ScaleGuardWarning {
  is_suspicious: boolean;
  message: string | null;
  suggested_unit_system: UnitSystem | null;
  suggested_scale_factor: number | null;
}

export interface MeshDiagnosticsResponse {
  vertex_count: number;
  triangle_count: number;
  connected_components: number;
  is_watertight: boolean;
  boundary_edge_count: number;
  non_manifold_edge_count: number;
  volume: number;
  surface_area: number;
  bounds: BoundingBox3D;
  scale_guard: ScaleGuardWarning;
  warnings: string[];
}

export interface RepairReportResponse {
  applied: boolean;
  merged_vertices_count: number;
  removed_degenerate_faces: number;
  removed_duplicate_faces: number;
  filled_holes: boolean;
  normals_fixed: boolean;
  warnings: string[];
}

export interface GeometryAssetResponse {
  id: string;
  project_id: string;
  filename: string;
  format: GeometryFormat;
  unit_system: UnitSystem;
  axis_convention: AxisConvention;
  has_repaired_artifact: boolean;
  diagnostics: MeshDiagnosticsResponse;
  repair_report: RepairReportResponse;
  created_at: string;
}

export interface VolumeMeshResponse {
  id: string;
  project_id: string;
  geometry_id: string;
  element_type: ElementType;
  node_count: number;
  element_count: number;
  surface_triangle_count: number;
  total_volume: number;
  min_scaled_jacobian: number;
  volume_fidelity_percent?: number | null;
  created_at: string;
}

export type RegionSelectorSchema =
  | {
      kind: "triangle_set";
      triangle_indices: number[];
      crease_angle_deg?: number;
    }
  | {
      kind: "plane";
      point: [number, number, number];
      normal: [number, number, number];
      tolerance: number;
    }
  | {
      kind: "bounding_box";
      min_corner: [number, number, number];
      max_corner: [number, number, number];
    }
  | {
      kind: "cad_face_tag";
      face_tags: string[];
    }
  | {
      kind: "surface_patch";
      sample_points: [number, number, number][];
      sample_normals: [number, number, number][];
      search_radius: number;
    }
  | {
      kind: "point_proximity";
      points: [number, number, number][];
      radius: number;
    };

export interface LocalCoordinateFrameSchema {
  origin: [number, number, number];
  x_axis: [number, number, number];
  y_axis: [number, number, number];
}

export interface BoundaryRegionSchema {
  id: string;
  name: string;
  selector: RegionSelectorSchema;
}

export interface SupportBCSchema {
  region_id: string;
  support_type: SupportType;
  restrained_dofs?: [boolean, boolean, boolean];
  prescribed_displacement?: [number, number, number];
  support_set_name?: string | null;
  local_frame?: LocalCoordinateFrameSchema | null;
  normal_axis?: [number, number, number] | null;
}

export type LoadDefinitionSchema =
  | {
      kind: "force";
      region_id: string;
      force_vector: [number, number, number];
    }
  | {
      kind: "pressure";
      region_id: string;
      magnitude: number;
    }
  | {
      kind: "torque";
      region_id: string;
      torque_magnitude: number;
      axis?: [number, number, number] | null;
      origin?: [number, number, number] | null;
    }
  | {
      kind: "gravity";
      acceleration_vector: [number, number, number];
    };

export interface LoadCombinationSchema {
  id: string;
  name: string;
  factors: [string, number][];
}

export interface LoadCaseSchema {
  id: string;
  name: string;
  weight: number;
  loads: LoadDefinitionSchema[];
}

export interface DesignZoneSchema {
  region_id: string;
  zone_type: DesignZoneType;
}

export interface StressConstraintSchema {
  enabled: boolean;
  max_von_mises: number | null;
  p_norm_exponent: number;
  use_adaptive_scaling: boolean;
}

export type BandAxis = "X" | "Y" | "Z";
export type InfillPattern = "gyroid" | "grid" | "honeycomb";

export interface SectionBandSchema {
  axis: BandAxis;
  plane1_coord: number;
  plane2_coord: number;
  fix_lower_cap?: boolean;
  rigid_lower_cap?: boolean;
  rigid_upper_cap?: boolean;
  protect_outside_in_topopt?: boolean;
  rigid_stiffness_factor?: number;
}

export type MaterialInputSchema =
  | {
      preset_id: string;
      relative_density?: number;
      shell_fraction?: number;
      infill_pattern?: InfillPattern;
      orthotropy?: FdmOrthotropySchema | null;
    }
  | {
      name: string;
      youngs_modulus: number;
      poissons_ratio: number;
      yield_strength: number;
      density: number;
      relative_density?: number;
      shell_fraction?: number;
      infill_pattern?: InfillPattern;
      provenance?: MaterialProvenance;
      cost_per_kg?: number | null;
      fatigue_endurance_limit?: number | null;
      fatigue_basquin_slope?: number | null;
      orthotropy?: FdmOrthotropySchema | null;
    };

export interface FemStudyCreateRequest {
  geometry_id: string;
  mesh_id: string;
  unit_system: UnitSystem;
  material: MaterialInputSchema;
  regions: BoundaryRegionSchema[];
  supports: SupportBCSchema[];
  load_cases: LoadCaseSchema[];
  element_type: ElementType;
  solver_kind: SolverKind;
  section_band?: SectionBandSchema | null;
  soft_springs?: boolean;
  h8_formulation?: H8Formulation;
  load_combinations?: LoadCombinationSchema[];
}

export interface ManufacturingConstraintsPayload {
  symmetry_planes?: ("X" | "Y" | "Z")[];
  min_member_thickness_ratio?: number | null;
  overhang_enabled?: boolean;
  build_axis?: "X" | "Y" | "Z";
  build_direction_sign?: -1 | 1;
  max_overhang_angle_deg?: number;
  draw_direction_enabled?: boolean;
  draw_axis?: "X" | "Y" | "Z";
  draw_direction_sign?: -1 | 1;
}

export interface TopOptStudyCreateRequest {
  geometry_id: string;
  mesh_id: string;
  unit_system: UnitSystem;
  material: MaterialInputSchema;
  regions: BoundaryRegionSchema[];
  supports: SupportBCSchema[];
  load_cases: LoadCaseSchema[];
  element_type: ElementType;
  solver_kind: SolverKind;
  section_band?: SectionBandSchema | null;
  soft_springs?: boolean;
  target_volume_fraction: number;
  penalty: number;
  e_min_ratio: number;
  filter_kind: FilterKind;
  manufacturing_constraints?: ManufacturingConstraintsPayload;
  filter_radius_ratio: number;
  optimizer_kind: OptimizerKind;
  move_limit: number;
  max_iterations: number;
  convergence_tol: number;
  use_continuation: boolean;
  stress_constraint: StressConstraintSchema;
  design_zones: DesignZoneSchema[];
  preserve_boundary_regions?: boolean;
}

export interface JobResponse {
  id: string;
  project_id: string;
  study_type: StudyType;
  status: JobStatus;
  progress: number;
  message: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface FieldStatsResponse {
  min_value: number;
  max_value: number;
  mean_value: number;
  unit: string;
}

export interface EquilibriumCheckResponse {
  force_residual_norm: number;
  applied_force_norm: number;
  relative_force_error: number;
  moment_residual_norm: number;
  is_balanced: boolean;
}

export type EquilibriumStatus = "passed" | "warning" | "failed";

export interface SupportReactionResponse {
  region_id: string;
  support_name: string;
  support_set_name?: string | null;
  support_type: string;
  node_count: number;
  centroid: [number, number, number];
  force_global: [number, number, number];
  moment_global: [number, number, number];
  moment_about_centroid: [number, number, number];
  force_magnitude: number;
  moment_magnitude: number;
  force_local?: [number, number, number] | null;
  moment_local?: [number, number, number] | null;
}

export interface ReactionSetResponse {
  set_name: string;
  support_count: number;
  centroid: [number, number, number];
  force_global: [number, number, number];
  moment_global: [number, number, number];
  force_magnitude: number;
  moment_magnitude: number;
}

export interface StaticEquilibriumReportResponse {
  reference_origin: [number, number, number];
  external_force_sum: [number, number, number];
  reaction_force_sum: [number, number, number];
  force_residual: [number, number, number];
  force_residual_norm: number;
  relative_force_error: number;
  external_moment_sum: [number, number, number];
  reaction_moment_sum: [number, number, number];
  moment_residual: [number, number, number];
  moment_residual_norm: number;
  relative_moment_error: number;
  force_tolerance: number;
  moment_tolerance: number;
  status: EquilibriumStatus;
  diagnostics: string[];
}

export interface LoadCaseReactionsResponse {
  load_case_id: string;
  force_unit: string;
  moment_unit: string;
  supports: SupportReactionResponse[];
  support_sets: ReactionSetResponse[];
  total_reaction_force: [number, number, number];
  total_reaction_moment: [number, number, number];
  total_force_magnitude: number;
  total_moment_magnitude: number;
  equilibrium: StaticEquilibriumReportResponse;
}

export interface PathPlotPointResponse {
  distance: number;
  position: [number, number, number];
  value: number;
}

export interface PathPlotResponse {
  load_case_id: string;
  field: string;
  unit: string;
  points: PathPlotPointResponse[];
}

export interface FieldHistogramResponse {
  load_case_id: string;
  field: string;
  unit: string;
  bins: { bin_start: number; bin_end: number; count: number }[];
}

export interface LoadCaseFemSummaryResponse {
  load_case_id: string;
  compliance: number;
  displacement_stats: FieldStatsResponse;
  von_mises_stats: FieldStatsResponse;
  min_safety_factor: number;
  equilibrium: EquilibriumCheckResponse;
  reactions?: LoadCaseReactionsResponse | null;
}

export interface SolverTelemetryResponse {
  solver_used: string;
  element_type: string;
  h8_formulation: string;
  total_dofs: number;
  free_dofs: number;
  iterations: number;
  relative_residual: number;
  condition_estimate: number;
  solve_time_ms: number;
  engine_version: string;
}

export interface PreFlightCheckItem {
  code: string;
  severity: DiagnosticSeverity;
  title: string;
  message: string;
}

export interface PreFlightReportResponse {
  is_ready: boolean;
  element_type: string;
  node_count: number;
  element_count: number;
  total_dofs: number;
  free_dofs: number;
  fixed_dofs: number;
  connected_components: number;
  unrestrained_rigid_modes: number;
  min_scaled_jacobian: number;
  max_aspect_ratio: number;
  estimated_memory_mb: number;
  recommended_solver: string;
  checks: PreFlightCheckItem[];
}

export interface FemResultSummaryResponse {
  job_id: string;
  mesh_id: string | null;
  load_case_results: LoadCaseFemSummaryResponse[];
  telemetry?: SolverTelemetryResponse | null;
}

export interface WeightSavingsResponse {
  original_mass_kg: number;
  optimized_mass_kg: number;
  mass_saved_kg: number;
  original_mass_g: number;
  optimized_mass_g: number;
  mass_saved_g: number;
  mass_reduction_percent: number;
}

export type RevalidationStatus = "pending" | "verified" | "failed";

export interface TopOptRevalidationResponse {
  status: RevalidationStatus;
  max_von_mises: number;
  max_displacement: number;
  min_safety_factor: number;
  equilibrium_status: string;
  message: string;
}

export interface TopOptResultSummaryResponse {
  job_id: string;
  mesh_id: string | null;
  iterations_completed: number;
  converged: boolean;
  final_compliance: number;
  final_volume_fraction: number;
  weight_savings: WeightSavingsResponse | null;
  pnorm_stress_value?: number | null;
  true_peak_von_mises?: number | null;
  revalidation_status?: RevalidationStatus;
  revalidation?: TopOptRevalidationResponse | null;
}

export interface TopOptIterationPoint {
  iteration: number;
  compliance: number;
  volume_fraction: number;
  max_density_change: number;
  max_von_mises: number | null;
  strain_energy: number | null;
  remaining_mass_kg: number | null;
}

export interface TopOptHistoryResponse {
  job_id: string;
  points: TopOptIterationPoint[];
}

export interface JobWsFrame {
  event_type: string;
  job_id: string;
  status: JobStatus;
  progress: number;
  message: string;
  payload: Record<string, unknown>;
}

export interface ErrorEnvelope {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export interface ModeShapeSummaryResponse {
  mode_index: number;
  frequency_hz: number;
  angular_frequency_rad_s: number;
  participation_x: number;
  participation_y: number;
  participation_z: number;
  max_displacement: number;
}

export interface ModalResultSummaryResponse {
  mesh_id: string;
  num_modes: number;
  mass_formulation: string;
  total_mass: number;
  modes: ModeShapeSummaryResponse[];
  mode_fields_key: string;
  solve_time_ms: number;
}

export interface ModalStudyRequest extends FemStudyCreateRequest {
  num_modes?: number;
  mass_formulation?: "lumped" | "consistent";
}

export interface BucklingModeSummaryResponse {
  mode_index: number;
  load_factor: number;
  is_positive_load: boolean;
  max_displacement: number;
}

export interface BucklingResultSummaryResponse {
  mesh_id: string;
  load_case_id: string;
  num_modes: number;
  critical_load_factor: number | null;
  modes: BucklingModeSummaryResponse[];
  mode_fields_key: string;
  solve_time_ms: number;
}

export interface BucklingStudyRequest extends FemStudyCreateRequest {
  num_modes?: number;
  load_case_id?: string | null;
}

export type MeanStressCorrection = "goodman" | "gerber" | "soderberg" | "none";

export interface FatigueLoadBlockRequest {
  load_case_id: string;
  cycles: number;
  load_ratio_r: number;
  scale_factor: number;
}

export interface FatigueStudyRequest {
  blocks: FatigueLoadBlockRequest[];
  mean_stress_correction: MeanStressCorrection;
  surface_finish_factor?: number;
  fdm_anisotropy_factor?: number;
  yield_strength?: number | null;
  ultimate_strength?: number | null;
  endurance_limit?: number | null;
  basquin_slope?: number | null;
  knee_cycles?: number;
}

export interface FatigueBlockDamageResponse {
  load_case_id: string;
  cycles: number;
  load_ratio_r: number;
  max_damage: number;
  min_life_cycles: number;
}

export interface FatigueResultSummaryResponse {
  job_id: string;
  mean_stress_correction: string;
  min_life_cycles: number;
  min_log10_life: number;
  min_safety_factor: number;
  max_miner_damage: number;
  is_infinite_life: boolean;
  effective_endurance_limit: number;
  stress_unit: string;
  assumptions: string[];
  block_damages: FatigueBlockDamageResponse[];
  fields_artifact_key: string;
}

export interface ParametricSweepRequest extends FemStudyCreateRequest {
  infill_values?: number[];
  load_scales?: number[];
  load_angles_deg?: number[];
  material_names?: string[];
  output_metric?: "max_von_mises" | "max_displacement" | "compliance" | "mass_g";
}

export interface ParametricSampleResponse {
  sample_id: string;
  label: string;
  parameters: Record<string, number | string>;
  mass_g: number;
  compliance: number;
  max_displacement: number;
  max_von_mises: number;
  min_safety_factor: number;
  estimated_cost_usd: number | null;
  is_pareto_optimal: boolean;
}

export interface TornadoSensitivityResponse {
  parameter: string;
  low_label: string;
  high_label: string;
  baseline_output: number;
  low_output: number;
  high_output: number;
  swing_abs: number;
  swing_pct: number;
}

export interface ParametricSweepReportResponse {
  output_metric: string;
  displacement_unit: string;
  stress_unit: string;
  samples: ParametricSampleResponse[];
  tornado_items: TornadoSensitivityResponse[];
  pareto_front_ids: string[];
  solve_time_ms: number;
}

export interface ModuleMaturityBadge {
  module_id: string;
  name: string;
  status: "verified" | "experimental";
  evidence: string;
}

export interface VvBenchmarkCase {
  id: string;
  name: string;
  category: string;
  analytical_value: number;
  numerical_value: number;
  relative_error_pct: number;
  tolerance_pct: number;
  passed: boolean;
  unit: string;
  notes: string;
}

export interface VvReportResponse {
  all_passed: boolean;
  passed_count: number;
  total_count: number;
  badges: ModuleMaturityBadge[];
  cases: VvBenchmarkCase[];
}

export interface EngineeringTemplateSpec {
  id: string;
  name: string;
  description: string;
  filename: string;
  recommended_material: string;
  recommended_study: string;
  target_element_size: number;
}

export interface TemplateInstantiateResponse {
  template_id: string;
  geometry_id: string;
  mesh_id: string;
  recommended_material: string;
  recommended_study: string;
}
