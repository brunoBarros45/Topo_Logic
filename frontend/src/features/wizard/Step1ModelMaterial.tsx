import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Box, CheckCircle2, FileUp, ShieldAlert } from "lucide-react";
import { useId, useMemo, useRef, useState, type DragEvent } from "react";

import { apiClient } from "@/api/apiClient";
import {
  queryKeys,
  useGenerateMeshMutation,
  useGeometriesQuery,
  useHealthQuery,
  useMaterialsQuery,
  useMeshesQuery,
  useMeshEstimateQuery,
  useUploadGeometryMutation,
} from "@/api/queries";
import { MaterialEditorCard } from "@/features/materials/MaterialEditorCard";
import { MeshQualityCard } from "@/features/meshing/MeshQualityCard";
import type { ElementType, InfillPattern, MeshQuality, UnitSystem } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { computeInfillEstimate, formatMass } from "@/engine/infillModel";
import { useT } from "@/i18n/useT";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

const QUALITY_OPTIONS: { id: MeshQuality; labelKey: "qualityCoarse" | "qualityMedium" | "qualityFine" | "qualityUltra" }[] = [
  { id: "coarse", labelKey: "qualityCoarse" },
  { id: "medium", labelKey: "qualityMedium" },
  { id: "fine", labelKey: "qualityFine" },
  { id: "ultra", labelKey: "qualityUltra" },
];

