import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { apiClient } from "@/api/apiClient";
import type {
  ElementType,
  FemStudyCreateRequest,
  GeometryAssetResponse,
  LocalRefinementZonePayload,
  MeshConvergenceRequest,
  MeshQuality,
  TopOptStudyCreateRequest,
  UnitSystem,
  VolumeMeshResponse,
} from "@/api/types";
import { sceneRegistry } from "@/engine/sceneRegistry";

export const queryKeys = {
  health: ["health"] as const,
  materials: (u: UnitSystem) => ["materials", u] as const,
  projects: ["projects"] as const,
  geometries: (pid: string) => ["geometries", pid] as const,
  meshes: (pid: string) => ["meshes", pid] as const,
  meshEstimate: (pid: string, gid: string, et: ElementType, q: MeshQuality) =>
    ["mesh-estimate", pid, gid, et, q] as const,
  meshQuality: (mid: string) => ["mesh-quality", mid] as const,
  jobs: (pid: string) => ["jobs", pid] as const,
  job: (jid: string) => ["job", jid] as const,
  femSummary: (jid: string) => ["fem-summary", jid] as const,
  topoptSummary: (jid: string) => ["topopt-summary", jid] as const,
  topoptHistory: (jid: string) => ["topopt-history", jid] as const,
};

export function useHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: apiClient.getHealth,
    refetchInterval: 30_000,
  });
}

export function useMaterialsQuery(unitSystem: UnitSystem) {
  return useQuery({
    queryKey: queryKeys.materials(unitSystem),
    queryFn: () => apiClient.listMaterials(unitSystem),
    staleTime: 5 * 60_000,
  });
}

export function useProjectsQuery() {
  return useQuery({
    queryKey: queryKeys.projects,
    queryFn: apiClient.listProjects,
  });
}

export function useCreateProjectMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { name: string; description: string }) =>
      apiClient.createProject(p.name, p.description),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.projects }),
  });
}

export function useImportProjectBundleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => apiClient.importProjectBundle(file),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.projects }),
  });
}

export function useGeometriesQuery(projectId: string | null) {
  return useQuery({
    queryKey: projectId ? queryKeys.geometries(projectId) : ["geometries", "none"],
    queryFn: () => apiClient.listGeometries(projectId!),
    enabled: Boolean(projectId),
  });
}

export function useUploadGeometryMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      file: File;
      unitSystem: UnitSystem;
      axisConvention: "Z_up" | "Y_up";
      autoRepair: boolean;
    }) => apiClient.uploadGeometry({ projectId: projectId!, ...params }),
    onSuccess: (uploaded: GeometryAssetResponse) => {
      const pid = uploaded.project_id ?? projectId;
      if (pid) {
        qc.setQueryData<GeometryAssetResponse[]>(
          queryKeys.geometries(pid),
          (old = []) => [uploaded, ...old.filter((g) => g.id !== uploaded.id)],
        );
        return qc.invalidateQueries({ queryKey: queryKeys.geometries(pid) });
      }
      return undefined;
    },
  });
}

export function useMeshesQuery(projectId: string | null) {
  return useQuery({
    queryKey: projectId ? queryKeys.meshes(projectId) : ["meshes", "none"],
    queryFn: () => apiClient.listMeshes(projectId!),
    enabled: Boolean(projectId),
  });
}

export function useGenerateMeshMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      geometryId: string;
      elementType: ElementType;
      targetElementSize?: number | null;
      quality?: MeshQuality | null;
      refinementZones?: LocalRefinementZonePayload[];
    }) => apiClient.generateMesh({ projectId: projectId!, ...params }),
    onSuccess: (created: VolumeMeshResponse) => {
      const pid = created.project_id ?? projectId;
      if (pid) {
        qc.setQueryData<VolumeMeshResponse[]>(
          queryKeys.meshes(pid),
          (old = []) => [created, ...old.filter((m) => m.id !== created.id)],
        );
        return qc.invalidateQueries({ queryKey: queryKeys.meshes(pid) });
      }
      return undefined;
    },
  });
}

