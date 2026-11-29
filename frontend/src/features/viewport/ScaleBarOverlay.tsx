import type { ScaleBarSpec } from "@/engine/infillModel";

export interface ScaleBarOverlayProps {
  scaleBar: ScaleBarSpec | null;
  unitLabel: string;
  dimensionsText?: string | null;
  testId: string;
}

export function ScaleBarOverlay({
  scaleBar,
  unitLabel,
  dimensionsText,
  testId,
}: ScaleBarOverlayProps) {
  if (!scaleBar && !dimensionsText) return null;

  const formattedScale =
    scaleBar &&
    `${scaleBar.worldLength >= 1 ? Number(scaleBar.worldLength.toPrecision(3)) : scaleBar.worldLength.toPrecision(2)} ${unitLabel}`;

  return (
    <div
      data-testid={testId}
      className="pointer-events-none absolute bottom-3 left-3 z-20 rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-[10px] font-mono-tech text-slate-200 backdrop-blur space-y-1"
    >
      {scaleBar && (
        <div className="flex items-center gap-2">
          <div
            className="h-1.5 border-x border-b border-sky-400"
            style={{ width: `${scaleBar.widthPx}px` }}
          />
          <span className="text-sky-300 font-semibold">{formattedScale}</span>
        </div>
      )}
      {dimensionsText && (
        <div className="text-[10px] text-slate-400">{dimensionsText}</div>
      )}
    </div>
  );
}
