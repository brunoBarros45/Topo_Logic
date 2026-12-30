import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Crosshair,
  MoveHorizontal,
  RefreshCw,
  RotateCw,
  Trash2,
} from "lucide-react";

import { useGeometriesQuery } from "@/api/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  allowedUnitsForLoadKind,
  formatEquivalentSummary,
  type LoadDirectionAxis,
  type LoadUnit,
  type SimpleLoadKind,
} from "@/engine/unitConversions";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function Step3AppliedLoads() {
  const t = useT();
  const { activeProjectId, activeGeometryId, setViewportMode } = useWorkspaceStore();
  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;
  const {
    regions,
    loadCases,
    simpleLoads,
    bandSection,
    pickIntent,
    selectedLoadRegionId,
    setPickIntent,
    setHighlightedRegionId,
    setSelectedLoadRegionId,
    addUpperCapLoad,
    addOpposingCapTorques,
    toggleGravityLoad,
    updateSimpleLoad,
    removeRegion,
  } = useStudyBuilderStore();

  const entries = Object.values(simpleLoads);
  const activeCfg =
    (selectedLoadRegionId ? simpleLoads[selectedLoadRegionId] : null) ??
    entries[0] ??
    null;

  const isPickingLoad = pickIntent === "load";
  const gravityEnabled = loadCases[0]?.loads.some((ld) => ld.kind === "gravity") ?? false;

  const loadTypes: {
    id: SimpleLoadKind;
    label: string;
    Icon: typeof ArrowDownToLine;
  }[] = [
    { id: "compression", label: t("loadCompression"), Icon: ArrowDownToLine },
    { id: "tension", label: t("loadTension"), Icon: ArrowUpFromLine },
    { id: "shear", label: t("loadShear"), Icon: MoveHorizontal },
    { id: "torque", label: t("loadTorque"), Icon: RotateCw },
  ];

  const unitLabelMap: Record<LoadUnit, string> = {
    kg: "kg (kgf)",
    N: "N (Newton)",
    kN: "kN",
    MPa: "MPa",
    Nm: "N·m",
    kgcm: "kg·cm",
    Nmm: "N·mm",
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <CardTitle>{t("wizardStep3")}</CardTitle>
          <HelpTip topic={t("wizardStep3")} text={t("helpLoadType")} />
        </div>
        <Badge variant={entries.length > 0 ? "warning" : "info"}>
          {entries.length}
        </Badge>
      </div>

      <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
        Tocá una cara para aplicar compresión, tracción, corte o torque en kg o N·m.
      </p>

      <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[11px]">
        <div className="flex items-center gap-1">
          <span className="font-medium">{t("gravityLabel")}</span>
          <HelpTip topic={t("gravityLabel")} text={t("helpGravity")} />
        </div>
        <Switch
          checked={gravityEnabled}
          onCheckedChange={(checked) => toggleGravityLoad(checked, "-Z")}
          aria-label={t("gravityLabel")}
          data-testid="gravity-toggle"
        />
      </div>

      <Button
        variant={isPickingLoad ? "default" : "secondary"}
        className={`w-full ${
          isPickingLoad
            ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
            : "border-amber-500/50 text-amber-300 hover:bg-amber-500/15"
        }`}
        onClick={() => {
          setViewportMode("setup");
          setPickIntent(isPickingLoad ? null : "load");
        }}
        data-testid="wizard-pick-load-btn"
      >
        <Crosshair className="h-4 w-4" aria-hidden="true" />
        <span>{isPickingLoad ? "Tocá una cara en el 3D..." : t("pickLoadBtn")}</span>
      </Button>

      {bandSection.enabled && activeGeometry && !bandSection.fixLowerCap && (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 border-purple-500/40 text-purple-300 hover:bg-purple-500/15 text-[11px]"
            onClick={() => {
              setViewportMode("setup");
              setPickIntent(null);
              addOpposingCapTorques(activeGeometry.diagnostics.bounds);
            }}
            data-testid="band-apply-opposing-torques-btn"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="truncate">{t("bandApplyOpposingTorques")}</span>
          </Button>
          <HelpTip topic={t("bandApplyOpposingTorques")} text={t("helpOpposingTorques")} />
        </div>
      )}

      {bandSection.enabled && activeGeometry && bandSection.fixLowerCap && (
        <Button
          variant="outline"
          size="sm"
          className="w-full border-sky-500/40 text-sky-300 hover:bg-sky-500/15 text-[11px]"
          onClick={() => {
            setViewportMode("setup");
            setPickIntent(null);
            addUpperCapLoad(activeGeometry.diagnostics.bounds);
          }}
          data-testid="band-apply-upper-load-btn"
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="truncate">{t("bandApplyUpperLoad")}</span>
        </Button>
      )}

      {entries.length > 0 && (
        <ul className="space-y-1.5">
          {entries.map((cfg) => {
            const reg = regions.find((r) => r.id === cfg.regionId);
            const selected = activeCfg?.regionId === cfg.regionId;
            return (
              <li
                key={cfg.regionId}
                className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs ${
                  selected
                    ? "border-amber-400 bg-amber-500/15"
                    : "border-[var(--border-subtle)] bg-[var(--bg-app)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLoadRegionId(cfg.regionId);
                    setHighlightedRegionId(cfg.regionId);
                  }}
                  className="flex flex-col text-left truncate cursor-pointer"
                >
                  <span className="font-medium truncate">
                    {reg?.name ?? cfg.regionId}
                  </span>
                  <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                    {cfg.kind.toUpperCase()} · {cfg.magnitude} {cfg.unit}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  aria-label={`Remove load ${reg?.name ?? cfg.regionId}`}
                  onClick={() => removeRegion(cfg.regionId)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {activeCfg && (
        <div className="space-y-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
          <div className="text-[11px] font-semibold">
            Configurar:{" "}
            {regions.find((r) => r.id === activeCfg.regionId)?.name ??
              activeCfg.regionId}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {loadTypes.map(({ id, label, Icon }) => (
              <Button
                key={id}
                variant={activeCfg.kind === id ? "default" : "outline"}
                size="sm"
                onClick={() => updateSimpleLoad(activeCfg.regionId, { kind: id })}
                data-testid={`load-kind-${id}`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 items-end">
            <div>
              <Label htmlFor="simple-load-mag">Valor</Label>
              <Input
                id="simple-load-mag"
                type="number"
                step="any"
                min="0.001"
                value={activeCfg.magnitude}
                onChange={(e) => {
                  const val = Math.max(1e-4, Number(e.target.value) || 0);
                  updateSimpleLoad(activeCfg.regionId, { magnitude: val });
                }}
              />
            </div>
            <div>
              <Label htmlFor="simple-load-unit">Unidad</Label>
              <NativeSelect
                id="simple-load-unit"
                value={activeCfg.unit}
                onChange={(e) =>
                  updateSimpleLoad(activeCfg.regionId, {
                    unit: e.target.value as LoadUnit,
                  })
                }
              >
                {allowedUnitsForLoadKind(activeCfg.kind).map((u) => (
                  <option key={u} value={u}>
                    {unitLabelMap[u]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="text-[11px] font-mono-tech text-[var(--accent-primary)]">
            {formatEquivalentSummary(
              activeCfg.kind,
              activeCfg.magnitude,
              activeCfg.unit,
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 items-end">
            <div>
              <div className="flex items-center gap-1 mb-0.5">
                <Label htmlFor="simple-load-axis" className="mb-0">
                  {t("axisLabel")}
                </Label>
                <HelpTip topic={t("axisLabel")} text={t("helpLoadAxis")} />
              </div>
              <NativeSelect
                id="simple-load-axis"
                value={activeCfg.axis}
                onChange={(e) =>
                  updateSimpleLoad(activeCfg.regionId, {
                    axis: e.target.value as LoadDirectionAxis,
                  })
                }
              >
                <option value="normal">{t("axisNormal")}</option>
                <option value="x">Eje X</option>
                <option value="y">Eje Y</option>
                <option value="z">Eje Z</option>
              </NativeSelect>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="sm"
                className="flex-1"
                onClick={() =>
                  updateSimpleLoad(activeCfg.regionId, {
                    flipped: !activeCfg.flipped,
                  })
                }
                data-testid="flip-load-direction-btn"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("flipDirection")}</span>
              </Button>
              <HelpTip topic={t("flipDirection")} text={t("helpLoadFlip")} />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
