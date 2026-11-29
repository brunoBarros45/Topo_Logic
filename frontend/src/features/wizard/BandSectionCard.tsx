import { Layers } from "lucide-react";
import { useId } from "react";

import { useGeometriesQuery } from "@/api/queries";
import type { BandAxis } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function BandSectionCard() {
  const t = useT();
  const { activeProjectId, activeGeometryId, setViewportMode } = useWorkspaceStore();
  const { bandSection, unitSystem, setBandSection } = useStudyBuilderStore();

  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;

  const toggleId = useId();
  const fixLowerId = useId();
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

  return (
    <Card className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <Label
          htmlFor={toggleId}
          className="mb-0 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
        >
          <Layers className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          <CardTitle className="text-xs">{t("bandSectionTitle")}</CardTitle>
        </Label>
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
            Definí 2 planos paralelos: la base queda fija, el cabezal superior transmite carga rígida y solo se deforma u optimiza la franja central.
          </p>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">Eje de corte:</span>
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
              <span className="text-emerald-400 font-medium">{t("bandPlane1")}:</span>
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
              <span className="text-amber-400 font-medium">{t("bandPlane2")}:</span>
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
            <div className="flex items-center justify-between">
              <Label htmlFor={fixLowerId} className="mb-0">
                Fijar zona inferior (FEM)
              </Label>
              <Switch
                id={fixLowerId}
                checked={bandSection.fixLowerCap}
                onCheckedChange={(fixLowerCap) => setBandSection({ fixLowerCap })}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor={rigidUpperId} className="mb-0">
                Cabezal rígido superior (FEM)
              </Label>
              <Switch
                id={rigidUpperId}
                checked={bandSection.rigidUpperCap}
                onCheckedChange={(rigidUpperCap) => setBandSection({ rigidUpperCap })}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor={protectTopOptId} className="mb-0">
                Proteger tapas en TopOpt
              </Label>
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