export function Step1ModelMaterial() {
  const t = useT();
  const {
    activeProjectId,
    activeGeometryId,
    activeMeshId,
    meshQuality,
    showMeshOverlay,
    setActiveGeometryId,
    setActiveMeshId,
    setMeshQuality,
    setShowMeshOverlay,
    setViewportMode,
    announce,
  } = useWorkspaceStore();

  const unitSystem = useStudyBuilderStore((s) => s.unitSystem);
  const materialPresetId = useStudyBuilderStore((s) => s.materialPresetId);
  const infillPercent = useStudyBuilderStore((s) => s.infillPercent);
  const shellThicknessMm = useStudyBuilderStore((s) => s.shellThicknessMm);
  const infillPattern = useStudyBuilderStore((s) => s.infillPattern);
  const setStudyUnitSystem = useStudyBuilderStore((s) => s.setUnitSystem);
  const setMaterialPresetId = useStudyBuilderStore((s) => s.setMaterialPresetId);
  const setInfillPercent = useStudyBuilderStore((s) => s.setInfillPercent);
  const setShellThicknessMm = useStudyBuilderStore((s) => s.setShellThicknessMm);
  const setInfillPattern = useStudyBuilderStore((s) => s.setInfillPattern);
  const resetStudy = useStudyBuilderStore((s) => s.resetStudy);

  const healthQuery = useHealthQuery();
  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const meshesQuery = useMeshesQuery(activeProjectId);
  const materialsQuery = useMaterialsQuery(unitSystem);
  const uploadMutation = useUploadGeometryMutation(activeProjectId);
  const meshMutation = useGenerateMeshMutation(activeProjectId);

  const qc = useQueryClient();
  const [dragging, setDragging] = useState(false);
  const [loadingTpl, setLoadingTpl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleLoadTemplate = async (templateId: string) => {
    if (!activeProjectId) return;
    setLoadingTpl(templateId);
    try {
      const res = await apiClient.instantiateTemplate(activeProjectId, templateId);
      resetStudy();
      setMaterialPresetId(res.recommended_material);
      setActiveGeometryId(res.geometry_id);
      setActiveMeshId(res.mesh_id);
      setViewportMode("setup");
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.geometries(activeProjectId) }),
        qc.invalidateQueries({ queryKey: queryKeys.meshes(activeProjectId) }),
      ]);
      announce(`Plantilla cargada: ${templateId}`);
    } finally {
      setLoadingTpl(null);
    }
  };
  const unitSelectId = useId();
  const meshToggleId = useId();

  const preferredElement: ElementType = healthQuery.data?.gmsh_available ? "C3D10" : "H8";
  const meshEstimateQuery = useMeshEstimateQuery(
    activeProjectId,
    activeGeometryId,
    preferredElement,
    meshQuality,
  );

  const geometries = useMemo(() => geometriesQuery.data ?? [], [geometriesQuery.data]);
  const activeGeometry = geometries.find((g) => g.id === activeGeometryId) ?? null;
  const activeMaterial =
    (materialsQuery.data ?? []).find((m) => m.id === materialPresetId) ?? null;
  const infillEst = useMemo(() => {
    if (!activeGeometry || !activeMaterial) return null;
    return computeInfillEstimate({
      volume: activeGeometry.diagnostics.volume,
      surfaceArea: activeGeometry.diagnostics.surface_area,
      unitSystem,
      densityKgM3: activeMaterial.density_kg_m3,
      youngsModulus: activeMaterial.youngs_modulus,
      yieldStrength: activeMaterial.yield_strength,
      infillPercent,
      shellThicknessMm,
      pattern: infillPattern,
    });
  }, [
    activeGeometry,
    activeMaterial,
    unitSystem,
    infillPercent,
    shellThicknessMm,
    infillPattern,
  ]);

  const meshes = useMemo(
    () =>
      (meshesQuery.data ?? []).filter(
        (m) => !activeGeometryId || m.geometry_id === activeGeometryId,
      ),
    [meshesQuery.data, activeGeometryId],
  );
  const activeMesh =
    meshes.find((m) => m.id === activeMeshId && m.geometry_id === activeGeometryId) ?? null;

  const runAutoMesh = async (
    geometryId: string,
    quality: MeshQuality,
    elType: ElementType = preferredElement,
  ) => {
    try {
      const created = await meshMutation.mutateAsync({
        geometryId,
        elementType: elType,
        quality,
      });
      if (useWorkspaceStore.getState().activeGeometryId !== geometryId) return;
      setActiveMeshId(created.id);
      announce(`${t("meshSectionTitle")}: ${created.element_count} ${created.element_type}`);
    } catch {
      // Fallback to H8 automatically if Gmsh fails on degenerate user geometry
      if (elType !== "H8") {
        const fallback = await meshMutation.mutateAsync({
          geometryId,
          elementType: "H8",
          quality,
        });
        if (useWorkspaceStore.getState().activeGeometryId !== geometryId) return;
        setActiveMeshId(fallback.id);
      }
    }
  };

  const handleFile = async (file: File | undefined | null) => {
    if (!file || !activeProjectId) return;
    const uploaded = await uploadMutation.mutateAsync({
      file,
      unitSystem,
      axisConvention: "Z_up",
      autoRepair: true,
    });
    resetStudy();
    const pp = usePostProcessStore.getState();
    pp.setProbeReading(null);
    pp.clearMeasurePoints();
    pp.setDeformedExtentSummary(null);
    pp.setActiveLoadCaseId(null);
    pp.setActiveTorsionAxis(null);
    setActiveGeometryId(uploaded.id);
    setViewportMode("setup");
    announce(`${t("uploadTitle")}: ${uploaded.filename}`);
    if (uploaded.diagnostics.is_watertight) {
      await runAutoMesh(uploaded.id, meshQuality, preferredElement);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handleFile(e.dataTransfer.files[0]);
  };

  const handleQualityClick = async (q: MeshQuality) => {
    setMeshQuality(q);
    if (activeGeometryId && activeGeometry?.diagnostics.is_watertight) {
      await runAutoMesh(activeGeometryId, q, preferredElement);
    }
  };

  return (
    <div className="space-y-3">
      {/* 1. Drag & Drop Geometry */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <CardTitle>{t("uploadTitle")}</CardTitle>
            <HelpTip topic={t("unitSystem")} text={t("helpUnitSystem")} />
          </div>
          <div className="w-32">
            <label htmlFor={unitSelectId} className="visually-hidden">
              {t("unitSystem")}
            </label>
            <NativeSelect
              id={unitSelectId}
              value={unitSystem}
              onChange={(e) => setStudyUnitSystem(e.target.value as UnitSystem)}
            >
              <option value="mm_N_MPa">mm / N / MPa</option>
              <option value="m_N_Pa">m / N / Pa</option>
            </NativeSelect>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-3 text-center transition-colors ${
            dragging
              ? "border-[var(--accent-primary)] bg-sky-500/10"
              : "border-[var(--border-subtle)] bg-[var(--bg-app)]"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".stl,.obj,.ply,.step,.stp"
            className="visually-hidden"
            aria-label={t("uploadAction")}
            data-testid="geometry-file-input"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <FileUp
            className="mx-auto mb-1 h-5 w-5 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <p className="text-[11px] text-[var(--text-muted)] mb-2">{t("uploadHint")}</p>
          <Button
            variant="secondary"
            size="sm"
            disabled={!activeProjectId || uploadMutation.isPending}
            onClick={() => fileInputRef.current?.click()}
            data-testid="wizard-upload-btn"
          >
            {uploadMutation.isPending ? "..." : t("uploadAction")}
          </Button>
          <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-left">
            <div className="mb-1 text-[10px] text-[var(--text-muted)]">
              Plantillas guiadas (1 clic):
            </div>
            <div className="grid grid-cols-2 gap-1">
              {[
                { id: "bracket_3dprint", label: "Soporte L 3D" },
                { id: "torsion_shaft", label: "Eje torsión" },
                { id: "slender_column", label: "Columna pandeo" },
                { id: "bolted_plate", label: "Placa Kirsch" },
              ].map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={!activeProjectId || loadingTpl !== null}
                  onClick={() => void handleLoadTemplate(tpl.id)}
                  data-testid={`template-btn-${tpl.id}`}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[10px] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  {loadingTpl === tpl.id ? "..." : tpl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {(uploadMutation.isError || meshMutation.isError) && (
          <div
            role="alert"
            className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-400"
          >
            {(uploadMutation.error ?? meshMutation.error)?.message}
          </div>
        )}

        {activeGeometry && (
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold truncate">{activeGeometry.filename}</span>
              {activeGeometry.diagnostics.is_watertight ? (
                <Badge variant="success">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {t("watertight")}
                </Badge>
              ) : (
                <Badge variant="warning">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {t("openMesh")}
                </Badge>
              )}
            </div>
            <div className="font-mono-tech text-[var(--text-muted)]">
              {activeGeometry.diagnostics.bounds.size[0].toFixed(1)} ×{" "}
              {activeGeometry.diagnostics.bounds.size[1].toFixed(1)} ×{" "}
              {activeGeometry.diagnostics.bounds.size[2].toFixed(1)}{" "}
              {unitSystem === "mm_N_MPa" ? "mm" : "m"}
            </div>
            {activeGeometry.diagnostics.scale_guard.is_suspicious && (
              <div
                role="status"
                className="rounded border border-amber-500/50 bg-amber-500/10 p-2 text-amber-300 space-y-1"
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("scaleWarningTitle")}</span>
                </div>
                <p className="text-[11px] leading-snug">
                  {activeGeometry.diagnostics.scale_guard.message}
                </p>
                {activeGeometry.diagnostics.scale_guard.suggested_unit_system && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setStudyUnitSystem(
                        activeGeometry.diagnostics.scale_guard.suggested_unit_system!,
                      )
                    }
                  >
                    Cambiar a {activeGeometry.diagnostics.scale_guard.suggested_unit_system}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* 2. Scale-Invariant Mesh Quality Presets */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <CardTitle>{t("meshQuality")}</CardTitle>
            <HelpTip topic={t("meshQuality")} text={t("helpMeshQuality")} />
          </div>
          <Badge variant="info">
            <Box className="h-3 w-3" aria-hidden="true" />
            <span>{preferredElement}</span>
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {QUALITY_OPTIONS.map((opt) => (
            <Button
              key={opt.id}
              variant={meshQuality === opt.id ? "default" : "secondary"}
              size="sm"
              disabled={meshMutation.isPending}
              onClick={() => void handleQualityClick(opt.id)}
              data-testid={`mesh-quality-${opt.id}`}
            >
              {t(opt.labelKey)}
            </Button>
          ))}
        </div>

        {meshEstimateQuery.data && (
          <div className="flex items-center justify-between text-[10px] font-mono-tech text-[var(--text-muted)]">
            <span>
              {t("meshEstimateLabel")}: ≈{" "}
              {meshEstimateQuery.data.estimated_element_size.toPrecision(3)}{" "}
              {meshEstimateQuery.data.length_unit}
            </span>
            <span>
              ≈ {meshEstimateQuery.data.estimated_element_count.toLocaleString()} elems
            </span>
          </div>
        )}

        {activeMesh && (
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between font-mono-tech">
              <span>
                {activeMesh.element_count.toLocaleString()} {activeMesh.element_type}
              </span>
              {activeMesh.volume_fidelity_percent != null && (
                <span className="text-emerald-400">
                  Fidelidad {activeMesh.volume_fidelity_percent.toFixed(1)}%
                </span>
              )}
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label htmlFor={meshToggleId} className="mb-0">
                  {t("showMeshOverlay")}
                </Label>
                <HelpTip topic={t("showMeshOverlay")} text={t("helpMeshOverlay")} />
              </div>
              <Switch
                id={meshToggleId}
                checked={showMeshOverlay}
                onCheckedChange={setShowMeshOverlay}
              />
            </div>
          </div>
        )}

        {activeMesh && <MeshQualityCard meshId={activeMesh.id} compact />}
      </Card>

      {/* 3. Material Cards */}
      <Card className="space-y-2">
        <div className="flex items-center gap-1">
          <CardTitle>{t("materialTitle")}</CardTitle>
          <HelpTip topic={t("materialTitle")} text={t("helpMaterial")} />
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {(materialsQuery.data ?? []).map((mat) => {
            const active = mat.id === materialPresetId;
            return (
              <button
                key={mat.id}
                type="button"
                onClick={() => setMaterialPresetId(mat.id)}
                className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--accent-primary)] bg-sky-500/15 font-semibold"
                    : "border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-elevated)]"
                }`}
              >
                <span>{mat.name}</span>
                <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                  Lím: {mat.yield_strength.toFixed(0)} {mat.stress_unit}
                </span>
              </button>
            );
          })}
        </div>

        {/* Infill / Internal Density & Estimated Printed Weight */}
        <div
          className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 text-[11px]"
          data-testid="infill-control-card"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 font-semibold">
              <span>{t("infillTitle")}</span>
              <HelpTip topic={t("infillTitle")} text={t("helpInfill")} />
            </span>
            <Badge variant={infillPercent < 100 ? "warning" : "info"}>
              {infillPercent}%
            </Badge>
          </div>

          <Slider
            min={5}
            max={100}
            step={5}
            value={[infillPercent]}
            onValueChange={([v]) => setInfillPercent(v)}
            aria-label={t("infillTitle")}
            data-testid="infill-slider"
          />

          <div className="grid grid-cols-5 gap-1">
            {[15, 20, 40, 60, 100].map((pct) => (
              <Button
                key={pct}
                type="button"
                size="sm"
                variant={infillPercent === pct ? "default" : "outline"}
                className="h-6 px-1 text-[10px]"
                onClick={() => setInfillPercent(pct)}
                data-testid={`infill-preset-${pct}`}
              >
                {pct}%
              </Button>
            ))}
          </div>

          {infillPercent < 100 && (
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <span>{t("infillPatternLabel")}:</span>
                  <HelpTip topic={t("infillPatternLabel")} text={t("helpInfillPattern")} />
                </span>
                <NativeSelect
                  value={infillPattern}
                  aria-label={t("infillPatternLabel")}
                  onChange={(e) => setInfillPattern(e.target.value as InfillPattern)}
                  className="h-6 w-28 text-[10px]"
                >
                  <option value="gyroid">Giroide</option>
                  <option value="grid">Rejilla</option>
                  <option value="honeycomb">Panal</option>
                </NativeSelect>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1 text-[var(--text-muted)]">
                  <span>{t("infillWallsLabel")}:</span>
                  <HelpTip topic={t("infillWallsLabel")} text={t("helpInfillWalls")} />
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[
                    [0, "0 mm"],
                    [0.8, "0.8 mm"],
                    [1.2, "1.2 mm"],
                    [2.0, "2.0 mm"],
                  ].map(([mm, label]) => (
                    <Button
                      key={mm}
                      type="button"
                      size="sm"
                      variant={shellThicknessMm === mm ? "default" : "outline"}
                      className="h-6 px-1 text-[10px]"
                      onClick={() => setShellThicknessMm(Number(mm))}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {infillEst && activeMaterial && (
            <div
              className="rounded border border-emerald-500/35 bg-emerald-500/10 p-2 space-y-0.5 text-[10px]"
              data-testid="part-weight-summary"
            >
              <div className="flex items-center justify-between font-semibold text-emerald-300">
                <span>{t("estimatedWeightLabel")}:</span>
                <span className="font-mono-tech text-xs">
                  {formatMass(infillEst.effectiveMassG)}
                </span>
              </div>
              {infillPercent < 100 && (
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>
                    Densidad ef.: {Math.round(infillEst.effectiveRelativeDensity * 100)}%
                  </span>
                  <span className="font-mono-tech">
                    vs {formatMass(infillEst.solidMassG)} (−{infillEst.massSavedPct.toFixed(0)}%)
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between font-mono-tech text-[var(--text-muted)]">
                <span>
                  E_ef: {infillEst.effectiveYoungsModulus.toFixed(0)} {activeMaterial.stress_unit}
                </span>
                <span>
                  Lím: {infillEst.effectiveYieldStrength.toFixed(1)} {activeMaterial.stress_unit}
                </span>
              </div>
              {infillEst.shellExceedsWall && (
                <div className="text-amber-300 leading-snug pt-0.5">
                  Las paredes cubren casi toda esta pieza delgada; bajá paredes a 0 mm para simular relleno puro.
                </div>
              )}
            </div>
          )}
        </div>

        <MaterialEditorCard />
      </Card>
    </div>
  );
}
