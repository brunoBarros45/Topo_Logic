import type {
  BucklingResultSummaryResponse,
  BucklingStudyRequest,
  ElementType,
  EngineeringTemplateSpec,
  ErrorEnvelope,
  FatigueResultSummaryResponse,
  FatigueStudyRequest,
  FemResultSummaryResponse,
  FemStudyCreateRequest,
  FieldHistogramResponse,
  GeometryAssetResponse,
  HealthResponse,
  JobResponse,
  LocalRefinementZonePayload,
  MaterialPreset,
  MeshConvergenceReportResponse,
  MeshConvergenceRequest,
  MeshEstimateResponse,
  MeshQuality,
  MeshQualityReportResponse,
  ModalResultSummaryResponse,
  ModalStudyRequest,
  ParametricSweepReportResponse,
  ParametricSweepRequest,
  PathPlotResponse,
  PreFlightReportResponse,
  ProjectResponse,
  TemplateInstantiateResponse,
  TopOptHistoryResponse,
  TopOptResultSummaryResponse,
  TopOptRevalidationResponse,
  TopOptStudyCreateRequest,
  UnitSystem,
  VolumeMeshResponse,
  VvReportResponse,
} from "@/api/types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as Partial<ErrorEnvelope> & { detail?: string };
    if (body.code && body.message) {
      return new ApiError(res.status, body.code, body.message, body.details ?? {});
    }
    return new ApiError(res.status, "http_error", body.detail ?? res.statusText);
  } catch {
    return new ApiError(res.status, "http_error", res.statusText || "Request failed");
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw await parseError(res);
  }
  return (await res.json()) as T;
}

async function fetchBinary(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw await parseError(res);
  }
  return await res.arrayBuffer();
}

