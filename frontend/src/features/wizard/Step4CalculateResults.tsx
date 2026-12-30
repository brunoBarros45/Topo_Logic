import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useMemo, useEffect, useId, useRef, useState } from "react";

import { apiClient } from "@/api/apiClient";

import {
  useFemPreflightMutation,
  useFemSummaryQuery,
  useGenerateMeshMutation,
  useGeometriesQuery,
  useHealthQuery,
  useJobsQuery,
  useMaterialsQuery,
  useMeshConvergenceMutation,
  useMeshesQuery,
  usePromoteTopOptMutation,
  useSubmitFemMutation,
  useSubmitTopOptMutation,
  useTopOptSummaryQuery,
} from "@/api/queries";
import { MeshConvergencePanel } from "@/features/analytics/MeshConvergencePanel";
import { ParametricParetoPanel } from "@/features/analytics/ParametricParetoPanel";
import { FatigueAnalysisCard } from "@/features/results/FatigueAnalysisCard";
import { ModalBucklingCard } from "@/features/results/ModalBucklingCard";
import { ReactionsTableCard } from "@/features/results/ReactionsTableCard";
import { ScientificPostCard } from "@/features/results/ScientificPostCard";
import type { ElementType } from "@/api/types";
import { useJobStream } from "@/api/useJobStream";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Label } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { computeInfillEstimate, formatMass } from "@/engine/infillModel";
import { useT } from "@/i18n/useT";
import {
  usePostProcessStore,
  type ScalarFieldName,
} from "@/stores/postProcessStore";
import {
  useStudyBuilderStore,
  compileSectionBand,
  inferTorsionAxis,
} from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function Step4CalculateResults() {
  const t = useT();
  const {
    activeProjectId,
    activeGeometryId,
    activeMeshId,
    activeJobId,
    meshQuality,
    setActiveGeometryId,
    setActiveMeshId,
    setActiveJobId,
    setViewportMode,
    setWizardStep,
    announce,
  } = useWorkspaceStore();

  const s = useStudyBuilderStore();
  const pp = usePostProcessStore();

  const healthQuery = useHealthQuery();
  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const meshesQuery = useMeshesQuery(activeProjectId);
  const jobsQuery = useJobsQuery(activeProjectId);
  const materialsQuery = useMaterialsQuery(s.unitSystem);
  const meshMutation = useGenerateMeshMutation(activeProjectId);
  const preflightMutation = useFemPreflightMutation(activeProjectId);
  const convergenceMutation = useMeshConvergenceMutation(activeProjectId);
  const femMutation = useSubmitFemMutation(activeProjectId);
  const topoptMutation = useSubmitTopOptMutation(activeProjectId);
  const promoteMutation = usePromoteTopOptMutation(activeProjectId);

  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;
  const activeMesh =
    meshesQuery.data?.find(
      (m) => m.id === activeMeshId && m.geometry_id === activeGeometryId,
    ) ?? null;
  const activeJob = jobsQuery.data?.find((j) => j.id === activeJobId) ?? null;
  const originalSourceRef = useRef<{ geometryId: string; meshId: string | null } | null>(null);
  const liveStream = useJobStream(
    activeJobId,
    activeProjectId,
    activeJob?.status ?? null,
  );

  const isCompleted = activeJob?.status === "completed";
  const isFemCompleted = isCompleted && activeJob?.study_type === "static_fem";
  const isTopOptCompleted =
    isCompleted && activeJob?.study_type === "topology_optimization";

  const femSummary = useFemSummaryQuery(activeJobId, isFemCompleted);
  const topoptSummary = useTopOptSummaryQuery(activeJobId, isTopOptCompleted);

  const autoSwitchedJobRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      activeJobId &&
      isCompleted &&
      autoSwitchedJobRef.current !== activeJobId
    ) {
      autoSwitchedJobRef.current = activeJobId;
      setViewportMode("results");
    }
  }, [activeJobId, isCompleted, setViewportMode]);

  const deformSwId = useId();
  const ghostSwId = useId();
  const rotationalSwId = useId();
  const animSwId = useId();
  const [symPlanes, setSymPlanes] = useState<("X" | "Y" | "Z")[]>([]);
  const [overhangEnabled, setOverhangEnabled] = useState(false);
  const [drawEnabled, setDrawEnabled] = useState(false);
  const [minThickness, setMinThickness] = useState<number>(2.0);
  const [revalidating, setRevalidating] = useState(false);

  const activeMaterial =
    materialsQuery.data?.find((m) => m.id === s.materialPresetId) ?? null;

  const infillEst = useMemo(() => {
    if (!activeGeometry || !activeMaterial) return null;
    return computeInfillEstimate({
      volume: activeGeometry.diagnostics.volume,
      surfaceArea: activeGeometry.diagnostics.surface_area,
      unitSystem: s.unitSystem,
      densityKgM3: activeMaterial.density_kg_m3,
      youngsModulus: activeMaterial.youngs_modulus,
      yieldStrength: activeMaterial.yield_strength,
      infillPercent: s.infillPercent,
      shellThicknessMm: s.shellThicknessMm,
      pattern: s.infillPattern,
    });
  }, [
    activeGeometry,
    activeMaterial,
    s.unitSystem,
    s.infillPercent,
    s.shellThicknessMm,
    s.infillPattern,
  ]);
  const coreRelativeDensity = s.infillPercent / 100;
  const shellFraction = infillEst?.shellFraction ?? 0;

  const hasGeometry = Boolean(activeGeometryId && activeMesh);
  const hasFixedClamp =
    s.supports.length > 0 || (s.bandSection.enabled && s.bandSection.fixLowerCap);
  const hasFixed = hasFixedClamp || s.softSprings;
  const totalLoads = s.loadCases.reduce((acc, lc) => acc + lc.loads.length, 0);
  const needsSecondWringLoad = s.softSprings && !hasFixedClamp && totalLoads < 2;
  const hasLoad = totalLoads > 0 && !needsSecondWringLoad;
  const canSubmit = hasGeometry && hasFixed && hasLoad;

  const buildMaterialPayload = () => {
    const orthoPayload = s.orthotropy.enabled ? s.orthotropy : null;
    if (s.useCustomMaterial) {
      return {
        name: s.customMaterial.name,
        youngs_modulus: s.customMaterial.youngs_modulus,
        poissons_ratio: s.customMaterial.poissons_ratio,
        yield_strength: s.customMaterial.yield_strength,
        density: s.customMaterial.density,
        relative_density: coreRelativeDensity,
        shell_fraction: shellFraction,
        infill_pattern: s.infillPattern,
        provenance: s.customMaterial.provenance,
        cost_per_kg: s.customMaterial.cost_per_kg,
        fatigue_endurance_limit: s.customMaterial.fatigue_endurance_limit,
        fatigue_basquin_slope: s.customMaterial.fatigue_basquin_slope,
        orthotropy: orthoPayload,
      };
    }
    return {
      preset_id: s.materialPresetId,
      relative_density: coreRelativeDensity,
      shell_fraction: shellFraction,
      infill_pattern: s.infillPattern,
      orthotropy: orthoPayload,
    };
  };

  const buildPayloadBase = (meshId: string, elementType: ElementType) => ({
    geometry_id: activeGeometryId!,
    mesh_id: meshId,
    unit_system: s.unitSystem,
    material: buildMaterialPayload(),
    regions: s.regions.map(({ id, name, selector }) => ({ id, name, selector })),
    supports: s.supports,
    load_cases: s.loadCases,
    element_type: elementType,
    solver_kind: s.solverKind,
    h8_formulation: s.h8Formulation,
    section_band: compileSectionBand(
      s.bandSection,
      activeGeometry?.diagnostics.bounds ?? null,
    ),
    soft_springs: s.softSprings,
    load_combinations: s.loadCombinations,
  });

  const handleRunPreflight = async () => {
    if (!canSubmit || !activeMesh) return;
    await preflightMutation.mutateAsync(
      buildPayloadBase(activeMesh.id, activeMesh.element_type),
    );
  };

  const handleRunConvergence = async () => {
    if (!canSubmit || !activeMesh) return;
    await convergenceMutation.mutateAsync({
      geometry_id: activeGeometryId!,
      unit_system: s.unitSystem,
      material: buildMaterialPayload(),
      regions: s.regions.map(({ id, name, selector }) => ({ id, name, selector })),
      supports: s.supports,
      load_cases: s.loadCases,
      element_type: activeMesh.element_type,
      solver_kind: s.solverKind,
      h8_formulation: s.h8Formulation,
      section_band: compileSectionBand(
        s.bandSection,
        activeGeometry?.diagnostics.bounds ?? null,
      ),
      soft_springs: s.softSprings,
      qualities: ["coarse", "medium", "fine"],
    });
  };

  const handleCalculateFem = async () => {
    if (!canSubmit || !activeMesh) return;
    s.setStudyMode("static_fem");
    pp.setActiveTorsionAxis(
      inferTorsionAxis(
        s.loadCases,
        s.regions,
        s.patchMetadata,
        activeGeometry?.diagnostics.bounds ?? null,
        s.bandSection,
      ),
    );
    const job = await femMutation.mutateAsync(
      buildPayloadBase(activeMesh.id, activeMesh.element_type),
    );
    autoSwitchedJobRef.current = null;
    setActiveJobId(job.id);
    announce(`FEM started: ${job.id}`);
  };

  const handleCalculateTopOpt = async () => {
    if (!canSubmit || !activeMesh || !activeGeometryId) return;
    s.setStudyMode("topology_optimization");
    let targetMeshId = activeMesh.id;
    if (activeMesh.element_type !== "H8") {
      const h8Mesh = await meshMutation.mutateAsync({
        geometryId: activeGeometryId,
        elementType: "H8",
        quality: meshQuality,
      });
      targetMeshId = h8Mesh.id;
    }
    const job = await topoptMutation.mutateAsync({
      ...buildPayloadBase(targetMeshId, "H8"),
      target_volume_fraction: s.targetVolumeFraction,
      penalty: s.penalty,
      e_min_ratio: 1e-9,
      filter_kind: s.filterKind,
      filter_radius_ratio: s.filterRadiusRatio,
      optimizer_kind: s.optimizerKind,
      move_limit: s.moveLimit,
      max_iterations: s.maxIterations,
      convergence_tol: 0.01,
      use_continuation: s.useContinuation,
      stress_constraint: s.stressConstraint,
      design_zones: s.designZones,
      preserve_boundary_regions: true,
      manufacturing_constraints: {
        symmetry_planes: symPlanes,
        overhang_enabled: overhangEnabled,
        build_axis: "Z",
        build_direction_sign: 1,
        max_overhang_angle_deg: 45,
        draw_direction_enabled: drawEnabled,
        draw_axis: "Z",
        draw_direction_sign: 1,
        min_member_thickness_ratio: minThickness > 1.5 ? minThickness : null,
      },
    });
    autoSwitchedJobRef.current = null;
    setActiveJobId(job.id);
    announce(`TopOpt started: ${job.id}`);
  };

  const handlePromoteAndValidateFem = async () => {
    if (!canSubmit || !activeJobId || !activeGeometryId) return;
    if (!originalSourceRef.current) {
      originalSourceRef.current = { geometryId: activeGeometryId, meshId: activeMeshId };
    }
    const promoted = await promoteMutation.mutateAsync({
      jobId: activeJobId,
      unitSystem: s.unitSystem,
      axisConvention: activeGeometry?.axis_convention ?? "Z_up",
    });
    const preferredElement: ElementType = healthQuery.data?.gmsh_available ? "C3D10" : "H8";
    let validatedMesh;
    try {
      validatedMesh = await meshMutation.mutateAsync({
        geometryId: promoted.id,
        elementType: preferredElement,
        quality: meshQuality,
      });
    } catch {
      validatedMesh = await meshMutation.mutateAsync({
        geometryId: promoted.id,
        elementType: "H8",
        quality: meshQuality,
      });
    }
    setActiveGeometryId(promoted.id);
    setActiveMeshId(validatedMesh.id);
    s.setStudyMode("static_fem");
    pp.setActiveTorsionAxis(
      inferTorsionAxis(
        s.loadCases,
        s.regions,
        s.patchMetadata,
        promoted.diagnostics.bounds,
        s.bandSection,
      ),
    );
    const femJob = await femMutation.mutateAsync({
      geometry_id: promoted.id,
      mesh_id: validatedMesh.id,
      unit_system: s.unitSystem,
      material: {
        preset_id: s.materialPresetId,
        relative_density: coreRelativeDensity,
        shell_fraction: shellFraction,
        infill_pattern: s.infillPattern,
      },
      regions: s.regions.map(({ id, name, selector }) => ({ id, name, selector })),
      supports: s.supports,
      load_cases: s.loadCases,
      element_type: validatedMesh.element_type,
      solver_kind: s.solverKind,
      section_band: compileSectionBand(s.bandSection, promoted.diagnostics.bounds),
      soft_springs: s.softSprings,
    });
    autoSwitchedJobRef.current = null;
    setActiveJobId(femJob.id);
    announce(`FEM validation started on optimized part: ${femJob.id}`);
  };

  const handleResetToOriginal = () => {
    const orig = originalSourceRef.current;
    if (orig) {
      setActiveGeometryId(orig.geometryId);
      if (orig.meshId) {
        setActiveMeshId(orig.meshId);
      }
      originalSourceRef.current = null;
    }
    setActiveJobId(null);
    pp.setProbeReading(null);
    pp.clearMeasurePoints();
    pp.setDeformedExtentSummary(null);
    setViewportMode("setup");
  };

  const busy =
    promoteMutation.isPending ||
    meshMutation.isPending ||
    femMutation.isPending ||
    topoptMutation.isPending ||
    (activeJob !== null &&
      !["completed", "cancelled", "failed"].includes(
        liveStream.status ?? activeJob.status,
      ));

  const displayProgress = activeJob
    ? Math.max(liveStream.progress || 0, activeJob.progress || 0)
    : 0;
  const displayMessage = liveStream.message || activeJob?.message || "";

  const bboxDiag = activeGeometry
    ? Math.hypot(
        activeGeometry.diagnostics.bounds.max_corner[0] -
          activeGeometry.diagnostics.bounds.min_corner[0],
        activeGeometry.diagnostics.bounds.max_corner[1] -
          activeGeometry.diagnostics.bounds.min_corner[1],
        activeGeometry.diagnostics.bounds.max_corner[2] -
          activeGeometry.diagnostics.bounds.min_corner[2],
      )
    : 0;

  const primaryLc = femSummary.data?.load_case_results[0] ?? null;
  const isLargeDisplacement =
    primaryLc !== null &&
    bboxDiag > 0 &&
    primaryLc.displacement_stats.max_value > 0.05 * bboxDiag;
  const sf = primaryLc?.min_safety_factor ?? null;
  const safetyStatus =
    sf === null
      ? null
      : sf >= 2.0
        ? { label: t("safetySafe"), variant: "success" as const, Icon: CheckCircle2 }
        : sf >= 1.0
          ? { label: t("safetyWarn"), variant: "warning" as const, Icon: AlertTriangle }
          : { label: t("safetyDanger"), variant: "destructive" as const, Icon: ShieldAlert };

  const activeError =
    promoteMutation.error ??
    meshMutation.error ??
    femMutation.error ??
    topoptMutation.error;

  const triggerDownload = (href: string) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="space-y-3">
      {/* Checklist if missing something */}
      {!canSubmit && (
        <Card className="space-y-1.5 text-xs">
          <CardTitle>Antes de calcular</CardTitle>
          {!hasGeometry && (
            <button
              type="button"
              onClick={() => setWizardStep(1)}
              className="block w-full text-left text-amber-300 underline cursor-pointer"
            >
              • Faltan la pieza y malla (Paso 1)
            </button>
          )}
          {!hasFixed && (
            <button
              type="button"
              onClick={() => setWizardStep(2)}
              className="block w-full text-left text-amber-300 underline cursor-pointer"
            >
              • Falta elegir al menos 1 cara fija (Paso 2)
            </button>
          )}
          {totalLoads === 0 && (
            <button
              type="button"
              onClick={() => setWizardStep(3)}
              className="block w-full text-left text-amber-300 underline cursor-pointer"
            >
              • Falta aplicar una fuerza o torque (Paso 3)
            </button>
          )}
          {needsSecondWringLoad && (
            <button
              type="button"
              onClick={() => setWizardStep(3)}
              className="block w-full text-left text-amber-300 underline cursor-pointer"
            >
              {t("wringNeedsTwoLoads")}
            </button>
          )}
        </Card>
      )}

      {/* Primary Action Card */}
      <Card className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs"
            disabled={!canSubmit || preflightMutation.isPending || busy}
            onClick={() => void handleRunPreflight()}
            data-testid="preflight-btn"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>{preflightMutation.isPending ? "..." : t("preflightBtn")}</span>
          </Button>
          <HelpTip topic={t("preflightBtn")} text={t("helpPreflight")} />
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs"
            disabled={!canSubmit || convergenceMutation.isPending || busy}
            onClick={() => void handleRunConvergence()}
            data-testid="mesh-convergence-btn"
          >
            <span>
              {convergenceMutation.isPending
                ? t("convergenceRunning")
                : t("convergenceBtn")}
            </span>
          </Button>
          <HelpTip topic={t("convergenceBtn")} text={t("helpConvergence")} />
        </div>

        {convergenceMutation.isError && (
          <div
            role="alert"
            className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[10px] text-red-400"
          >
            {convergenceMutation.error.message}
          </div>
        )}

        {convergenceMutation.data && (
          <MeshConvergencePanel report={convergenceMutation.data} />
        )}

        {preflightMutation.data && (
          <div
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 text-[10px] space-y-1.5"
            data-testid="preflight-panel"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[11px]">{t("preflightTitle")}</span>
              <Badge
                variant={
                  !preflightMutation.data.is_ready
                    ? "destructive"
                    : preflightMutation.data.checks.some((c) => c.severity === "warning")
                      ? "warning"
                      : "success"
                }
              >
                {!preflightMutation.data.is_ready
                  ? t("preflightBlocked")
                  : preflightMutation.data.checks.some((c) => c.severity === "warning")
                    ? t("preflightWarnings")
                    : t("preflightReady")}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-1 font-mono-tech text-[var(--text-muted)]">
              <span>DOFs: {preflightMutation.data.free_dofs.toLocaleString()}</span>
              <span>RAM ≈ {preflightMutation.data.estimated_memory_mb.toFixed(1)} MB</span>
              <span>SJ mín: {preflightMutation.data.min_scaled_jacobian.toFixed(3)}</span>
              <span>Asp máx: {preflightMutation.data.max_aspect_ratio.toFixed(2)}</span>
              <span>Modos ríg.: {preflightMutation.data.unrestrained_rigid_modes}</span>
              <span>{preflightMutation.data.recommended_solver}</span>
            </div>
            <ul className="space-y-0.5 border-t border-[var(--border-subtle)] pt-1">
              {preflightMutation.data.checks.map((chk) => (
                <li
                  key={chk.code}
                  className={
                    chk.severity === "blocking"
                      ? "text-red-300"
                      : chk.severity === "warning"
                        ? "text-amber-300"
                        : "text-emerald-300"
                  }
                >
                  • <span className="font-semibold">{chk.title}:</span> {chk.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <Button
            className="flex-1 h-9 text-xs"
            disabled={!canSubmit || busy}
            onClick={() => void handleCalculateFem()}
            data-testid="wizard-run-fem-btn"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? "Calculando..." : t("calcFemBtn")}</span>
          </Button>
          <HelpTip topic={t("calcFemBtn")} text={t("helpCalcFem")} />
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1">
              <span>Peso objetivo TopOpt:</span>
              <HelpTip topic={t("targetVolume")} text={t("helpTargetVolume")} />
            </span>
            <span className="font-mono-tech font-semibold">
              {(s.targetVolumeFraction * 100).toFixed(0)}%
            </span>
          </div>
          <Slider
            min={0.2}
            max={0.8}
            step={0.05}
            value={[s.targetVolumeFraction]}
            onValueChange={([v]) => s.setTopOptField("targetVolumeFraction", v)}
            aria-label={t("targetVolume")}
          />
          <details className="text-[10px]" data-testid="manufacturing-constraints-panel">
            <summary className="cursor-pointer font-medium text-[var(--text-secondary)]">
              Restricciones de fabricación (3D / CNC)
            </summary>
            <div className="mt-1.5 space-y-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
              <div className="flex items-center justify-between">
                <span>Simetría:</span>
                <div className="flex gap-1">
                  {(["X", "Y", "Z"] as const).map((ax) => {
                    const active = symPlanes.includes(ax);
                    return (
                      <button
                        key={ax}
                        type="button"
                        onClick={() =>
                          setSymPlanes((prev) =>
                            prev.includes(ax) ? prev.filter((p) => p !== ax) : [...prev, ax],
                          )
                        }
                        className={`rounded border px-1.5 py-0.5 font-mono-tech cursor-pointer ${
                          active
                            ? "border-sky-500/60 bg-sky-500/20 text-sky-200"
                            : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        {ax}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Voladizo máx. 45° (Impresión 3D)</span>
                <input
                  type="checkbox"
                  checked={overhangEnabled}
                  onChange={(e) => setOverhangEnabled(e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Dirección desmolde / CNC (+Z)</span>
                <input
                  type="checkbox"
                  checked={drawEnabled}
                  onChange={(e) => setDrawEnabled(e.target.checked)}
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <span>Espesor mín. (ratio)</span>
                <span className="font-mono-tech">{minThickness.toFixed(1)}×</span>
              </div>
              <Slider
                min={1.5}
                max={4.0}
                step={0.5}
                value={[minThickness]}
                onValueChange={([v]) => setMinThickness(v)}
                aria-label="Espesor mínimo TopOpt"
              />
            </div>
          </details>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              disabled={!canSubmit || busy}
              onClick={() => void handleCalculateTopOpt()}
              data-testid="wizard-run-topopt-btn"
            >
              <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>{t("calcTopOptBtn")}</span>
            </Button>
            <HelpTip topic={t("calcTopOptBtn")} text={t("helpCalcTopOpt")} />
          </div>
        </div>

        {activeError && (
          <div
            role="alert"
            className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-400"
          >
            {activeError.message}
          </div>
        )}

        {activeJob && (
          <div className="space-y-1 text-[11px]">
            <div className="flex items-center justify-between font-mono-tech">
              <span>{(liveStream.status ?? activeJob.status).toUpperCase()}</span>
              <span>{Math.round(displayProgress * 100)}%</span>
            </div>
            <progress
              value={displayProgress}
              max={1}
              className="h-1.5 w-full overflow-hidden rounded accent-[var(--accent-primary)]"
            />
            {displayMessage && (
              <div className="truncate text-[10px] text-[var(--text-muted)]">
                {displayMessage}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Safety Semaphore & Simple Deformation Controls */}
      {isFemCompleted && primaryLc && (
        <Card className="space-y-3" data-testid="wizard-fem-results-card">
          {safetyStatus && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Badge variant={safetyStatus.variant}>
                  <safetyStatus.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{safetyStatus.label}</span>
                </Badge>
                <HelpTip topic={safetyStatus.label} text={t("helpSafetyStatus")} />
              </div>
              <div className="flex items-center gap-1 font-mono-tech text-xs font-semibold">
                <span>SF: {primaryLc.min_safety_factor.toFixed(2)}</span>
                <HelpTip topic="SF" text={t("helpSafetyFactor")} />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-[11px] rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2">
            <div>
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Tensión máx.</span>
                <HelpTip topic="Tensión máx." text={t("helpMaxStress")} />
              </div>
              <div className="font-mono-tech font-semibold text-xs">
                {primaryLc.von_mises_stats.max_value.toFixed(1)}{" "}
                {primaryLc.von_mises_stats.unit}
              </div>
              {infillEst && activeMaterial && (
                <div className="text-[10px] text-[var(--text-muted)]">
                  Lím: {infillEst.effectiveYieldStrength.toFixed(1)} {activeMaterial.stress_unit}
                </div>
              )}
            </div>
            <div>
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Deformación máx.</span>
                <HelpTip topic="Deformación máx." text={t("helpMaxDeform")} />
              </div>
              <div className="font-mono-tech font-semibold text-xs">
                {primaryLc.displacement_stats.max_value.toPrecision(3)}{" "}
                {primaryLc.displacement_stats.unit}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                {pp.deformMode === "real"
                  ? "Escala real 1×"
                  : `Visual ×${pp.lastAppliedScaleFactor.toFixed(1)}`}
              </div>
            </div>
            {infillEst && (
              <div className="col-span-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[10px]">
                <span className="text-[var(--text-muted)]">
                  {t("estimatedWeightLabel")} ({Math.round(infillEst.effectiveRelativeDensity * 100)}%):
                </span>
                <span className="font-mono-tech font-semibold text-emerald-300">
                  {formatMass(infillEst.effectiveMassG)}
                </span>
              </div>
            )}
            {pp.deformedExtentSummary && (
              <div className="col-span-2 flex items-center justify-between gap-1 border-t border-[var(--border-subtle)] pt-1 text-[10px] font-mono-tech text-[var(--text-muted)]">
                <span className="truncate">
                  Medidas reales 1×: {pp.deformedExtentSummary.defSize[0].toFixed(2)} ×{" "}
                  {pp.deformedExtentSummary.defSize[1].toFixed(2)} ×{" "}
                  {pp.deformedExtentSummary.defSize[2].toFixed(2)}{" "}
                  {pp.deformedExtentSummary.unit}
                </span>
                <HelpTip topic="Medidas reales 1×" text={t("helpDeformedDims")} />
              </div>
            )}
          </div>

          {isLargeDisplacement && (
            <div
              role="note"
              className="flex items-start justify-between gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[10px] leading-snug text-amber-200"
            >
              <span>{t("largeDisplacementWarn")}</span>
              <HelpTip topic="Deformación grande" text={t("helpLargeDisplacement")} />
            </div>
          )}

          {sf !== null && sf < 1.0 && (
            <div
              role="note"
              data-testid="yield-exceeded-warn"
              className="flex items-start justify-between gap-1.5 rounded border border-red-500/40 bg-red-500/10 p-2 text-[10px] leading-snug text-red-200"
            >
              <span>{t("yieldExceededWarn")}</span>
              <HelpTip topic="Límite superado" text={t("helpYieldExceeded")} />
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <span>{t("colorMapTitle")}</span>
              <HelpTip topic={t("colorMapTitle")} text={t("helpColorMapFields")} />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["von_mises", "Tensiones"],
                  ["displacement_magnitude", "Deformación"],
                  ["safety_factor", "Seguridad"],
                ] as [ScalarFieldName, string][]
              ).map(([field, label]) => (
                <Button
                  key={field}
                  variant={pp.scalarField === field ? "default" : "secondary"}
                  size="sm"
                  onClick={() => pp.setScalarField(field)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label htmlFor={deformSwId} className="mb-0">
                  {t("showDeform")}
                </Label>
                <HelpTip topic={t("showDeform")} text={t("helpShowDeform")} />
              </div>
              <Switch
                id={deformSwId}
                checked={pp.deformEnabled}
                onCheckedChange={pp.setDeformEnabled}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label htmlFor={ghostSwId} className="mb-0">
                  {t("showWireframeMesh")}
                </Label>
                <HelpTip topic={t("showWireframeMesh")} text={t("helpGhostWireframe")} />
              </div>
              <Switch
                id={ghostSwId}
                checked={pp.showGhostWireframe}
                onCheckedChange={pp.setShowGhostWireframe}
                data-testid="toggle-ghost-wireframe"
              />
            </div>

            {pp.deformEnabled && (
              <>
                <div className="space-y-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <span>{t("deformScale")}:</span>
                      <HelpTip topic={t("deformScale")} text={t("helpExaggerateDeform")} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {pp.deformMode !== "real" && (
                        <span className="font-mono-tech text-[10px] text-amber-300">
                          ×{pp.lastAppliedScaleFactor.toFixed(1)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => pp.setDeformMode("real")}
                        data-testid="deform-real-btn"
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                          pp.deformMode === "real"
                            ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                            : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {t("deformReal")}
                      </button>
                    </div>
                  </div>
                  <Slider
                    min={0}
                    max={25}
                    step={1}
                    value={[pp.deformMode === "real" ? 0 : Math.max(1, pp.visualAmplitudePct)]}
                    onValueChange={([v]) => {
                      if (v <= 0) {
                        pp.setDeformMode("real");
                      } else {
                        pp.setVisualAmplitudePct(v);
                        pp.setDeformMode("auto");
                      }
                    }}
                    aria-label={t("deformScale")}
                    data-testid="deform-exaggeration-slider"
                  />
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>{t("deformReal")}</span>
                    <span>Exagerada →</span>
                  </div>
                </div>

                {pp.activeTorsionAxis !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <Label htmlFor={rotationalSwId} className="mb-0">
                        {t("rotationalWarpLabel")}
                      </Label>
                      <HelpTip topic={t("rotationalWarpLabel")} text={t("helpRotationalWarp")} />
                    </div>
                    <Switch
                      id={rotationalSwId}
                      checked={pp.rotationalWarpEnabled}
                      onCheckedChange={pp.setRotationalWarpEnabled}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <Label htmlFor={animSwId} className="mb-0">
                      {t("animateDeform")}
                    </Label>
                    <HelpTip topic={t("animateDeform")} text={t("helpAnimateDeform")} />
                  </div>
                  <Switch
                    id={animSwId}
                    checked={pp.animateDeform}
                    onCheckedChange={pp.setAnimateDeform}
                  />
                </div>
              </>
            )}
          </div>

          {femSummary.data?.telemetry && (
            <details
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 text-[10px]"
              data-testid="solver-telemetry-details"
            >
              <summary className="flex cursor-pointer items-center justify-between font-semibold text-[var(--text-muted)]">
                <span>{t("solverTelemetryTitle")}</span>
                <HelpTip topic={t("solverTelemetryTitle")} text={t("helpSolverTelemetry")} />
              </summary>
              <div className="mt-1.5 grid grid-cols-2 gap-1 font-mono-tech text-[var(--text-muted)]">
                <span>Solver: {femSummary.data.telemetry.solver_used}</span>
                <span>
                  Elem: {femSummary.data.telemetry.element_type}
                  {femSummary.data.telemetry.element_type === "H8"
                    ? ` (${femSummary.data.telemetry.h8_formulation})`
                    : ""}
                </span>
                <span>DOFs: {femSummary.data.telemetry.free_dofs.toLocaleString()}</span>
                <span>Iters: {femSummary.data.telemetry.iterations}</span>
                <span>
                  Res: {femSummary.data.telemetry.relative_residual.toExponential(2)}
                </span>
                <span>
                  κ≈{femSummary.data.telemetry.condition_estimate.toExponential(1)}
                </span>
                <span>Tiempo: {femSummary.data.telemetry.solve_time_ms.toFixed(1)} ms</span>
                <span>Ver: v{femSummary.data.telemetry.engine_version}</span>
              </div>
            </details>
          )}

          {activeJobId &&
            femSummary.data?.load_case_results.map((lc) =>
              lc.reactions ? (
                <ReactionsTableCard
                  key={`rxn-${lc.load_case_id}`}
                  jobId={activeJobId}
                  reactions={lc.reactions}
                />
              ) : null,
            )}

          {activeJobId && femSummary.data?.load_case_results[0] && (
            <>
              <ScientificPostCard
                jobId={activeJobId}
                loadCaseId={
                  pp.activeLoadCaseId ?? femSummary.data.load_case_results[0].load_case_id
                }
              />
              <FatigueAnalysisCard
                jobId={activeJobId}
                availableLoadCaseIds={femSummary.data.load_case_results.map((lc) => lc.load_case_id)}
              />
            </>
          )}

          <ModalBucklingCard
            buildRequest={() =>
              activeMesh ? buildPayloadBase(activeMesh.id, activeMesh.element_type) : null
            }
          />

          <ParametricParetoPanel
            buildRequest={() =>
              activeMesh ? buildPayloadBase(activeMesh.id, activeMesh.element_type) : null
            }
          />

          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={handleResetToOriginal}
            data-testid="reset-fem-results-btn"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("resetPartBtn")}</span>
          </Button>
        </Card>
      )}

      {isTopOptCompleted && topoptSummary.data && activeJobId && (
        <Card className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Pieza Optimizada</CardTitle>
            <Badge
              variant={
                topoptSummary.data.revalidation_status === "verified"
                  ? "success"
                  : topoptSummary.data.revalidation_status === "failed"
                    ? "destructive"
                    : "warning"
              }
            >
              {topoptSummary.data.revalidation_status === "verified"
                ? "Verificado"
                : topoptSummary.data.revalidation_status === "failed"
                  ? "Falló"
                  : "Pendiente re-validación"}
            </Badge>
          </div>
          {(topoptSummary.data.pnorm_stress_value != null ||
            topoptSummary.data.true_peak_von_mises != null) && (
            <div className="grid grid-cols-2 gap-1 font-mono-tech text-[10px]">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1.5">
                <div className="text-[var(--text-muted)]">P-norm global</div>
                <div>{topoptSummary.data.pnorm_stress_value?.toFixed(2) ?? "—"}</div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1.5">
                <div className="text-[var(--text-muted)]">Pico real vM</div>
                <div>{topoptSummary.data.true_peak_von_mises?.toFixed(2) ?? "—"}</div>
              </div>
            </div>
          )}
          {topoptSummary.data.revalidation && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1.5 text-[10px]">
              {topoptSummary.data.revalidation.message}
            </div>
          )}
          {topoptSummary.data.weight_savings && (
            <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2 text-emerald-300 font-mono-tech">
              Masa ahorrada: {topoptSummary.data.weight_savings.mass_saved_g.toFixed(1)} g
              (−{topoptSummary.data.weight_savings.mass_reduction_percent.toFixed(1)}%)
            </div>
          )}
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            disabled={revalidating}
            onClick={() => {
              setRevalidating(true);
              void apiClient
                .revalidateTopOptJob(
                  activeJobId,
                  activeMaterial?.yield_strength ?? 250,
                )
                .then(() => topoptSummary.refetch())
                .finally(() => setRevalidating(false));
            }}
            data-testid="revalidate-topopt-gate-btn"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {revalidating ? "Re-validando..." : "Re-validar diseño (Puerta FEM)"}
            </span>
          </Button>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              className="flex-1"
              disabled={!canSubmit || busy}
              onClick={() => void handlePromoteAndValidateFem()}
              data-testid="validate-optimized-fem-btn"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("validateOptimizedFemBtn")}</span>
            </Button>
            <HelpTip
              topic={t("validateOptimizedFemBtn")}
              text={t("helpValidateOptimizedFem")}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() =>
              triggerDownload(`/api/v1/jobs/${activeJobId}/reconstructed-stl`)
            }
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("downloadStl")}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={handleResetToOriginal}
            data-testid="reset-results-btn"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("resetPartBtn")}</span>
          </Button>
        </Card>
      )}
    </div>
  );
}
