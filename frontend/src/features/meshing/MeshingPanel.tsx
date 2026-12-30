import { Box } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import {
  useGenerateMeshMutation,
  useGeometriesQuery,
  useHealthQuery,
  useMeshesQuery,
} from "@/api/queries";
import type { ElementType, MeshQuality } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/useT";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function MeshingPanel() {
  const t = useT();
  const {
    activeProjectId,
    activeGeometryId,
    activeMeshId,
    showMeshOverlay,
    setActiveMeshId,
    setShowMeshOverlay,
    announce,
  } = useWorkspaceStore();

  const healthQuery = useHealthQuery();
  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const meshesQuery = useMeshesQuery(activeProjectId);
  const generateMutation = useGenerateMeshMutation(activeProjectId);

  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;

  const [elementType, setElementType] = useState<ElementType>("H8");
  const [sizeMode, setSizeMode] = useState<"auto" | "manual">("auto");
  const [quality, setQuality] = useState<MeshQuality>("medium");
  const [elementSize, setElementSize] = useState("5");

  const elemTypeId = useId();
  const elemSizeId = useId();
  const qualityId = useId();
  const meshSelectId = useId();
  const meshOverlayId = useId();

  useEffect(() => {
    if (!activeGeometry) return;
    const minExtent = Math.min(
      activeGeometry.diagnostics.bounds.max_corner[0] -
        activeGeometry.diagnostics.bounds.min_corner[0],
      activeGeometry.diagnostics.bounds.max_corner[1] -
        activeGeometry.diagnostics.bounds.min_corner[1],
      activeGeometry.diagnostics.bounds.max_corner[2] -
        activeGeometry.diagnostics.bounds.min_corner[2],
    );
    const suggested = Math.max(1e-5, Number((minExtent / 4).toPrecision(2)));
    setElementSize(String(suggested));
  }, [activeGeometry]);

  const meshes = (meshesQuery.data ?? []).filter(
    (m) => !activeGeometryId || m.geometry_id === activeGeometryId,
  );
  const activeMesh = meshes.find((m) => m.id === activeMeshId) ?? null;

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeGeometryId) return;
    const size = Number(elementSize);
    if (sizeMode === "manual" && (!Number.isFinite(size) || size <= 0)) return;

    const created = await generateMutation.mutateAsync({
      geometryId: activeGeometryId,
      elementType,
      targetElementSize: sizeMode === "manual" ? size : null,
      quality: sizeMode === "auto" ? quality : null,
    });
    setActiveMeshId(created.id);
    announce(`${t("meshSectionTitle")}: ${created.element_count} ${created.element_type}`);
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <CardTitle>{t("meshSectionTitle")}</CardTitle>
        <Badge variant={healthQuery.data?.gmsh_available ? "success" : "warning"}>
          {healthQuery.data?.gmsh_available ? "Gmsh CLI OK" : "Solo H8"}
        </Badge>
      </div>

      <form onSubmit={handleGenerate} className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <Label htmlFor={elemTypeId} className="mb-0">{t("elementType")}</Label>
              <HelpTip topic={t("elementType")} text={t("helpElementType")} />
            </div>
            <NativeSelect
              id={elemTypeId}
              value={elementType}
              onChange={(e) => setElementType(e.target.value as ElementType)}
            >
              <option value="H8">H8 (Hexa Voxel)</option>
              <option value="HEX20">HEX20 (Quad Hex20)</option>
              <option value="C3D10">C3D10 (Gmsh Tet10)</option>
              <option value="C3D4">C3D4 (Gmsh Tet4)</option>
            </NativeSelect>
          </div>
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <Label htmlFor={qualityId} className="mb-0">{t("meshQuality")}</Label>
              <HelpTip topic={t("meshQuality")} text={t("helpMeshQuality")} />
            </div>
            <NativeSelect
              id={qualityId}
              value={sizeMode === "manual" ? "manual" : quality}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "manual") {
                  setSizeMode("manual");
                } else {
                  setSizeMode("auto");
                  setQuality(v as MeshQuality);
                }
              }}
            >
              <option value="coarse">{t("qualityCoarse")}</option>
              <option value="medium">{t("qualityMedium")}</option>
              <option value="fine">{t("qualityFine")}</option>
              <option value="ultra">{t("qualityUltra")}</option>
              <option value="manual">Manual ({t("elementSize")})</option>
            </NativeSelect>
          </div>
        </div>

        {sizeMode === "manual" && (
          <div>
            <Label htmlFor={elemSizeId}>{t("elementSize")}</Label>
            <Input
              id={elemSizeId}
              type="number"
              step="any"
              min="0.00001"
              value={elementSize}
              onChange={(e) => setElementSize(e.target.value)}
            />
          </div>
        )}

        <Button
          type="submit"
          className="w-full"
          disabled={!activeGeometryId || generateMutation.isPending}
          data-testid="generate-mesh-btn"
        >
          <Box className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{generateMutation.isPending ? "..." : t("generateMesh")}</span>
        </Button>
      </form>

      {generateMutation.isError && (
        <div role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-400">
          {generateMutation.error.message}
        </div>
      )}

      {meshes.length > 0 && (
        <div>
          <Label htmlFor={meshSelectId}>Volume Meshes</Label>
          <NativeSelect
            id={meshSelectId}
            value={activeMeshId ?? ""}
            onChange={(e) => setActiveMeshId(e.target.value || null)}
          >
            <option value="">— Seleccionar malla —</option>
            {meshes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.element_type} · {m.element_count} elems · {m.node_count} nodes
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {activeMesh && (
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 text-[11px] space-y-1">
          <div className="flex items-center justify-between">
            <Badge variant="info">{activeMesh.element_type}</Badge>
            <span className="font-mono-tech text-[var(--text-muted)]">
              J_min: {activeMesh.min_scaled_jacobian.toFixed(3)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 font-mono-tech text-[var(--text-muted)]">
            <span>Nodes: {activeMesh.node_count}</span>
            <span>Elems: {activeMesh.element_count}</span>
            <span>Surf Tris: {activeMesh.surface_triangle_count}</span>
            <span>Vol: {activeMesh.total_volume.toFixed(1)}</span>
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-[var(--border-subtle)]">
            <div className="flex items-center gap-1">
              <Label htmlFor={meshOverlayId} className="mb-0">
                {t("showMeshOverlay")}
              </Label>
              <HelpTip topic={t("showMeshOverlay")} text={t("helpMeshOverlay")} />
            </div>
            <Switch
              id={meshOverlayId}
              checked={showMeshOverlay}
              onCheckedChange={setShowMeshOverlay}
            />
          </div>
        </div>
      )}
    </Card>
  );
}
