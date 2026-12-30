import { Columns2, Eye, Layers, Link2, RotateCcw, Ruler, X } from "lucide-react";
import { useEffect } from "react";

import { apiClient } from "@/api/apiClient";
import {
  useFemSummaryQuery,
  useGeometriesQuery,
  useJobsQuery,
  useLoadFemVtpResource,
  useLoadGlbResource,
  useLoadMeshQualityVtpResource,
  useLoadTopOptVtiResource,
  useTopOptSummaryQuery,
} from "@/api/queries";
import type { MeshQualityMetricKey } from "@/api/types";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { ColormapName } from "@/engine/colormaps";
import { sceneRegistry } from "@/engine/sceneRegistry";
import { ColorbarLegend } from "@/features/viewport/ColorbarLegend";
import { ExportToolbar } from "@/features/viewport/ExportToolbar";
import { R3fSetupViewport } from "@/features/viewport/R3fSetupViewport";
import { VtkResultsViewport } from "@/features/viewport/VtkResultsViewport";
import { SelectionBanner } from "@/features/wizard/SelectionBanner";
import { useT } from "@/i18n/useT";
import {
  usePostProcessStore,
  type ScalarFieldName,
  type TopOptViewMode,
} from "@/stores/postProcessStore";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import {
  useWorkspaceStore,
  type ViewportMode,
} from "@/stores/workspaceStore";

