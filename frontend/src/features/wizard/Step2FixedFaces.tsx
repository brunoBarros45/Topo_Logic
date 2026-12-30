import { Anchor, CheckCircle2, Crosshair, Trash2 } from "lucide-react";
import { useId } from "react";

import type { SupportType } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { BandSectionCard } from "@/features/wizard/BandSectionCard";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function Step2FixedFaces() {
  const t = useT();
  const { setViewportMode } = useWorkspaceStore();
  const {
    regions,
    supports,
    bandSection,
    softSprings,
    pickIntent,
    pickMode,
    highlightedRegionId,
    setPickIntent,
    setPickMode,
    setHighlightedRegionId,
    setSoftSprings,
    updateSupport,
    removeRegion,
  } = useStudyBuilderStore();

  const wringSwId = useId();

  const fixedRegions = supports.map((sup) => ({
    support: sup,
    region: regions.find((r) => r.id === sup.region_id),
  }));

  const isPickingFixed = pickIntent === "fixed";
  const hasAutoClamp = bandSection.enabled && bandSection.fixLowerCap;
  const fixedReady = supports.length > 0 || hasAutoClamp || softSprings;

  return (
    <div className="space-y-3">
      <BandSectionCard />

      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Label htmlFor={wringSwId} className="mb-0 text-xs font-semibold cursor-pointer">
              {t("wringModeTitle")}
            </Label>
            <HelpTip topic={t("wringModeTitle")} text={t("helpWringMode")} />
          </div>
          <Switch
            id={wringSwId}
            checked={softSprings}
            onCheckedChange={setSoftSprings}
            data-testid="soft-springs-toggle"
          />
        </div>
        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
          {t("wringModeHint")}
        </p>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <CardTitle>{t("wizardStep2")}</CardTitle>
            <HelpTip topic={t("wizardStep2")} text={t("helpFixedFaces")} />
          </div>
          <Badge variant={fixedReady ? "success" : "warning"}>
            {softSprings && supports.length === 0 && !hasAutoClamp
              ? "Estrujar"
              : hasAutoClamp
                ? `Franja + ${supports.length}`
                : supports.length}
          </Badge>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
          {softSprings && supports.length === 0 && !hasAutoClamp
            ? "Modo Estrujar activo: no hace falta cara fija. Pasá al paso de Fuerzas y aplicá dos cargas o torques opuestos."
            : hasAutoClamp
              ? "La base bajo el Plano 1 ya queda fija automáticamente; opcionalmente podés fijar otras caras."
              : "Elegí una o más caras de la pieza que quedan sujetas, atornilladas o inamovibles."}
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            variant={pickMode === "face" ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => setPickMode("face")}
          >
            {t("pickModeFace")}
          </Button>
          <Button
            type="button"
            variant={pickMode === "vertex" ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => setPickMode("vertex")}
          >
            {t("pickModeVertex")}
          </Button>
        </div>

        <Button
          variant={isPickingFixed ? "default" : "secondary"}
          className={`w-full ${
            isPickingFixed
              ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              : "border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/15"
          }`}
          onClick={() => {
            setViewportMode("setup");
            setPickIntent(isPickingFixed ? null : "fixed");
          }}
          data-testid="wizard-pick-fixed-btn"
        >
          <Crosshair className="h-4 w-4" aria-hidden="true" />
          <span>
            {isPickingFixed
              ? pickMode === "vertex"
                ? "Tocá un vértice en el 3D..."
                : "Tocá una cara en el 3D..."
              : t("pickFixedBtn")}
          </span>
        </Button>

        {fixedRegions.length === 0 ? (
          <div className="rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-center text-[11px] text-[var(--text-muted)]">
            {hasAutoClamp
              ? "Mordaza inferior bajo el Plano 1 activa."
              : "Todavía no hay caras fijas seleccionadas."}
          </div>
        ) : (
          <ul className="space-y-1.5">
            {fixedRegions.map(({ support, region }, idx) => (
              <li
                key={`${support.region_id}-${idx}`}
                className={`space-y-1.5 rounded-md border px-2.5 py-1.5 text-xs ${
                  highlightedRegionId === support.region_id
                    ? "border-emerald-400 bg-emerald-500/15"
                    : "border-[var(--border-subtle)] bg-[var(--bg-app)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setHighlightedRegionId(support.region_id)}
                    className="flex items-center gap-2 text-left truncate cursor-pointer"
                  >
                    <Anchor className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span className="truncate font-medium">
                      {region?.name ?? support.region_id}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    aria-label={`Remove fixed ${region?.name ?? support.region_id}`}
                    onClick={() => removeRegion(support.region_id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  <NativeSelect
                    className="h-6 text-[10px]"
                    value={support.support_type}
                    onChange={(e) =>
                      updateSupport(idx, {
                        support_type: e.target.value as SupportType,
                      })
                    }
                    aria-label="Support type"
                  >
                    <option value="fixed">{t("supportFixed")}</option>
                    <option value="roller">{t("supportRoller")}</option>
                    <option value="symmetry">{t("supportSymmetry")}</option>
                    <option value="pinned">{t("supportPinned")}</option>
                    <option value="displacement">{t("supportDisplacement")}</option>
                  </NativeSelect>
                  <Input
                    className="h-6 text-[10px]"
                    placeholder={t("supportSetPlaceholder")}
                    value={support.support_set_name ?? ""}
                    onChange={(e) =>
                      updateSupport(idx, {
                        support_set_name: e.target.value || null,
                      })
                    }
                  />
                </div>
                {support.support_type === "displacement" && (
                  <div className="grid grid-cols-3 gap-1 text-[10px]">
                    {(["ux", "uy", "uz"] as const).map((lbl, axis) => (
                      <Input
                        key={lbl}
                        type="number"
                        step="any"
                        className="h-6 text-[10px]"
                        placeholder={lbl}
                        value={support.prescribed_displacement?.[axis] ?? 0}
                        onChange={(e) => {
                          const prev = support.prescribed_displacement ?? [0, 0, 0];
                          const next: [number, number, number] = [...prev];
                          next[axis] = Number(e.target.value) || 0;
                          updateSupport(idx, { prescribed_displacement: next });
                        }}
                      />
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {fixedReady && (
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sujeción lista. Podés seguir al paso de Fuerzas.</span>
          </div>
        )}
      </Card>
    </div>
  );
}