export const apiClient = {
  getHealth: () => fetchJson<HealthResponse>("/api/v1/health"),

  listMaterials: (unitSystem: UnitSystem) =>
    fetchJson<MaterialPreset[]>(`/api/v1/materials?unit_system=${unitSystem}`),

  listProjects: () => fetchJson<ProjectResponse[]>("/api/v1/projects"),

  createProject: (name: string, description: string) =>
    fetchJson<ProjectResponse>("/api/v1/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description }),
    }),

  listGeometries: (projectId: string) =>
    fetchJson<GeometryAssetResponse[]>(`/api/v1/projects/${projectId}/geometries`),

  uploadGeometry: (params: {
    projectId: string;
    file: File;
    unitSystem: UnitSystem;
    axisConvention: "Z_up" | "Y_up";
    autoRepair: boolean;
  }) => {
    const fd = new FormData();
    fd.append("file", params.file);
    fd.append("unit_system", params.unitSystem);
    fd.append("axis_convention", params.axisConvention);
    fd.append("auto_repair", String(params.autoRepair));
    return fetchJson<GeometryAssetResponse>(
      `/api/v1/projects/${params.projectId}/geometries/upload`,
      { method: "POST", body: fd },
    );
  },

  fetchGeometryPreviewGlb: (geometryId: string) =>
    fetchBinary(`/api/v1/geometries/${geometryId}/preview.glb`),

  listMeshes: (projectId: string) =>
    fetchJson<VolumeMeshResponse[]>(`/api/v1/projects/${projectId}/meshes`),

  generateMesh: (params: {
    projectId: string;
    geometryId: string;
    elementType: ElementType;
    targetElementSize?: number | null;
    quality?: MeshQuality | null;
    refinementZones?: LocalRefinementZonePayload[];
  }) => {
    const payload: Record<string, unknown> = {
      geometry_id: params.geometryId,
      element_type: params.elementType,
    };
    if (params.targetElementSize != null) {
      payload.target_element_size = params.targetElementSize;
    }
    if (params.quality != null) {
      payload.quality = params.quality;
    }
    if (params.refinementZones && params.refinementZones.length > 0) {
      payload.refinement_zones = params.refinementZones;
    }
    return fetchJson<VolumeMeshResponse>(`/api/v1/projects/${params.projectId}/meshes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  fetchMeshEstimate: (
    projectId: string,
    geometryId: string,
    elementType: ElementType,
    quality: MeshQuality,
  ) =>
    fetchJson<MeshEstimateResponse>(
      `/api/v1/projects/${projectId}/geometries/${geometryId}/mesh-estimate?element_type=${encodeURIComponent(elementType)}&quality=${encodeURIComponent(quality)}`,
    ),

  fetchMeshQuality: (meshId: string) =>
    fetchJson<MeshQualityReportResponse>(`/api/v1/meshes/${meshId}/quality`),

  fetchMeshQualityVtp: (meshId: string) =>
    fetchBinary(`/api/v1/meshes/${meshId}/quality.vtp`),

  runMeshConvergence: (projectId: string, body: MeshConvergenceRequest) =>
    fetchJson<MeshConvergenceReportResponse>(
      `/api/v1/projects/${projectId}/studies/fem/convergence`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  fetchMeshSurfaceGlb: (meshId: string) =>
    fetchBinary(`/api/v1/meshes/${meshId}/surface.glb`),

  listJobs: (projectId: string) =>
    fetchJson<JobResponse[]>(`/api/v1/projects/${projectId}/jobs`),

  getJob: (jobId: string) => fetchJson<JobResponse>(`/api/v1/jobs/${jobId}`),

  cancelJob: (jobId: string) =>
    fetchJson<JobResponse>(`/api/v1/jobs/${jobId}/cancel`, { method: "POST" }),

  runFemPreflight: (projectId: string, body: FemStudyCreateRequest) =>
    fetchJson<PreFlightReportResponse>(
      `/api/v1/projects/${projectId}/studies/fem/preflight`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  submitFemStudy: (projectId: string, body: FemStudyCreateRequest) =>
    fetchJson<JobResponse>(`/api/v1/projects/${projectId}/studies/fem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  submitTopOptStudy: (projectId: string, body: TopOptStudyCreateRequest) =>
    fetchJson<JobResponse>(`/api/v1/projects/${projectId}/studies/topopt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  getFemSummary: (jobId: string) =>
    fetchJson<FemResultSummaryResponse>(`/api/v1/jobs/${jobId}/fem-summary`),

  fetchFemResultsVtp: (jobId: string, loadCaseId: string) =>
    fetchBinary(`/api/v1/jobs/${jobId}/fem-results/${loadCaseId}.vtp`),

  fetchFemHistogram: (jobId: string, loadCaseId: string, field: string, bins = 16) =>
    fetchJson<FieldHistogramResponse>(
      `/api/v1/jobs/${jobId}/fem-results/${encodeURIComponent(loadCaseId)}/histogram?field=${encodeURIComponent(field)}&bins=${bins}`,
    ),

  computeFemPathPlot: (params: {
    jobId: string;
    loadCaseId: string;
    field: string;
    point_a: [number, number, number];
    point_b: [number, number, number];
    n_samples?: number;
  }) =>
    fetchJson<PathPlotResponse>(
      `/api/v1/jobs/${params.jobId}/fem-results/${encodeURIComponent(params.loadCaseId)}/path-plot`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          field: params.field,
          point_a: params.point_a,
          point_b: params.point_b,
          n_samples: params.n_samples ?? 40,
        }),
      },
    ),

  importProjectBundle: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return fetchJson<ProjectResponse>("/api/v1/projects/import-bundle", {
      method: "POST",
      body: fd,
    });
  },

  getTopOptSummary: (jobId: string) =>
    fetchJson<TopOptResultSummaryResponse>(`/api/v1/jobs/${jobId}/topopt-summary`),

  getTopOptHistory: (jobId: string) =>
    fetchJson<TopOptHistoryResponse>(`/api/v1/jobs/${jobId}/topopt-history`),

  fetchTopOptDensitiesVti: (jobId: string) =>
    fetchBinary(`/api/v1/jobs/${jobId}/topopt-densities.vti`),

  fetchTopOptReconstructedGlb: (jobId: string) =>
    fetchBinary(`/api/v1/jobs/${jobId}/reconstructed.glb`),

  promoteTopOptToGeometry: (
    jobId: string,
    unitSystem: UnitSystem,
    axisConvention: "Z_up" | "Y_up",
  ) =>
    fetchJson<GeometryAssetResponse>(
      `/api/v1/jobs/${jobId}/promote-to-geometry?unit_system=${encodeURIComponent(unitSystem)}&axis_convention=${encodeURIComponent(axisConvention)}`,
      { method: "POST" },
    ),

  runModalAnalysis: (projectId: string, body: ModalStudyRequest) =>
    fetchJson<ModalResultSummaryResponse>(
      `/api/v1/projects/${projectId}/studies/modal`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  runBucklingAnalysis: (projectId: string, body: BucklingStudyRequest) =>
    fetchJson<BucklingResultSummaryResponse>(
      `/api/v1/projects/${projectId}/studies/buckling`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  fetchModeShapeField: (artifactKey: string, modeIndex: number) =>
    fetchBinary(
      `/api/v1/mode-shapes/${artifactKey}/mode/${modeIndex}`,
    ),

  runFatigueAnalysis: (jobId: string, body: FatigueStudyRequest) =>
    fetchJson<FatigueResultSummaryResponse>(`/api/v1/jobs/${jobId}/fatigue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  fetchFatigueField: (
    artifactKey: string,
    fieldName: "fatigue_log10_life" | "fatigue_safety_factor" | "miner_damage",
  ) => fetchBinary(`/api/v1/fatigue/${artifactKey}/field/${fieldName}`),

  revalidateTopOptJob: (jobId: string, allowableStress = 250) =>
    fetchJson<TopOptRevalidationResponse>(
      `/api/v1/jobs/${jobId}/topopt-revalidate?allowable_stress=${allowableStress}`,
      { method: "POST" },
    ),

  runParametricSweep: (projectId: string, body: ParametricSweepRequest) =>
    fetchJson<ParametricSweepReportResponse>(
      `/api/v1/projects/${projectId}/studies/parametric-sweep`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  fetchVvBenchmarks: () => fetchJson<VvReportResponse>("/api/v1/vv/benchmarks"),

  listTemplates: () => fetchJson<EngineeringTemplateSpec[]>("/api/v1/templates"),

  instantiateTemplate: (projectId: string, templateId: string) =>
    fetchJson<TemplateInstantiateResponse>(
      `/api/v1/projects/${projectId}/templates/${encodeURIComponent(templateId)}`,
      { method: "POST" },
    ),
};