export function ViewportHost() {
  const t = useT();
  const {
    activeProjectId,
    activeGeometryId,
    activeMeshId,
    activeJobId,
    compareJobId,
    uiMode,
    showMeshOverlay,
    meshQualityMapActive,
    meshQualityMetric,
    viewportMode,
    cameraSyncEnabled,
    setActiveJobId,
    setCompareJobId,
    setMeshQualityMapActive,
    setMeshQualityMetric,
    setViewportMode,
    setCameraSyncEnabled,
  } = useWorkspaceStore();

  const pp = usePostProcessStore();

  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const jobsQuery = useJobsQuery(activeProjectId);
  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;
  const activeJob = jobsQuery.data?.find((j) => j.id === activeJobId) ?? null;

  const isCompleted = activeJob?.status === "completed";
  const isFemCompleted = isCompleted && activeJob?.study_type === "static_fem";
  const isTopOptCompleted =
    isCompleted && activeJob?.study_type === "topology_optimization";

  const femSummaryQuery = useFemSummaryQuery(activeJobId, isFemCompleted);
  const topoptSummaryQuery = useTopOptSummaryQuery(activeJobId, isTopOptCompleted);

  useEffect(() => {
    const lcs = femSummaryQuery.data?.load_case_results ?? [];
    if (
      lcs.length > 0 &&
      (!pp.activeLoadCaseId || !lcs.some((c) => c.load_case_id === pp.activeLoadCaseId))
    ) {
      pp.setActiveLoadCaseId(lcs[0].load_case_id);
    }
  }, [femSummaryQuery.data, pp]);

  // Smooth CAD GLB is primary for intuitive face picking
  const geomGlbKey = activeGeometryId ? `geom-glb:${activeGeometryId}` : null;
  useLoadGlbResource({
    key: geomGlbKey,
    fetcher: activeGeometryId
      ? () => apiClient.fetchGeometryPreviewGlb(activeGeometryId)
      : null,
    enabled: Boolean(geomGlbKey),
  });

  // Volumetric mesh exterior GLB for optional mesh overlay or fallback picking
  const meshGlbKey = activeMeshId ? `mesh-glb:${activeMeshId}` : null;
  useLoadGlbResource({
    key: meshGlbKey,
    fetcher: activeMeshId ? () => apiClient.fetchMeshSurfaceGlb(activeMeshId) : null,
    enabled: Boolean(meshGlbKey && (showMeshOverlay || !geomGlbKey)),
  });

  const setupKey = geomGlbKey ?? meshGlbKey;

  const reconstructedGlbKey =
    isTopOptCompleted && activeJobId ? `topopt-glb:${activeJobId}` : null;
  useLoadGlbResource({
    key: reconstructedGlbKey,
    fetcher: activeJobId
      ? () => apiClient.fetchTopOptReconstructedGlb(activeJobId)
      : null,
    enabled: Boolean(
      reconstructedGlbKey && pp.topOptViewMode === "reconstructed_glb",
    ),
  });

  useLoadFemVtpResource(activeJobId, pp.activeLoadCaseId, isFemCompleted);
  useLoadTopOptVtiResource(activeJobId, isTopOptCompleted);
  useLoadMeshQualityVtpResource(activeMeshId, meshQualityMapActive);

  const completedFemJobs = (jobsQuery.data ?? []).filter(
    (j) => j.study_type === "static_fem" && j.status === "completed" && j.id !== activeJobId,
  );
  const compareSummaryQuery = useFemSummaryQuery(
    compareJobId,
    Boolean(viewportMode === "split" && compareJobId),
  );
  const compareLcId =
    compareSummaryQuery.data?.load_case_results[0]?.load_case_id ?? null;
  useLoadFemVtpResource(
    compareJobId,
    compareLcId,
    Boolean(viewportMode === "split" && compareJobId && compareLcId),
  );
  const compareKey =
    viewportMode === "split" && compareJobId && compareLcId
      ? `fem-vtp:${compareJobId}:${compareLcId}`
      : null;
  const compareRes = compareKey ? sceneRegistry.get(compareKey) : undefined;

  const qualityVtpKey =
    meshQualityMapActive && activeMeshId ? `mesh-quality-vtp:${activeMeshId}` : null;
  const qualityRes = qualityVtpKey ? sceneRegistry.get(qualityVtpKey) : undefined;
  const qualityRange: [number, number] =
    qualityRes?.kind === "vtk-fem"
      ? qualityRes.fieldRanges[meshQualityMetric] ?? [0, 1]
      : [0, 1];

  const resultsKey =
    isFemCompleted && activeJobId && pp.activeLoadCaseId
      ? `fem-vtp:${activeJobId}:${pp.activeLoadCaseId}`
      : isTopOptCompleted && activeJobId
        ? pp.topOptViewMode === "reconstructed_glb"
          ? reconstructedGlbKey
          : `topopt-vti:${activeJobId}`
        : null;

  const femRes = resultsKey ? sceneRegistry.get(resultsKey) : undefined;
  const activeLcStats = femSummaryQuery.data?.load_case_results.find(
    (c) => c.load_case_id === pp.activeLoadCaseId,
  );
  const unitLabel =
    pp.scalarField === "displacement_magnitude"
      ? activeLcStats?.displacement_stats.unit ?? "mm"
      : pp.scalarField === "equivalent_strain"
        ? activeGeometry?.unit_system === "m_N_Pa"
          ? "m/m"
          : "mm/mm"
        : pp.scalarField === "safety_factor"
          ? "SF"
          : activeLcStats?.von_mises_stats.unit ?? "MPa";

  const baseActiveRange: [number, number] =
    femRes?.kind === "vtk-fem"
      ? femRes.fieldRanges[pp.scalarField] ?? [0, 1]
      : [0, 1];
  const compareRange: [number, number] | null =
    compareRes?.kind === "vtk-fem"
      ? compareRes.fieldRanges[pp.scalarField] ?? null
      : null;
  const activeRange: [number, number] =
    viewportMode === "split" && pp.lockCompareScale && compareRange
      ? [
          Math.min(baseActiveRange[0], compareRange[0]),
          Math.max(baseActiveRange[1], compareRange[1]),
        ]
      : baseActiveRange;
  const legendMin = pp.autoRange ? activeRange[0] : pp.manualMin;
  const legendMax = pp.autoRange ? activeRange[1] : pp.manualMax;

  const axisConvention = activeGeometry?.axis_convention ?? "Z_up";
  const lengthUnit = activeGeometry?.unit_system === "m_N_Pa" ? "m" : "mm";

  const pA = pp.measurePoints[0] ?? null;
  const pB = pp.measurePoints[1] ?? null;
  const measureReadout = (() => {
    if (!pA || !pB) return null;
    const dx0 = pB.basePos[0] - pA.basePos[0];
    const dy0 = pB.basePos[1] - pA.basePos[1];
    const dz0 = pB.basePos[2] - pA.basePos[2];
    const d0 = Math.hypot(dx0, dy0, dz0);
    if (pA.disp && pB.disp) {
      const dx1 = dx0 + (pB.disp[0] - pA.disp[0]);
      const dy1 = dy0 + (pB.disp[1] - pA.disp[1]);
      const dz1 = dz0 + (pB.disp[2] - pA.disp[2]);
      const d1 = Math.hypot(dx1, dy1, dz1);
      const deltaD = d1 - d0;
      const relU = Math.hypot(
        pB.disp[0] - pA.disp[0],
        pB.disp[1] - pA.disp[1],
        pB.disp[2] - pA.disp[2],
      );
      return { d0, d1, deltaD, relU, dx0, dy0, dz0 };
    }
    return { d0, d1: null, deltaD: null, relU: null, dx0, dy0, dz0 };
  })();

  const modeButtons: readonly [ViewportMode, string, typeof Layers][] =
    uiMode === "simple"
      ? [
          ["setup", t("viewSetupShort"), Layers],
          ["results", t("viewResultsShort"), Eye],
        ]
      : [
          ["setup", t("viewSetup"), Layers],
          ["results", t("viewResults"), Eye],
          ["split", t("viewSplit"), Columns2],
        ];

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#090d13]">
      {/* Viewport Mode Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-1.5">
        <div className="flex items-center gap-1.5" role="group" aria-label="Viewport Mode">
          {modeButtons.map(([mode, label, Icon]) => (
            <Button
              key={mode}
              variant={viewportMode === mode ? "default" : "ghost"}
              size="sm"
              onClick={() => setViewportMode(mode)}
              data-testid={`viewport-mode-${mode}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{label}</span>
            </Button>
          ))}
          <div className="flex items-center gap-1 ml-1 pl-1 border-l border-[var(--border-subtle)]">
            <Button
              variant={pp.measureMode ? "default" : "ghost"}
              size="sm"
              onClick={() => {
                const next = !pp.measureMode;
                pp.setMeasureMode(next);
                if (next) {
                  useStudyBuilderStore.getState().setPickIntent(null);
                } else {
                  pp.clearMeasurePoints();
                }
              }}
              data-testid="toggle-measure-btn"
            >
              <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("measureBtn")}</span>
            </Button>
            <HelpTip topic={t("measureBtn")} text={t("helpMeasureBtn")} />
          </div>
        </div>

        <div className="flex items-center gap-3">
          {uiMode === "advanced" && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <Link2 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <Label htmlFor="cam-sync-sw" className="mb-0">
                {t("syncCamera")}
              </Label>
              <Switch
                id="cam-sync-sw"
                checked={cameraSyncEnabled}
                onCheckedChange={setCameraSyncEnabled}
              />
            </div>
          )}

          <ExportToolbar
            jobId={activeJobId}
            studyType={activeJob?.study_type ?? null}
            loadCaseId={pp.activeLoadCaseId}
            isCompleted={isCompleted}
          />
          {isCompleted && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setActiveJobId(null);
                pp.setProbeReading(null);
                pp.clearMeasurePoints();
                pp.setDeformedExtentSummary(null);
                setViewportMode("setup");
              }}
              data-testid="toolbar-reset-results-btn"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("resetShortBtn")}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Main 3D Canvas Area */}
      <div className="relative flex-1 overflow-hidden">
        <SelectionBanner />

        {(pp.measureMode || pp.measurePoints.length > 0) && (
          <div
            data-testid="measure-readout-card"
            className="absolute top-3 right-3 z-20 w-64 rounded-lg border border-sky-500/45 bg-[var(--bg-panel)]/95 p-2.5 text-[11px] shadow-xl backdrop-blur space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-sky-300">
                <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("measureBtn")}</span>
              </span>
              <div className="flex items-center gap-1">
                {pp.measurePoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => pp.clearMeasurePoints()}
                    className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] hover:bg-slate-800 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Cerrar medición"
                  onClick={() => {
                    pp.setMeasureMode(false);
                    pp.clearMeasurePoints();
                  }}
                  className="rounded p-0.5 hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {pp.measurePoints.length === 0 && (
              <p className="text-[10px] text-[var(--text-muted)]">
                Hacé clic en el punto A sobre el modelo 3D.
              </p>
            )}
            {pp.measurePoints.length === 1 && (
              <p className="text-[10px] text-sky-200">
                Punto A fijado · Hacé clic en el punto B para medir.
              </p>
            )}
            {measureReadout && (
              <div className="space-y-1 font-mono-tech text-[10px] rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Distancia inicial (d₀):</span>
                  <span className="font-semibold text-sky-300">
                    {measureReadout.d0.toFixed(3)} {lengthUnit}
                  </span>
                </div>
                <div className="text-[var(--text-muted)]">
                  ΔX {Math.abs(measureReadout.dx0).toFixed(2)} · ΔY{" "}
                  {Math.abs(measureReadout.dy0).toFixed(2)} · ΔZ{" "}
                  {Math.abs(measureReadout.dz0).toFixed(2)} {lengthUnit}
                </div>
                {measureReadout.d1 !== null && measureReadout.deltaD !== null && (
                  <>
                    <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1">
                      <span className="text-[var(--text-muted)]">Deformada real (d₁):</span>
                      <span className="font-semibold text-emerald-300">
                        {measureReadout.d1.toFixed(3)} {lengthUnit}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">Cambio Δd (1×):</span>
                      <span className="font-semibold text-amber-300">
                        {measureReadout.deltaD >= 0 ? "+" : ""}
                        {measureReadout.deltaD.toExponential(2)} {lengthUnit}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">Relativo |Δu|:</span>
                      <span>
                        {measureReadout.relU!.toPrecision(3)} {lengthUnit}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {meshQualityMapActive && activeMeshId ? (
          <>
            <div
              data-testid="mesh-quality-map-overlay"
              className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5 rounded-lg border border-sky-500/45 bg-[var(--bg-panel)]/95 px-2.5 py-1.5 text-[11px] shadow-xl backdrop-blur"
            >
              <span className="font-semibold text-sky-300">{t("meshQualityTitle")}</span>
              <div className="w-36">
                <NativeSelect
                  value={meshQualityMetric}
                  onChange={(e) =>
                    setMeshQualityMetric(e.target.value as MeshQualityMetricKey)
                  }
                  aria-label={t("meshQualityTitle")}
                >
                  <option value="scaled_jacobian">{t("metricScaledJacobian")}</option>
                  <option value="aspect_ratio">{t("metricAspectRatio")}</option>
                  <option value="element_size">{t("metricElementSize")}</option>
                </NativeSelect>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-[10px]"
                onClick={() => setMeshQualityMapActive(false)}
                data-testid="mesh-quality-map-close-btn"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>{t("meshQualityMapClose")}</span>
              </Button>
            </div>
            <VtkResultsViewport
              viewerId="vtk-mesh-quality"
              resourceKey={qualityVtpKey}
              axisConvention={axisConvention}
              overrideScalarField={meshQualityMetric}
              unitLabel={meshQualityMetric === "element_size" ? lengthUnit : ""}
              statusLabel={`${t("meshQualityTitle")} · ${
                meshQualityMetric === "scaled_jacobian"
                  ? t("metricScaledJacobian")
                  : meshQualityMetric === "aspect_ratio"
                    ? t("metricAspectRatio")
                    : t("metricElementSize")
              }`}
            />
            <ColorbarLegend
              minVal={qualityRange[0]}
              maxVal={qualityRange[1]}
              unit={meshQualityMetric === "element_size" ? lengthUnit : ""}
            />
          </>
        ) : (
          <>
            {viewportMode === "setup" && (
              <R3fSetupViewport
                viewerId="r3f-main"
                resourceKey={setupKey}
                meshOverlayKey={meshGlbKey}
                axisConvention={axisConvention}
                statusLabel={
                  activeGeometry
                    ? `${activeGeometry.filename} (${axisConvention})`
                    : null
                }
              />
            )}

            {viewportMode === "results" && (
              <>
                {isTopOptCompleted && pp.topOptViewMode === "reconstructed_glb" ? (
                  <R3fSetupViewport
                    viewerId="r3f-reconstructed"
                    resourceKey={reconstructedGlbKey}
                    axisConvention={axisConvention}
                    statusLabel="Pieza Optimizada Reconstruida (.glb)"
                    readOnly
                  />
                ) : (
                  <VtkResultsViewport
                    viewerId="vtk-main"
                    resourceKey={resultsKey}
                    axisConvention={axisConvention}
                    unitLabel={unitLabel}
                    statusLabel={
                      isFemCompleted
                        ? uiMode === "simple"
                          ? `${
                              pp.scalarField === "von_mises"
                                ? t("fieldVonMises")
                                : pp.scalarField === "displacement_magnitude"
                                  ? t("fieldDispMag")
                                  : t("fieldSafetyFactor")
                            } · Rotá con el mouse`
                          : `${t("probeHint")} · LC: ${pp.activeLoadCaseId ?? ""}`
                        : isTopOptCompleted
                          ? `VTK.js ImageMarchingCubes · ρ ≥ ${pp.densityThreshold.toFixed(2)}`
                          : "Calculá un estudio para ver los resultados en 3D"
                    }
                  />
                )}
                {isFemCompleted && (
                  <ColorbarLegend minVal={legendMin} maxVal={legendMax} unit={unitLabel} />
                )}
              </>
            )}

            {viewportMode === "split" && (
          <div className="grid h-full w-full grid-cols-2 divide-x divide-[var(--border-subtle)]">
            <div className="relative h-full w-full">
              {compareJobId && compareKey ? (
                <VtkResultsViewport
                  viewerId="vtk-split-left-compare"
                  resourceKey={compareKey}
                  axisConvention={axisConvention}
                  unitLabel={unitLabel}
                  statusLabel={`Compare: ${compareJobId.slice(0, 8)}`}
                />
              ) : (
                <R3fSetupViewport
                  viewerId="r3f-split-left"
                  resourceKey={setupKey}
                  meshOverlayKey={meshGlbKey}
                  axisConvention={axisConvention}
                  statusLabel="Pre-Process (R3F)"
                />
              )}
              {completedFemJobs.length > 0 && (
                <div className="absolute top-2 left-2 z-20 flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)]/90 px-2 py-1 text-[10px]">
                  <span className="text-[var(--text-muted)]">{t("compareJobLabel")}:</span>
                  <select
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1 py-0.5 text-[10px]"
                    value={compareJobId ?? ""}
                    onChange={(e) => setCompareJobId(e.target.value || null)}
                  >
                    <option value="">Setup (R3F)</option>
                    {completedFemJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        FEM {j.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                  {compareJobId && (
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pp.lockCompareScale}
                        onChange={(e) => pp.setLockCompareScale(e.target.checked)}
                      />
                      <span>{t("lockScaleLabel")}</span>
                    </label>
                  )}
                </div>
              )}
            </div>
            <div className="relative h-full w-full">
              {isTopOptCompleted && pp.topOptViewMode === "reconstructed_glb" ? (
                <R3fSetupViewport
                  viewerId="r3f-split-reconstructed"
                  resourceKey={reconstructedGlbKey}
                  axisConvention={axisConvention}
                  statusLabel="Pieza Optimizada Reconstruida (.glb)"
                  readOnly
                />
              ) : (
                <VtkResultsViewport
                  viewerId="vtk-split-right"
                  resourceKey={resultsKey}
                  axisConvention={axisConvention}
                  unitLabel={unitLabel}
                  statusLabel="Results (VTK.js)"
                />
              )}
              {isFemCompleted && (
                <ColorbarLegend minVal={legendMin} maxVal={legendMax} unit={unitLabel} />
              )}
            </div>
          </div>
        )}
          </>
        )}

        {/* Contextual Post-Processing Floating Inspector (Advanced Mode) */}
        {uiMode === "advanced" && viewportMode !== "setup" && isCompleted && (
          <div className="absolute top-12 left-3 z-20 w-60 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]/92 p-2.5 text-[11px] shadow-xl backdrop-blur space-y-2.5">
            {isFemCompleted && femSummaryQuery.data && (
              <>
                <div>
                  <Label htmlFor="pp-lc">Load Case</Label>
                  <NativeSelect
                    id="pp-lc"
                    value={pp.activeLoadCaseId ?? ""}
                    onChange={(e) => pp.setActiveLoadCaseId(e.target.value)}
                  >
                    {femSummaryQuery.data.load_case_results.map((c) => (
                      <option key={c.load_case_id} value={c.load_case_id}>
                        {c.load_case_id} (σmax={c.von_mises_stats.max_value.toFixed(1)})
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div>
                  <Label htmlFor="pp-field">{t("scalarField")}</Label>
                  <NativeSelect
                    id="pp-field"
                    value={pp.scalarField}
                    onChange={(e) => pp.setScalarField(e.target.value as ScalarFieldName)}
                  >
                    <option value="von_mises">{t("fieldVonMises")}</option>
                    <option value="von_mises_unaveraged">Von Mises Peak (Unavg)</option>
                    <option value="sigma_1">Principal σ₁</option>
                    <option value="sigma_2">Principal σ₂</option>
                    <option value="sigma_3">Principal σ₃</option>
                    <option value="tresca_shear">Max Shear (Tresca)</option>
                    <option value="equivalent_strain">Equivalent Strain (ε_eq)</option>
                    <option value="displacement_magnitude">{t("fieldDispMag")}</option>
                    <option value="safety_factor">{t("fieldSafetyFactor")}</option>
                  </NativeSelect>
                </div>

                <div>
                  <Label htmlFor="pp-cmap">{t("colormap")}</Label>
                  <NativeSelect
                    id="pp-cmap"
                    value={pp.colormap}
                    onChange={(e) => pp.setColormap(e.target.value as ColormapName)}
                  >
                    <option value="turbo">Turbo</option>
                    <option value="viridis">Viridis</option>
                    <option value="coolwarm">Cool-to-Warm</option>
                    <option value="plasma">Plasma</option>
                  </NativeSelect>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="flex items-center gap-1">
                      <span>{t("deformScale")}:</span>
                      <HelpTip topic={t("deformScale")} text={t("helpExaggerateDeform")} />
                    </span>
                    <div className="flex items-center gap-1.5">
                      {pp.deformMode !== "real" && (
                        <span className="font-mono-tech text-[10px] text-amber-300">
                          {pp.deformMode === "auto"
                            ? `×${pp.lastAppliedScaleFactor.toFixed(1)}`
                            : `${pp.deformScale.toFixed(0)}×`}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => pp.setDeformMode("real")}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                          pp.deformMode === "real"
                            ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                            : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-slate-800"
                        }`}
                      >
                        {t("deformReal")}
                      </button>
                    </div>
                  </div>
                  <Slider
                    min={1}
                    max={200}
                    step={1}
                    value={[
                      pp.deformMode === "real"
                        ? 1
                        : pp.deformMode === "auto"
                          ? Math.min(200, Math.max(2, Math.round(pp.lastAppliedScaleFactor)))
                          : Math.max(1, pp.deformScale),
                    ]}
                    onValueChange={([v]) => {
                      if (v <= 1) {
                        pp.setDeformMode("real");
                      } else {
                        pp.setDeformScale(v);
                      }
                    }}
                    aria-label={t("deformScale")}
                  />
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>{t("deformReal")}</span>
                    <span>Exagerada →</span>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <Label htmlFor="pp-anim" className="mb-0">
                    {t("animateDeform")}
                  </Label>
                  <Switch
                    id="pp-anim"
                    checked={pp.animateDeform}
                    onCheckedChange={pp.setAnimateDeform}
                  />
                </div>

                {pp.activeTorsionAxis !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <Label htmlFor="pp-rot-warp" className="mb-0">
                        {t("rotationalWarpLabel")}
                      </Label>
                      <HelpTip topic={t("rotationalWarpLabel")} text={t("helpRotationalWarp")} />
                    </div>
                    <Switch
                      id="pp-rot-warp"
                      checked={pp.rotationalWarpEnabled}
                      onCheckedChange={pp.setRotationalWarpEnabled}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <Label htmlFor="pp-ghost" className="mb-0">
                      {t("ghostWireframe")}
                    </Label>
                    <HelpTip topic={t("ghostWireframe")} text={t("helpGhostWireframe")} />
                  </div>
                  <Switch
                    id="pp-ghost"
                    checked={pp.showGhostWireframe}
                    onCheckedChange={pp.setShowGhostWireframe}
                  />
                </div>
              </>
            )}

            {isTopOptCompleted && (
              <>
                <div>
                  <div className="flex items-center gap-1 mb-0.5">
                    <Label htmlFor="topopt-vmode" className="mb-0">TopOpt View</Label>
                    <HelpTip topic="TopOpt View" text={t("helpTopOptViewMode")} />
                  </div>
                  <NativeSelect
                    id="topopt-vmode"
                    value={pp.topOptViewMode}
                    onChange={(e) => pp.setTopOptViewMode(e.target.value as TopOptViewMode)}
                  >
                    <option value="vti_isosurface">VTK.js Voxel Isosurface (.vti)</option>
                    <option value="reconstructed_glb">Taubin Watertight CAD (.glb)</option>
                  </NativeSelect>
                </div>

                {pp.topOptViewMode === "vti_isosurface" && (
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="flex items-center gap-1">
                        <span>{t("densityThreshold")}:</span>
                        <HelpTip topic={t("densityThreshold")} text={t("helpDensityThreshold")} />
                      </span>
                      <span className="font-mono-tech">{pp.densityThreshold.toFixed(2)}</span>
                    </div>
                    <Slider
                      min={0.1}
                      max={0.9}
                      step={0.05}
                      value={[pp.densityThreshold]}
                      onValueChange={([v]) => pp.setDensityThreshold(v)}
                      aria-label={t("densityThreshold")}
                    />
                  </div>
                )}

                {topoptSummaryQuery.data?.weight_savings && (
                  <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2 space-y-0.5 text-emerald-300">
                    <div className="font-semibold">
                      {t("massSaved")}:{" "}
                      {topoptSummaryQuery.data.weight_savings.mass_saved_g.toFixed(1)} g
                    </div>
                    <div className="font-mono-tech">
                      −{topoptSummaryQuery.data.weight_savings.mass_reduction_percent.toFixed(1)}%
                      ({topoptSummaryQuery.data.weight_savings.optimized_mass_kg.toFixed(3)} kg)
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="border-t border-[var(--border-subtle)] pt-2 space-y-1.5">
              <div className="flex items-center justify-between font-medium text-[var(--text-muted)]">
                <span className="flex items-center gap-1">
                  <span>{t("clipPlanes")}</span>
                  <HelpTip topic={t("clipPlanes")} text={t("helpClipPlanes")} />
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-5 w-5"
                  aria-label="Reset clipping"
                  onClick={() => {
                    pp.setClipAxis("clipX", { enabled: false, ratio: 0.5 });
                    pp.setClipAxis("clipY", { enabled: false, ratio: 0.5 });
                    pp.setClipAxis("clipZ", { enabled: false, ratio: 0.5 });
                  }}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                </Button>
              </div>
              {(["clipX", "clipY", "clipZ"] as const).map((axisKey) => {
                const state = pp[axisKey];
                const label = axisKey.replace("clip", "");
                return (
                  <div key={axisKey} className="flex items-center gap-2">
                    <Switch
                      checked={state.enabled}
                      onCheckedChange={(enabled) => pp.setClipAxis(axisKey, { enabled })}
                      aria-label={`Clip ${label}`}
                    />
                    <span className="w-3 font-mono-tech">{label}</span>
                    <Slider
                      disabled={!state.enabled}
                      min={0.05}
                      max={0.95}
                      step={0.05}
                      value={[state.ratio]}
                      onValueChange={([ratio]) => pp.setClipAxis(axisKey, { ratio })}
                      aria-label={`Clip ${label} ratio`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
