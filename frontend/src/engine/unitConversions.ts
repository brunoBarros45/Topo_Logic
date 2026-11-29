import type {
  LoadDefinitionSchema,
  UnitSystem,
} from "@/api/types";

export type SimpleLoadKind = "compression" | "tension" | "shear" | "torque";
export type ForceInputUnit = "kg" | "N" | "kN" | "MPa";
export type TorqueInputUnit = "Nm" | "kgcm" | "Nmm";
export type LoadUnit = ForceInputUnit | TorqueInputUnit;
export type LoadDirectionAxis = "normal" | "x" | "y" | "z";

export const KG_TO_NEWTONS = 9.80665;

export function isTorqueUnit(unit: LoadUnit): unit is TorqueInputUnit {
  return unit === "Nm" || unit === "kgcm" || unit === "Nmm";
}

export function defaultUnitForLoadKind(kind: SimpleLoadKind): LoadUnit {
  if (kind === "torque") return "Nm";
  return "kg";
}

export function allowedUnitsForLoadKind(kind: SimpleLoadKind): LoadUnit[] {
  if (kind === "torque") return ["Nm", "kgcm", "Nmm"];
  if (kind === "shear") return ["kg", "N", "kN"];
  return ["kg", "N", "kN", "MPa"];
}

export function toNewtons(value: number, unit: Exclude<ForceInputUnit, "MPa">): number {
  if (unit === "kg") return value * KG_TO_NEWTONS;
  if (unit === "kN") return value * 1000.0;
  return value;
}

export function toSolverPressure(valueMpa: number, unitSystem: UnitSystem): number {
  return unitSystem === "mm_N_MPa" ? valueMpa : valueMpa * 1e6;
}

export function toSolverTorque(
  value: number,
  unit: TorqueInputUnit,
  unitSystem: UnitSystem,
): number {
  // mm_N_MPa expects N*mm; m_N_Pa expects N*m
  if (unitSystem === "mm_N_MPa") {
    if (unit === "Nm") return value * 1000.0;
    if (unit === "kgcm") return value * KG_TO_NEWTONS * 10.0;
    return value;
  }
  if (unit === "Nm") return value;
  if (unit === "kgcm") return value * KG_TO_NEWTONS * 0.01;
  return value * 1e-3;
}

export function normalizeVec3(
  v: readonly [number, number, number],
  fallback: readonly [number, number, number] = [0, 0, 1],
): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len <= 1e-12) {
    return [fallback[0], fallback[1], fallback[2]];
  }
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function defaultShearTangent(
  faceNormal: readonly [number, number, number],
): [number, number, number] {
  const n = normalizeVec3(faceNormal, [0, 0, 1]);
  // Pick a perpendicular axis orthogonal to face normal cleanly (prefer downward -Z when horizontal)
  const ref: [number, number, number] =
    Math.abs(n[2]) < 0.85 ? [0, 0, -1] : [1, 0, 0];
  const dot = ref[0] * n[0] + ref[1] * n[1] + ref[2] * n[2];
  const perp: [number, number, number] = [
    ref[0] - dot * n[0],
    ref[1] - dot * n[1],
    ref[2] - dot * n[2],
  ];
  return normalizeVec3(perp, [1, 0, 0]);
}

export function computeDirectionVector(
  kind: SimpleLoadKind,
  axis: LoadDirectionAxis,
  faceNormal: readonly [number, number, number],
  flipped: boolean,
): [number, number, number] {
  const n = normalizeVec3(faceNormal, [0, 0, 1]);
  let base: [number, number, number];
  if (axis === "x") {
    base = [1, 0, 0];
  } else if (axis === "y") {
    base = [0, 1, 0];
  } else if (axis === "z") {
    base = [0, 0, kind === "shear" ? -1 : 1];
  } else if (kind === "compression") {
    base = [-n[0], -n[1], -n[2]];
  } else if (kind === "shear") {
    base = defaultShearTangent(n);
  } else {
    base = n;
  }

  const sign = flipped ? -1 : 1;
  return [sign * base[0], sign * base[1], sign * base[2]];
}

export function formatEquivalentSummary(
  kind: SimpleLoadKind,
  magnitude: number,
  unit: LoadUnit,
): string {
  const absMag = Math.abs(magnitude);
  if (kind === "torque" && isTorqueUnit(unit)) {
    const nm =
      unit === "Nm"
        ? absMag
        : unit === "kgcm"
          ? absMag * KG_TO_NEWTONS * 0.01
          : absMag * 1e-3;
    return `≈ ${nm.toFixed(2)} N·m`;
  }
  if (unit === "MPa") {
    return `${absMag.toFixed(2)} MPa`;
  }
  if (!isTorqueUnit(unit)) {
    const newtons = toNewtons(absMag, unit);
    if (unit === "N") {
      return `≈ ${(newtons / KG_TO_NEWTONS).toFixed(2)} kgf`;
    }
    return `≈ ${newtons.toFixed(1)} N`;
  }
  return "";
}

export interface SimpleLoadConversionInput {
  regionId: string;
  kind: SimpleLoadKind;
  magnitude: number;
  unit: LoadUnit;
  axis: LoadDirectionAxis;
  flipped: boolean;
  faceNormal: [number, number, number];
}

export function buildBackendLoad(
  input: SimpleLoadConversionInput,
  unitSystem: UnitSystem,
): LoadDefinitionSchema {
  const mag = Math.max(Math.abs(input.magnitude), 1e-9);

  if (input.kind === "torque") {
    const torqueUnit: TorqueInputUnit = isTorqueUnit(input.unit) ? input.unit : "Nm";
    const torqueDir = computeDirectionVector("torque", input.axis, input.faceNormal, input.flipped);
    const solverTorque = toSolverTorque(mag, torqueUnit, unitSystem);
    return {
      kind: "torque",
      region_id: input.regionId,
      torque_magnitude: solverTorque,
      axis: torqueDir,
    };
  }

  if (
    input.unit === "MPa" &&
    (input.kind === "compression" || input.kind === "tension") &&
    input.axis === "normal"
  ) {
    const p = toSolverPressure(mag, unitSystem);
    // PressureLoad pushes inward along -normal for positive magnitude
    const outward = input.kind === "tension";
    const sign = (outward ? -1 : 1) * (input.flipped ? -1 : 1);
    return {
      kind: "pressure",
      region_id: input.regionId,
      magnitude: sign * p,
    };
  }

  const forceUnit: Exclude<ForceInputUnit, "MPa"> =
    input.unit === "kg" || input.unit === "kN" ? input.unit : "N";
  const newtons = toNewtons(mag, forceUnit);
  const dir = computeDirectionVector(input.kind, input.axis, input.faceNormal, input.flipped);
  return {
    kind: "force",
    region_id: input.regionId,
    force_vector: [dir[0] * newtons, dir[1] * newtons, dir[2] * newtons],
  };
}
