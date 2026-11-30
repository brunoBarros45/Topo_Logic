import { Layers } from "lucide-react";
import { useId } from "react";

import { useGeometriesQuery } from "@/api/queries";
import type { BandAxis } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Label } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function BandSectionCard() {
  const t = useT();
  const { activeProjectId, activeGeometryId, setViewportMode } = useWorkspaceStore();
  const { bandSection, unitSystem, setBandSection, setSoftSprings } =
    useStudyBuilderStore();

  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;

  const toggleId = useId();
  const fixLowerId = useId();
  const rigidLowerId = useId();
  const rigidUpperId = useId();
  const protectTopOptId = useId();

  const bounds = activeGeometry?.diagnostics.bounds ?? null;
  const axIdx = bandSection.axis === "X" ? 0 : bandSection.axis === "Y" ? 1 : 2;
  const unitLen = unitSystem === "mm_N_MPa" ? "mm" : "m";
  const lo = bounds ? bounds.min_corner[axIdx] : 0;
  const hi = bounds ? bounds.max_corner[axIdx] : 1;
  const span = Math.max(hi - lo, 0);
  const h1 = lo + bandSection.plane1Ratio * span;
  const h2 = lo + bandSection.plane2Ratio * span;
  const bandHeight = Math.max(h2 - h1, 0);

  const isWringBand = !bandSection.fixLowerCap;

  return (
    <Card className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Label
            htmlFor={toggleId}
            className="mb-0 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <CardTitle className="text-xs">{t("bandSectionTitle")}</CardTitle>
          </Label>
          <HelpTip topic={t("bandSectionTitle")} text={t("helpBandSection")} />
        </div>
        <Switch
          id={toggleId}
          checked={bandSection.enabled}
          onCheckedChange={(enabled) => {
            setBandSection({ enabled });
            if (enabled) setViewportMode("setup");
          }}
          data-testid="band-section-toggle"
        />
      </div>

      {bandSection.enabled && (
        <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
          <p className="text-[10px] text-[var(--text-muted)] leading-snug">
            Definí 2 planos paralelos: aislá la deformación o la optimización en la franja central, ya sea con base fija o estrujando ambos extremos.
          </p>

          <div className="space-y-1">
            <div className="flex items-center gap-1 text-[var(--text-muted)]">
              <span>Modo de franja:</span>
              <HelpTip topic={t("bandModeWring")} text={t("helpBandMode")} />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={!isWringBand ? "default" : "outline"}
                className="h-7 text-[11px]"
                onClick={() => {
                  setBandSection({
                    fixLowerCap: true,
                    rigidLowerCap: false,
                    rigidUpperCap: true,
                  });
                  setSoftSprings(false);
                }}
                data-testid="band-mode-fixed-btn"
              >
                {t("bandModeFixed")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={isWringBand ? "default" : "outline"}
                className="h-7 text-[11px]"
                onClick={() => {
                  setBandSection({
                    fixLowerCap: false,
                    rigidLowerCap: true,
                    rigidUpperCap: true,
                  });
                  setSoftSprings(true);
                }}
                data-testid="band-mode-wring-btn"
              >
                {t("bandModeWring")}
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 text-[var(--text-muted)]">
              <span>Eje de corte:</span>
              <HelpTip topic="Eje de corte" text={t("helpBandAxis")} />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(["X", "Y", "Z"] as BandAxis[]).map((ax) => (
                <Button
                  key={ax}
                  type="button"
                  size="sm"
                  variant={bandSection.axis === ax ? "default" : "outline"}
                  className="h-6 px-2.5 text-[11px]"
                  onClick={() => setBandSection({ axis: ax })}
                  data-testid={`band-axis-${ax}`}
                >
                  {ax}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-0.5">
              <span className="flex items-center gap-1 text-emerald-400 font-medium">
                <span>{t("bandPlane1")}:</span>
                <HelpTip topic={t("bandPlane1")} text={t("helpBandPlane1")} />
              </span>
              <span className="font-mono-tech">
                {Math.round(bandSection.plane1Ratio * 100)}%
                {bounds ? ` (${h1.toFixed(1)} ${unitLen})` : ""}
              </span>
            </div>
            <Slider
              min={0.02}
              max={0.93}
              step={0.01}
              value={[bandSection.plane1Ratio]}
              onValueChange={([v]) => setBandSection({ plane1Ratio: v })}
              aria-label={t("bandPlane1")}
              data-testid="band-plane1-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-0.5">
              <span className="flex items-center gap-1 text-amber-400 font-medium">
                <span>{t("bandPlane2")}:</span>
                <HelpTip topic={t("bandPlane2")} text={t("helpBandPlane2")} />
              </span>
              <span className="font-mono-tech">
                {Math.round(bandSection.plane2Ratio * 100)}%
                {bounds ? ` (${h2.toFixed(1)} ${unitLen})` : ""}
              </span>
            </div>
            <Slider
              min={0.07}
              max={0.98}
              step={0.01}
              value={[bandSection.plane2Ratio]}
              onValueChange={([v]) => setBandSection({ plane2Ratio: v })}
              aria-label={t("bandPlane2")}
              data-testid="band-plane2-slider"
            />
          </div>

          {bounds && (
            <div className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[10px] font-mono-tech text-sky-300">
              Franja activa: Δ{bandSection.axis} = {bandHeight.toFixed(2)} {unitLen}
            </div>
          )}

          <div className="space-y-1.5 pt-1 text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Label htmlFor={fixLowerId} className="mb-0">
                  Fijar zona inferior (FEM)
                </Label>
                <HelpTip topic="Fijar zona inferior (FEM)" text={t("helpBandFixLower")} />
              </div>
              <Switch
                id={fixLowerId}
                checked={bandSection.fixLowerCap}
                onCheckedChange={(fixLowerCap) => {
                  setBandSection({
                    fixLowerCap,
                    rigidLowerCap: !fixLowerCap ? true : bandSection.rigidLowerCap,
                  });
                  setSoftSprings(!fixLowerCap);
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Label htmlFor={rigidLowerId} className="mb-0">
                  {t("rigidLowerCapLabel")}
                </Label>
                <HelpTip topic={t("rigidLowerCapLabel")} text={t("helpBandRigidLower")} />
              </div>
              <Switch
                id={rigidLowerId}
                checked={bandSection.rigidLowerCap}
                onCheckedChange={(rigidLowerCap) => setBandSection({ rigidLowerCap })}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Label htmlFor={rigidUpperId} className="mb-0">
                  Cabezal rígido superior (FEM)
                </Label>
                <HelpTip topic="Cabezal rígido superior (FEM)" text={t("helpBandRigidUpper")} />
              </div>
              <Switch
                id={rigidUpperId}
                checked={bandSection.rigidUpperCap}
                onCheckedChange={(rigidUpperCap) => setBandSection({ rigidUpperCap })}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Label htmlFor={protectTopOptId} className="mb-0">
                  Proteger tapas en TopOpt
                </Label>
                <HelpTip topic="Proteger tapas en TopOpt" text={t("helpBandProtectTopOpt")} />
              </div>
              <Switch
                id={protectTopOptId}
                checked={bandSection.protectOutsideInTopOpt}
                onCheckedChange={(protectOutsideInTopOpt) =>
                  setBandSection({ protectOutsideInTopOpt })
                }
              />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
