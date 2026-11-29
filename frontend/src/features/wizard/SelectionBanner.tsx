import { Crosshair, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";

export function SelectionBanner() {
  const t = useT();
  const { pickIntent, setPickIntent } = useStudyBuilderStore();
  if (!pickIntent) return null;

  const isFixed = pickIntent === "fixed";
  const text = isFixed ? t("pickFixedBanner") : t("pickLoadBanner");

  return (
    <div
      role="status"
      className={`pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-xl backdrop-blur ${
        isFixed
          ? "border-emerald-500/60 bg-emerald-950/90 text-emerald-100"
          : "border-amber-500/60 bg-amber-950/90 text-amber-100"
      }`}
      data-testid="selection-banner"
    >
      <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-current hover:bg-white/10"
        onClick={() => setPickIntent(null)}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