export function useJobsQuery(projectId: string | null) {
  return useQuery({
    queryKey: projectId ? queryKeys.jobs(projectId) : ["jobs", "none"],
    queryFn: () => apiClient.listJobs(projectId!),
    enabled: Boolean(projectId),
    refetchInterval: 4_000,
  });
}

export function useMeshEstimateQuery(
  projectId: string | null,
  geometryId: string | null,
  elementType: ElementType,
  quality: MeshQuality,
) {
  return useQuery({
    queryKey:
      projectId && geometryId
        ? queryKeys.meshEstimate(projectId, geometryId, elementType, quality)
        : ["mesh-estimate", "none"],
    queryFn: () => apiClient.fetchMeshEstimate(projectId!, geometryId!, elementType, quality),
    enabled: Boolean(projectId && geometryId),
    staleTime: 30_000,
  });
}

export function useMeshQualityQuery(meshId: string | null) {
  return useQuery({
    queryKey: meshId ? queryKeys.meshQuality(meshId) : ["mesh-quality", "none"],
    queryFn: () => apiClient.fetchMeshQuality(meshId!),
    enabled: Boolean(meshId),
    staleTime: 60_000,
  });
}

export function useLoadMeshQualityVtpResource(meshId: string | null, enabled: boolean) {
  const key = meshId ? `mesh-quality-vtp:${meshId}` : null;
  return useQuery({
    queryKey: ["binary-quality-vtp", key],
    queryFn: async () => {
      const k = key!;
      const existing = sceneRegistry.get(k);
      if (existing && existing.kind === "vtk-fem") {
        return { key: k, revision: sceneRegistry.getRevision(k) };
      }
      const ab = await apiClient.fetchMeshQualityVtp(meshId!);
      sceneRegistry.registerFemVtpBuffer(k, ab);
      return { key: k, revision: sceneRegistry.getRevision(k) };
    },
    enabled: Boolean(enabled && key),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useMeshConvergenceMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MeshConvergenceRequest) =>
      apiClient.runMeshConvergence(projectId!, body),
    onSuccess: () => {
      if (projectId) {
        return qc.invalidateQueries({ queryKey: queryKeys.meshes(projectId) });
      }
      return undefined;
    },
  });
}

export function useFemPreflightMutation(projectId: string | null) {
  return useMutation({
    mutationFn: (body: FemStudyCreateRequest) =>
      apiClient.runFemPreflight(projectId!, body),
  });
}

export function useSubmitFemMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: FemStudyCreateRequest) =>
      apiClient.submitFemStudy(projectId!, body),
    onSuccess: () => {
      if (projectId) {
        return qc.invalidateQueries({ queryKey: queryKeys.jobs(projectId) });
      }
      return undefined;
    },
  });
}

export function useSubmitTopOptMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TopOptStudyCreateRequest) =>
      apiClient.submitTopOptStudy(projectId!, body),
    onSuccess: () => {
      if (projectId) {
        return qc.invalidateQueries({ queryKey: queryKeys.jobs(projectId) });
      }
      return undefined;
    },
  });
}

export function usePromoteTopOptMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: {
      jobId: string;
      unitSystem: UnitSystem;
      axisConvention: "Z_up" | "Y_up";
    }) =>
      apiClient.promoteTopOptToGeometry(
        params.jobId,
        params.unitSystem,
        params.axisConvention,
      ),
    onSuccess: (promoted: GeometryAssetResponse) => {
      const pid = promoted.project_id ?? projectId;
      if (pid) {
        qc.setQueryData<GeometryAssetResponse[]>(
          queryKeys.geometries(pid),
          (old = []) => [promoted, ...old.filter((g) => g.id !== promoted.id)],
        );
        return qc.invalidateQueries({ queryKey: queryKeys.geometries(pid) });
      }
      return undefined;
    },
  });
}

export function useCancelJobMutation(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => apiClient.cancelJob(jobId),
    onSuccess: () => {
      if (projectId) {
        return qc.invalidateQueries({ queryKey: queryKeys.jobs(projectId) });
      }
      return undefined;
    },
  });
}

