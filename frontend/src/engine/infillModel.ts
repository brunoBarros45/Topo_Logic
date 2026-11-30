import type { InfillPattern, UnitSystem } from "@/api/types";

export const INFILL_EXPONENTS: Record<InfillPattern, readonly [number, number]> = {
  gyroid: [2.0, 1.5],
  grid: [2.15, 1.6],
  honeycomb: [1.85, 1.45],
};

export interface InfillEstimateInput {
  volume: number;
  surfaceArea: number;
  unitSystem: UnitSystem;
  densityKgM3: number;
  youngsModulus: number;
  yieldStrength: number;
  infillPercent: number;
  shellThicknessMm: number;
  pattern: InfillPattern;
}

export interface InfillEstimateResult {
  coreInfillFraction: number;
  effectiveRelativeDensity: number;
  shellFraction: number;
  solidMassG: number;
  effectiveMassG: number;
  massSavedG: number;
  massSavedPct: number;
  effectiveYoungsModulus: number;
  effectiveYieldStrength: number;
  shellExceedsWall: boolean;
}

function clamp(val: number, minVal: number, maxVal: number): number {
  return Math.max(minVal, Math.min(maxVal, val));
}

export function computeInfillEstimate(input: InfillEstimateInput): InfillEstimateResult {
  const volume = Math.max(0, input.volume);
  const surfaceArea = Math.max(0, input.surfaceArea);
  const infillFrac = clamp(input.infillPercent / 100, 0.05, 1.0);
  const shellLen =
    input.unitSystem === "mm_N_MPa"
      ? Math.max(0, input.shellThicknessMm)
      : Math.max(0, input.shellThicknessMm) * 1e-3;

  let effectiveRelativeDensity = 1.0;
  let shellFraction = 1.0;

  if (input.infillPercent < 100 && volume > 0) {
    // 3D shrinkage avoids over-counting overlapping perimeter walls at edges/corners
    const shrinkage = Math.max(0, 1 - (surfaceArea * shellLen) / (3 * volume));
    shellFraction = clamp(1 - shrinkage * shrinkage * shrinkage, 0, 1);
    effectiveRelativeDensity = clamp(
      shellFraction + (1 - shellFraction) * infillFrac,
      infillFrac,
      1.0,
    );
  } else if (input.infillPercent < 100) {
    effectiveRelativeDensity = infillFrac;
    shellFraction = 0;
  }

  const volM3 = input.unitSystem === "mm_N_MPa" ? volume * 1e-9 : volume;
  const solidMassG = Math.max(0, input.densityKgM3 * volM3 * 1000);
  const effectiveMassG = solidMassG * effectiveRelativeDensity;
  const massSavedG = Math.max(0, solidMassG - effectiveMassG);
  const massSavedPct = solidMassG > 0 ? (massSavedG / solidMassG) * 100 : 0;

  const [nE, nSigma] = INFILL_EXPONENTS[input.pattern];
  let effectiveYoungsModulus = input.youngsModulus;
  let effectiveYieldStrength = input.yieldStrength;
  if (input.infillPercent < 100 && shellFraction < 0.9999) {
    const eCore = input.youngsModulus * Math.pow(infillFrac, nE);
    if (shellFraction > 0) {
      const alpha = (input.youngsModulus - eCore) / (input.youngsModulus + 2 * eCore);
      effectiveYoungsModulus =
        (eCore * (1 + 2 * shellFraction * alpha)) / (1 - shellFraction * alpha);
    } else {
      effectiveYoungsModulus = eCore;
    }
    const rhoStruct = Math.pow(effectiveYoungsModulus / input.youngsModulus, 1 / nE);
    effectiveYieldStrength = input.yieldStrength * Math.pow(rhoStruct, nSigma);
  }

  return {
    coreInfillFraction: infillFrac,
    effectiveRelativeDensity,
    shellFraction,
    solidMassG,
    effectiveMassG,
    massSavedG,
    massSavedPct,
    effectiveYoungsModulus,
    effectiveYieldStrength,
    shellExceedsWall:
      input.infillPercent < 100 && input.shellThicknessMm > 0 && shellFraction >= 0.98,
  };
}

export function formatMass(grams: number): string {
  if (!Number.isFinite(grams) || grams < 0) return "0 g";
  if (grams >= 1000) return `${(grams / 1000).toFixed(2)} kg`;
  if (grams >= 10) return `${grams.toFixed(1)} g`;
  return `${grams.toFixed(2)} g`;
}

/**
 * Picks a human-readable 1-2-5 x 10^n reference bar length <= rawLen
 * so 3D viewport scale bars show crisp engineering increments (e.g. 5, 10, 20, 50 mm).
 */
export function pickNiceScaleLength(rawLen: number): number {
  if (!Number.isFinite(rawLen) || rawLen <= 0) return 10;
  const exp = Math.floor(Math.log10(rawLen));
  const pow10 = Math.pow(10, exp);
  const mant = rawLen / pow10;
  if (mant >= 5) return 5 * pow10;
  if (mant >= 2) return 2 * pow10;
  return pow10;
}

export interface ScaleBarSpec {
  worldLength: number;
  widthPx: number;
}

export function computeScaleBarSpec(
  pxPerWorldUnit: number,
  targetPx = 96,
): ScaleBarSpec | null {
  if (!Number.isFinite(pxPerWorldUnit) || pxPerWorldUnit <= 0) return null;
  const rawLen = targetPx / pxPerWorldUnit;
  const worldLength = pickNiceScaleLength(rawLen);
  const widthPx = Math.max(24, Math.min(180, Math.round(worldLength * pxPerWorldUnit)));
  return { worldLength, widthPx };
}
