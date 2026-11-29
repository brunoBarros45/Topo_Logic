import { AlertTriangle, Box, CheckCircle2, FileUp, ShieldAlert } from "lucide-react";
import { useId, useMemo, useRef, useState, type DragEvent } from "react";

import {
  useGenerateMeshMutation,
  useGeometriesQuery,
  useHealthQuery,
  useMaterialsQuery,
  useMeshesQuery,
  useUploadGeometryMutation,
} from "@/api/queries";
import type { ElementType, MeshQuality, UnitSystem } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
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
  const setStudyUnitSystem = useStudyBuilderStore((s) => s.setUnitSystem);
  const setMaterialPresetId = useStudyBuilderStore((s) => s.setMaterialPresetId);
  const resetStudy = useStudyBuilderStore((s) => s.resetStudy);

  const healthQuery = useHealthQuery();
  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const meshesQuery = useMeshesQuery(activeProjectId);
  const materialsQuery = useMaterialsQuery(unitSystem);
  const uploadMutation = useUploadGeometryMutation(activeProjectId);
  const meshMutation = useGenerateMeshMutation(activeProjectId);

  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const unitSelectId = useId();
  const meshToggleId = useId();

  const preferredElement: ElementType = healthQuery.data?.gmsh_available ? "C3D10" : "H8";

  const geometries = useMemo(() => geometriesQuery.data ?? [], [geometriesQuery.data]);
  const activeGeometry = geometries.find((g) => g.id === activeGeometryId) ?? null;

  const meshes = useMemo(
    () =>
      (meshesQuery.data ?? []).filter(
        (m) => !activeGeometryId || m.geometry_id === activeGeometryId,
      ),
    [meshesQuery.data, activeGeometryId],
  );
  const activeMesh = meshes.find((m) => m.id === activeMeshId) ?? null;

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
      </Card>
    </div>
  );
}