export function useFemSummaryQuery(jobId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: jobId ? queryKeys.femSummary(jobId) : ["fem-summary", "none"],
    queryFn: () => apiClient.getFemSummary(jobId!),
    enabled: Boolean(jobId && enabled),
  });
}

export function useFemHistogramQuery(
  jobId: string | null,
  loadCaseId: string | null,
  field: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["fem-histogram", jobId, loadCaseId, field],
    queryFn: () => apiClient.fetchFemHistogram(jobId!, loadCaseId!, field),
    enabled: Boolean(jobId && loadCaseId && enabled),
    staleTime: 60_000,
  });
}

export function useFemPathPlotMutation() {
  return useMutation({
    mutationFn: (params: {
      jobId: string;
      loadCaseId: string;
      field: string;
      point_a: [number, number, number];
      point_b: [number, number, number];
      n_samples?: number;
    }) => apiClient.computeFemPathPlot(params),
  });
}

export function useTopOptSummaryQuery(jobId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: jobId ? queryKeys.topoptSummary(jobId) : ["topopt-summary", "none"],
    queryFn: () => apiClient.getTopOptSummary(jobId!),
    enabled: Boolean(jobId && enabled),
  });
}

export function useTopOptHistoryQuery(jobId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: jobId ? queryKeys.topoptHistory(jobId) : ["topopt-history", "none"],
    queryFn: () => apiClient.getTopOptHistory(jobId!),
    enabled: Boolean(jobId && enabled),
  });
}

/**
 * Subscribe to the revision integer for a resource key in the off-React registry.
 */
export function useSceneResourceRevision(key: string | null): number {
  useSyncExternalStore(sceneRegistry.subscribe, sceneRegistry.getSnapshot);
  return sceneRegistry.getRevision(key);
}

/**
 * Fetches binary .glb directly into SceneResourceRegistry and returns ONLY lightweight key handle.
 */
export function useLoadGlbResource(params: {
  key: string | null;
  fetcher: (() => Promise<ArrayBuffer>) | null;
  enabled: boolean;
}) {
  return useQuery({
    queryKey: ["binary-glb", params.key],
    queryFn: async () => {
      const k = params.key!;
      const existing = sceneRegistry.get(k);
      if (existing && existing.kind === "r3f-mesh") {
        return { key: k, revision: sceneRegistry.getRevision(k) };
      }
      const ab = await params.fetcher!();
      await sceneRegistry.registerGlbBuffer(k, ab);
      return { key: k, revision: sceneRegistry.getRevision(k) };
    },
    enabled: Boolean(params.enabled && params.key && params.fetcher),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useLoadFemVtpResource(
  jobId: string | null,
  loadCaseId: string | null,
  enabled: boolean,
) {
  const key = jobId && loadCaseId ? `fem-vtp:${jobId}:${loadCaseId}` : null;
  return useQuery({
    queryKey: ["binary-vtp", key],
    queryFn: async () => {
      const k = key!;
      const existing = sceneRegistry.get(k);
      if (existing && existing.kind === "vtk-fem") {
        return { key: k, revision: sceneRegistry.getRevision(k) };
      }
      const ab = await apiClient.fetchFemResultsVtp(jobId!, loadCaseId!);
      sceneRegistry.registerFemVtpBuffer(k, ab);
      return { key: k, revision: sceneRegistry.getRevision(k) };
    },
    enabled: Boolean(enabled && key),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useLoadTopOptVtiResource(jobId: string | null, enabled: boolean) {
  const key = jobId ? `topopt-vti:${jobId}` : null;
  return useQuery({
    queryKey: ["binary-vti", key],
    queryFn: async () => {
      const k = key!;
      const existing = sceneRegistry.get(k);
      if (existing && existing.kind === "vtk-vti") {
        return { key: k, revision: sceneRegistry.getRevision(k) };
      }
      const ab = await apiClient.fetchTopOptDensitiesVti(jobId!);
      sceneRegistry.registerTopOptVtiBuffer(k, ab);
      return { key: k, revision: sceneRegistry.getRevision(k) };
    },
    enabled: Boolean(enabled && key),
    staleTime: Infinity,
    gcTime: 0,
  });
}
