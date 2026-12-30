import { create } from "zustand";

import type {
  BandAxis,
  BoundaryRegionSchema,
  CustomMaterialEntry,
  DesignZoneSchema,
  DesignZoneType,
  FdmOrthotropySchema,
  FilterKind,
  H8Formulation,
  InfillPattern,
  LoadCaseSchema,
  LoadCombinationSchema,
  LoadDefinitionSchema,
  MaterialProvenance,
  OptimizerKind,
  SectionBandSchema,
  SolverKind,
  StressConstraintSchema,
  SupportBCSchema,
  SupportType,
  UnitSystem,
} from "@/api/types";
import type { FacePatchSummary } from "@/engine/floodFillPicker";
import type { TorsionAxisSpec } from "@/engine/rotationalWarp";
import {
  buildBackendLoad,
  defaultUnitForLoadKind,
  type LoadDirectionAxis,
  type LoadUnit,
  type SimpleLoadKind,
} from "@/engine/unitConversions";

export interface RegionWithColor extends BoundaryRegionSchema {
  color: string;
}

export interface PatchVisualMetadata {
  centroid: [number, number, number];
  averageNormal: [number, number, number];
  area: number;
  radius: number;
  triangleIndices: number[];
}

export interface SimpleLoadConfig {
  regionId: string;
  kind: SimpleLoadKind;
  magnitude: number;
  unit: LoadUnit;
  axis: LoadDirectionAxis;
  flipped: boolean;
}

export interface BandSectionState {
  enabled: boolean;
  axis: BandAxis;
  plane1Ratio: number;
  plane2Ratio: number;
  fixLowerCap: boolean;
  rigidLowerCap: boolean;
  rigidUpperCap: boolean;
  protectOutsideInTopOpt: boolean;
}

export interface BoundingBoxCorners {
  min_corner: [number, number, number];
  max_corner: [number, number, number];
}

export function compileSectionBand(
  band: BandSectionState,
  bounds: BoundingBoxCorners | null | undefined,
): SectionBandSchema | null {
  if (!band.enabled || !bounds) return null;
  const axIdx = band.axis === "X" ? 0 : band.axis === "Y" ? 1 : 2;
  const lo = bounds.min_corner[axIdx];
  const hi = bounds.max_corner[axIdx];
  const span = Math.max(hi - lo, 1e-6);
  const p1 = lo + band.plane1Ratio * span;
  const p2 = Math.max(p1 + 1e-4 * span, lo + band.plane2Ratio * span);
  return {
    axis: band.axis,
    plane1_coord: p1,
    plane2_coord: p2,
    fix_lower_cap: band.fixLowerCap,
    rigid_lower_cap: band.rigidLowerCap,
    rigid_upper_cap: band.rigidUpperCap,
    protect_outside_in_topopt: band.protectOutsideInTopOpt,
    rigid_stiffness_factor: 500.0,
  };
}

export function inferTorsionAxis(
  loadCases: readonly LoadCaseSchema[],
  regions: readonly RegionWithColor[],
  patchMetadata: Readonly<Record<string, PatchVisualMetadata>>,
  bounds: BoundingBoxCorners | null | undefined,
  band: BandSectionState,
): TorsionAxisSpec | null {
  const torqueCount = loadCases.reduce(
    (acc, lc) => acc + lc.loads.filter((l) => l.kind === "torque").length,
    0,
  );
  for (const lc of loadCases) {
    for (const ld of lc.loads) {
      if (ld.kind !== "torque") continue;
      const meta = patchMetadata[ld.region_id];
      const boxCenter: [number, number, number] = bounds
        ? [
            0.5 * (bounds.min_corner[0] + bounds.max_corner[0]),
            0.5 * (bounds.min_corner[1] + bounds.max_corner[1]),
            0.5 * (bounds.min_corner[2] + bounds.max_corner[2]),
          ]
        : [0, 0, 0];
      const reg = regions.find((r) => r.id === ld.region_id);
      let fallbackOrigin = torqueCount >= 2 || band.enabled ? boxCenter : meta?.centroid ?? boxCenter;
      if (torqueCount < 2 && !band.enabled && !meta && reg?.selector.kind === "bounding_box") {
        fallbackOrigin = [
          0.5 * (reg.selector.min_corner[0] + reg.selector.max_corner[0]),
          0.5 * (reg.selector.min_corner[1] + reg.selector.max_corner[1]),
          0.5 * (reg.selector.min_corner[2] + reg.selector.max_corner[2]),
        ];
      }
      const bandAxisVec: [number, number, number] =
        band.axis === "X" ? [1, 0, 0] : band.axis === "Y" ? [0, 1, 0] : [0, 0, 1];
      const axis =
        ld.axis ?? meta?.averageNormal ?? (band.enabled ? bandAxisVec : [0, 0, 1]);
      return {
        origin: ld.origin ?? fallbackOrigin,
        axis,
      };
    }
  }
  return null;
}

export type PickIntent = "fixed" | "load" | "region" | null;
export type ActiveStudyMode = "static_fem" | "topology_optimization";

const REGION_PALETTE = [
  "#22c55e", // emerald support
  "#f59e0b", // amber load
  "#38bdf8", // sky zone
  "#ec4899", // pink zone
  "#a855f7", // purple zone
  "#14b8a6", // teal zone
];

export interface StudyBuilderState {
  unitSystem: UnitSystem;
  studyMode: ActiveStudyMode;
  solverKind: SolverKind;
  h8Formulation: H8Formulation;
  useCustomMaterial: boolean;
  materialPresetId: string;
  infillPercent: number;
  shellThicknessMm: number;
  infillPattern: InfillPattern;
  customMaterial: {
    name: string;
    youngs_modulus: number;
    poissons_ratio: number;
    yield_strength: number;
    density: number;
    provenance: MaterialProvenance;
    cost_per_kg: number | null;
    fatigue_endurance_limit: number | null;
    fatigue_basquin_slope: number | null;
  };
  customMaterialsLibrary: CustomMaterialEntry[];
  orthotropy: FdmOrthotropySchema;

  regions: RegionWithColor[];
  supports: SupportBCSchema[];
  loadCases: LoadCaseSchema[];
  loadCombinations: LoadCombinationSchema[];
  designZones: DesignZoneSchema[];
  patchMetadata: Record<string, PatchVisualMetadata>;
  simpleLoads: Record<string, SimpleLoadConfig>;

  // Interactive picking state
  pickIntent: PickIntent;
  pickMode: "face" | "vertex";
  pickingActive: boolean;
  pickingRegionName: string;
  creaseAngleDeg: number;
  highlightedRegionId: string | null;
  selectedLoadRegionId: string | null;
  bandSection: BandSectionState;
  softSprings: boolean;

  // TopOpt parameters
  targetVolumeFraction: number;
  penalty: number;
  filterKind: FilterKind;
  filterRadiusRatio: number;
  optimizerKind: OptimizerKind;
  moveLimit: number;
  maxIterations: number;
  useContinuation: boolean;
  stressConstraint: StressConstraintSchema;

  setUnitSystem: (u: UnitSystem) => void;
  setStudyMode: (m: ActiveStudyMode) => void;
  setSolverKind: (s: SolverKind) => void;
  setH8Formulation: (f: H8Formulation) => void;
  setUseCustomMaterial: (custom: boolean) => void;
  setMaterialPresetId: (id: string) => void;
  setInfillPercent: (pct: number) => void;
  setShellThicknessMm: (mm: number) => void;
  setInfillPattern: (pattern: InfillPattern) => void;
  setCustomMaterialField: (
    field: keyof StudyBuilderState["customMaterial"],
    val: string | number | null,
  ) => void;
  saveCustomMaterialToLibrary: () => void;
  loadCustomMaterialFromLibrary: (id: string) => void;
  deleteCustomMaterialFromLibrary: (id: string) => void;
  importCustomMaterialsJson: (entries: CustomMaterialEntry[]) => void;
  setOrthotropy: (patch: Partial<FdmOrthotropySchema>) => void;
  setPickIntent: (intent: PickIntent) => void;
  setPickMode: (mode: "face" | "vertex") => void;
  setPickingActive: (active: boolean) => void;
  addPointRegion: (
    name: string,
    point: [number, number, number],
    radius: number,
    asSupport?: SupportType,
  ) => string;
  updateSupport: (index: number, patch: Partial<SupportBCSchema>) => void;
  toggleGravityLoad: (enabled: boolean, axis?: "-Z" | "-Y" | "-X") => void;
  addLoadCombination: (combo: LoadCombinationSchema) => void;
  removeLoadCombination: (id: string) => void;
  setPickingRegionName: (name: string) => void;
  setCreaseAngleDeg: (deg: number) => void;
  setHighlightedRegionId: (id: string | null) => void;
  setSelectedLoadRegionId: (id: string | null) => void;
  setBandSection: (patch: Partial<BandSectionState>) => void;
  setSoftSprings: (enabled: boolean) => void;
  addUpperCapLoad: (bounds: BoundingBoxCorners) => string;
  addOpposingCapTorques: (bounds: BoundingBoxCorners) => void;

  addFloodFillRegion: (
    name: string,
    triangleIndices: number[],
    patch?: FacePatchSummary,
  ) => string;
  addSimpleFixedFace: (
    name: string,
    triangleIndices: number[],
    patch: FacePatchSummary,
  ) => string;
  addSimpleLoadFace: (
    name: string,
    triangleIndices: number[],
    patch: FacePatchSummary,
  ) => string;
  updateSimpleLoad: (regionId: string, update: Partial<SimpleLoadConfig>) => void;
  addPlaneRegion: (
    name: string,
    point: [number, number, number],
    normal: [number, number, number],
    tolerance: number,
  ) => string;
  addBoxRegion: (
    name: string,
    minCorner: [number, number, number],
    maxCorner: [number, number, number],
  ) => string;
  removeRegion: (id: string) => void;

  addSupport: (regionId: string) => void;
  removeSupport: (index: number) => void;

  addLoad: (loadCaseId: string, load: LoadDefinitionSchema) => void;
  removeLoad: (loadCaseId: string, index: number) => void;
  addLoadCase: (name: string, weight?: number) => void;

  addDesignZone: (regionId: string, zoneType: DesignZoneType) => void;
  removeDesignZone: (index: number) => void;

  setTopOptField: <
    K extends
      | "targetVolumeFraction"
      | "penalty"
      | "filterKind"
      | "filterRadiusRatio"
      | "optimizerKind"
      | "moveLimit"
      | "maxIterations"
      | "useContinuation",
  >(
    key: K,
    val: StudyBuilderState[K],
  ) => void;
  setStressConstraint: (patch: Partial<StressConstraintSchema>) => void;
  loadCantileverPreset: (
    boundsMin: [number, number, number],
    boundsMax: [number, number, number],
  ) => void;
  resetStudy: () => void;
}

let seq = 1;
const nextId = (prefix: string): string => `${prefix}-${seq++}`;

function syncSimpleLoadInCases(
  loadCases: LoadCaseSchema[],
  cfg: SimpleLoadConfig,
  patchMeta: PatchVisualMetadata | undefined,
  unitSystem: UnitSystem,
): LoadCaseSchema[] {
  const faceNormal: [number, number, number] = patchMeta?.averageNormal ?? [0, 0, 1];
  const compiled = buildBackendLoad(
    {
      regionId: cfg.regionId,
      kind: cfg.kind,
      magnitude: cfg.magnitude,
      unit: cfg.unit,
      axis: cfg.axis,
      flipped: cfg.flipped,
      faceNormal,
    },
    unitSystem,
  );
  const first = loadCases[0] ?? {
    id: "lc-1",
    name: "Load Case 1",
    weight: 1.0,
    loads: [],
  };
  const others = first.loads.filter(
    (ld) => ld.kind === "gravity" || ld.region_id !== cfg.regionId,
  );
  const updatedFirst: LoadCaseSchema = {
    ...first,
    loads: [...others, compiled],
  };
  return [updatedFirst, ...loadCases.slice(1)];
}

export const useStudyBuilderStore = create<StudyBuilderState>((set) => ({
  unitSystem: "mm_N_MPa",
  studyMode: "static_fem",
  solverKind: "auto",
  h8Formulation: "b_bar",
  useCustomMaterial: false,
  materialPresetId: "aluminum_6061_t6",
  infillPercent: 100,
  shellThicknessMm: 0,
  infillPattern: "gyroid",
  customMaterial: {
    name: "Custom Alloy",
    youngs_modulus: 69000,
    poissons_ratio: 0.33,
    yield_strength: 275,
    density: 2.7e-9,
    provenance: "estimated",
    cost_per_kg: 12,
    fatigue_endurance_limit: 95,
    fatigue_basquin_slope: -0.09,
  },
  customMaterialsLibrary: (() => {
    try {
      const raw = localStorage.getItem("topo-custom-materials");
      return raw ? (JSON.parse(raw) as CustomMaterialEntry[]) : [];
    } catch {
      return [];
    }
  })(),
  orthotropy: {
    enabled: false,
    layer_axis: "Z",
    e_interlayer_ratio: 0.65,
    g_interlayer_ratio: 0.55,
    yield_interlayer_ratio: 0.5,
  },

  regions: [],
  supports: [],
  loadCases: [{ id: "lc-1", name: "Load Case 1", weight: 1.0, loads: [] }],
  loadCombinations: [],
  designZones: [],
  patchMetadata: {},
  simpleLoads: {},

  pickIntent: null,
  pickMode: "face",
  pickingActive: false,
  pickingRegionName: "Selected Face",
  creaseAngleDeg: 25,
  highlightedRegionId: null,
  selectedLoadRegionId: null,
  bandSection: {
    enabled: false,
    axis: "Z",
    plane1Ratio: 0.2,
    plane2Ratio: 0.8,
    fixLowerCap: true,
    rigidLowerCap: false,
    rigidUpperCap: true,
    protectOutsideInTopOpt: true,
  },
  softSprings: false,

  targetVolumeFraction: 0.5,
  penalty: 3.0,
  filterKind: "heaviside_projection",
  filterRadiusRatio: 1.5,
  optimizerKind: "oc",
  moveLimit: 0.2,
  maxIterations: 25,
  useContinuation: true,
  stressConstraint: {
    enabled: false,
    max_von_mises: 180,
    p_norm_exponent: 8.0,
    use_adaptive_scaling: true,
  },

  setUnitSystem: (unitSystem) =>
    set((s) => {
      let updatedCases = s.loadCases;
      for (const cfg of Object.values(s.simpleLoads)) {
        updatedCases = syncSimpleLoadInCases(
          updatedCases,
          cfg,
          s.patchMetadata[cfg.regionId],
          unitSystem,
        );
      }
      return { unitSystem, loadCases: updatedCases };
    }),
  setStudyMode: (studyMode) => set({ studyMode }),
  setSolverKind: (solverKind) => set({ solverKind }),
  setH8Formulation: (h8Formulation) => set({ h8Formulation }),
  setUseCustomMaterial: (useCustomMaterial) => set({ useCustomMaterial }),
  setMaterialPresetId: (materialPresetId) =>
    set((s) => {
      const isMetal =
        materialPresetId === "steel_aisi_1020" ||
        materialPresetId === "aluminum_6061_t6" ||
        materialPresetId === "aluminum_7075_t6" ||
        materialPresetId === "stainless_304" ||
        materialPresetId === "titanium_ti6al4v";
      return {
        materialPresetId,
        infillPercent: isMetal ? 100 : s.infillPercent,
      };
    }),
  setInfillPercent: (pct) =>
    set({ infillPercent: Math.max(5, Math.min(100, Math.round(pct))) }),
  setShellThicknessMm: (mm) =>
    set({ shellThicknessMm: Math.max(0, Math.min(10, mm)) }),
  setInfillPattern: (infillPattern) => set({ infillPattern }),
  setCustomMaterialField: (field, val) =>
    set((s) => ({
      customMaterial: { ...s.customMaterial, [field]: val },
    })),
  saveCustomMaterialToLibrary: () =>
    set((s) => {
      const entry: CustomMaterialEntry = {
        id: nextId("cmat"),
        name: s.customMaterial.name.trim(),
        youngs_modulus: s.customMaterial.youngs_modulus,
        poissons_ratio: s.customMaterial.poissons_ratio,
        yield_strength: s.customMaterial.yield_strength,
        density: s.customMaterial.density,
        provenance: s.customMaterial.provenance,
        cost_per_kg: s.customMaterial.cost_per_kg,
        fatigue_endurance_limit: s.customMaterial.fatigue_endurance_limit,
        fatigue_basquin_slope: s.customMaterial.fatigue_basquin_slope,
      };
      const updated = [entry, ...s.customMaterialsLibrary];
      try {
        localStorage.setItem("topo-custom-materials", JSON.stringify(updated));
      } catch {
        // Non-fatal
      }
      return { customMaterialsLibrary: updated };
    }),
  loadCustomMaterialFromLibrary: (id) =>
    set((s) => {
      const found = s.customMaterialsLibrary.find((e) => e.id === id);
      if (!found) return {};
      return {
        useCustomMaterial: true,
        customMaterial: {
          name: found.name,
          youngs_modulus: found.youngs_modulus,
          poissons_ratio: found.poissons_ratio,
          yield_strength: found.yield_strength,
          density: found.density,
          provenance: found.provenance ?? "estimated",
          cost_per_kg: found.cost_per_kg ?? null,
          fatigue_endurance_limit: found.fatigue_endurance_limit ?? null,
          fatigue_basquin_slope: found.fatigue_basquin_slope ?? null,
        },
      };
    }),
  deleteCustomMaterialFromLibrary: (id) =>
    set((s) => {
      const updated = s.customMaterialsLibrary.filter((e) => e.id !== id);
      try {
        localStorage.setItem("topo-custom-materials", JSON.stringify(updated));
      } catch {
        // Non-fatal
      }
      return { customMaterialsLibrary: updated };
    }),
  importCustomMaterialsJson: (entries) =>
    set((s) => {
      const normalized = entries.map((e) => ({
        ...e,
        id: e.id || nextId("cmat"),
        provenance: e.provenance ?? "estimated",
      }));
      const updated = [...normalized, ...s.customMaterialsLibrary];
      try {
        localStorage.setItem("topo-custom-materials", JSON.stringify(updated));
      } catch {
        // Non-fatal
      }
      return { customMaterialsLibrary: updated };
    }),
  setOrthotropy: (patch) =>
    set((s) => ({
      orthotropy: { ...s.orthotropy, ...patch },
    })),
  setPickIntent: (pickIntent) =>
    set({
      pickIntent,
      pickingActive: pickIntent !== null,
    }),
  setPickMode: (pickMode) => set({ pickMode }),
  addPointRegion: (name, point, radius, asSupport) => {
    const id = nextId("pt");
    set((s) => {
      const color = REGION_PALETTE[s.regions.length % REGION_PALETTE.length];
      const nextSupports = asSupport
        ? [...s.supports, { region_id: id, support_type: asSupport }]
        : s.supports;
      return {
        highlightedRegionId: id,
        regions: [
          ...s.regions,
          {
            id,
            name: name.trim() || id,
            color,
            selector: {
              kind: "point_proximity",
              points: [point],
              radius,
            },
          },
        ],
        supports: nextSupports,
      };
    });
    return id;
  },
  updateSupport: (index, patch) =>
    set((s) => ({
      supports: s.supports.map((sup, i) => (i === index ? { ...sup, ...patch } : sup)),
    })),
  toggleGravityLoad: (enabled, axis = "-Z") =>
    set((s) => {
      const g = s.unitSystem === "mm_N_MPa" ? 9810.0 : 9.81;
      const vec: [number, number, number] =
        axis === "-Y" ? [0, -g, 0] : axis === "-X" ? [-g, 0, 0] : [0, 0, -g];
      const first = s.loadCases[0] ?? {
        id: "lc-1",
        name: "Load Case 1",
        weight: 1.0,
        loads: [],
      };
      const withoutGravity = first.loads.filter((ld) => ld.kind !== "gravity");
      const nextLoads = enabled
        ? [...withoutGravity, { kind: "gravity" as const, acceleration_vector: vec }]
        : withoutGravity;
      return {
        loadCases: [{ ...first, loads: nextLoads }, ...s.loadCases.slice(1)],
      };
    }),
  addLoadCombination: (combo) =>
    set((s) => ({ loadCombinations: [...s.loadCombinations, combo] })),
  removeLoadCombination: (id) =>
    set((s) => ({
      loadCombinations: s.loadCombinations.filter((c) => c.id !== id),
    })),
  setPickingActive: (pickingActive) =>
    set((s) => ({
      pickingActive,
      pickIntent: pickingActive ? s.pickIntent ?? "region" : null,
    })),
  setPickingRegionName: (pickingRegionName) => set({ pickingRegionName }),
  setCreaseAngleDeg: (creaseAngleDeg) => set({ creaseAngleDeg }),
  setHighlightedRegionId: (highlightedRegionId) => set({ highlightedRegionId }),
  setSelectedLoadRegionId: (selectedLoadRegionId) => set({ selectedLoadRegionId }),

  setBandSection: (patch) =>
    set((s) => {
      const merged = { ...s.bandSection, ...patch };
      let p1 = Math.max(0.02, Math.min(0.93, merged.plane1Ratio));
      let p2 = Math.max(0.07, Math.min(0.98, merged.plane2Ratio));
      if (patch.plane1Ratio !== undefined && p1 > p2 - 0.05) {
        p2 = Math.min(0.98, p1 + 0.05);
        if (p1 > p2 - 0.05) p1 = Math.max(0.02, p2 - 0.05);
      } else if (p2 < p1 + 0.05) {
        p1 = Math.max(0.02, p2 - 0.05);
        if (p2 < p1 + 0.05) p2 = Math.min(0.98, p1 + 0.05);
      }
      return {
        bandSection: {
          ...merged,
          plane1Ratio: Number(p1.toFixed(3)),
          plane2Ratio: Number(p2.toFixed(3)),
        },
      };
    }),
  setSoftSprings: (softSprings) => set({ softSprings }),

  addUpperCapLoad: (bounds) => {
    const id = "band-upper-cap";
    set((s) => {
      const axIdx =
        s.bandSection.axis === "X" ? 0 : s.bandSection.axis === "Y" ? 1 : 2;
      const lo = bounds.min_corner[axIdx];
      const hi = bounds.max_corner[axIdx];
      const span = Math.max(hi - lo, 1e-6);
      const h2 = lo + s.bandSection.plane2Ratio * span;
      const eps = 1e-4 * span;

      const minC: [number, number, number] = [
        bounds.min_corner[0] - eps,
        bounds.min_corner[1] - eps,
        bounds.min_corner[2] - eps,
      ];
      const maxC: [number, number, number] = [
        bounds.max_corner[0] + eps,
        bounds.max_corner[1] + eps,
        bounds.max_corner[2] + eps,
      ];
      minC[axIdx] = h2 - eps;

      const centroid: [number, number, number] = [
        0.5 * (minC[0] + maxC[0]),
        0.5 * (minC[1] + maxC[1]),
        0.5 * (minC[2] + maxC[2]),
      ];
      const normal: [number, number, number] =
        s.bandSection.axis === "X"
          ? [1, 0, 0]
          : s.bandSection.axis === "Y"
            ? [0, 1, 0]
            : [0, 0, 1];
      const selector: BoundaryRegionSchema["selector"] = {
        kind: "bounding_box",
        min_corner: minC,
        max_corner: maxC,
      };
      const capRegion: RegionWithColor = {
        id,
        name: `Tapa superior (${s.bandSection.axis} >= Plano 2)`,
        color: "#f59e0b",
        selector,
      };
      const patchMeta: PatchVisualMetadata = {
        centroid,
        averageNormal: normal,
        area: Math.max(span * span * 0.25, 1),
        radius: 0.4 * span,
        triangleIndices: [],
      };
      const existingCfg = s.simpleLoads[id] ?? {
        regionId: id,
        kind: "torque" as const,
        magnitude: 10,
        unit: "Nm" as const,
        axis: "normal" as const,
        flipped: false,
      };
      const filteredRegions = s.regions.filter((r) => r.id !== id);
      const updatedLoadCases = syncSimpleLoadInCases(
        s.loadCases,
        existingCfg,
        patchMeta,
        s.unitSystem,
      );
      return {
        regions: [...filteredRegions, capRegion],
        patchMetadata: { ...s.patchMetadata, [id]: patchMeta },
        simpleLoads: { ...s.simpleLoads, [id]: existingCfg },
        loadCases: updatedLoadCases,
        selectedLoadRegionId: id,
        highlightedRegionId: id,
      };
    });
    return id;
  },

  addOpposingCapTorques: (bounds) => {
    set((s) => {
      const axIdx =
        s.bandSection.axis === "X" ? 0 : s.bandSection.axis === "Y" ? 1 : 2;
      const lo = bounds.min_corner[axIdx];
      const hi = bounds.max_corner[axIdx];
      const span = Math.max(hi - lo, 1e-6);
      const h1 = lo + s.bandSection.plane1Ratio * span;
      const h2 = lo + s.bandSection.plane2Ratio * span;
      const eps = 1e-4 * span;
      const normal: [number, number, number] =
        s.bandSection.axis === "X"
          ? [1, 0, 0]
          : s.bandSection.axis === "Y"
            ? [0, 1, 0]
            : [0, 0, 1];

      const makeCap = (
        id: string,
        name: string,
        isUpper: boolean,
        flipped: boolean,
      ): { reg: RegionWithColor; meta: PatchVisualMetadata; cfg: SimpleLoadConfig } => {
        const minC: [number, number, number] = [
          bounds.min_corner[0] - eps,
          bounds.min_corner[1] - eps,
          bounds.min_corner[2] - eps,
        ];
        const maxC: [number, number, number] = [
          bounds.max_corner[0] + eps,
          bounds.max_corner[1] + eps,
          bounds.max_corner[2] + eps,
        ];
        if (isUpper) {
          minC[axIdx] = h2 - eps;
        } else {
          maxC[axIdx] = h1 + eps;
        }
        const reg: RegionWithColor = {
          id,
          name,
          color: "#a855f7",
          selector: { kind: "bounding_box", min_corner: minC, max_corner: maxC },
        };
        const meta: PatchVisualMetadata = {
          centroid: [
            0.5 * (minC[0] + maxC[0]),
            0.5 * (minC[1] + maxC[1]),
            0.5 * (minC[2] + maxC[2]),
          ],
          averageNormal: normal,
          area: Math.max(span * span * 0.25, 1),
          radius: 0.4 * span,
          triangleIndices: [],
        };
        const existing = s.simpleLoads[id];
        const cfg: SimpleLoadConfig = {
          regionId: id,
          kind: "torque",
          magnitude: existing?.magnitude ?? 10,
          unit: existing?.kind === "torque" ? existing.unit : "Nm",
          axis: "normal",
          flipped,
        };
        return { reg, meta, cfg };
      };

      const upper = makeCap(
        "band-upper-cap",
        `Tapa superior (${s.bandSection.axis} >= Plano 2)`,
        true,
        false,
      );
      const lower = makeCap(
        "band-lower-cap",
        `Tapa inferior (${s.bandSection.axis} <= Plano 1)`,
        false,
        true,
      );

      let updatedCases = syncSimpleLoadInCases(s.loadCases, upper.cfg, upper.meta, s.unitSystem);
      updatedCases = syncSimpleLoadInCases(updatedCases, lower.cfg, lower.meta, s.unitSystem);

      const filteredRegions = s.regions.filter(
        (r) => r.id !== upper.reg.id && r.id !== lower.reg.id,
      );
      return {
        regions: [...filteredRegions, upper.reg, lower.reg],
        patchMetadata: {
          ...s.patchMetadata,
          [upper.reg.id]: upper.meta,
          [lower.reg.id]: lower.meta,
        },
        simpleLoads: {
          ...s.simpleLoads,
          [upper.reg.id]: upper.cfg,
          [lower.reg.id]: lower.cfg,
        },
        loadCases: updatedCases,
        softSprings: true,
        bandSection: {
          ...s.bandSection,
          fixLowerCap: false,
          rigidLowerCap: true,
          rigidUpperCap: true,
        },
        selectedLoadRegionId: upper.reg.id,
        highlightedRegionId: upper.reg.id,
      };
    });
  },

  addFloodFillRegion: (name, triangleIndices, patch) => {
    const id = nextId("reg-face");
    set((s) => {
      const color = REGION_PALETTE[s.regions.length % REGION_PALETTE.length];
      const selector: BoundaryRegionSchema["selector"] = patch
        ? {
            kind: "surface_patch",
            sample_points: patch.samplePoints,
            sample_normals: patch.sampleNormals,
            search_radius: patch.searchRadius,
          }
        : {
            kind: "triangle_set",
            triangle_indices: triangleIndices,
            crease_angle_deg: s.creaseAngleDeg,
          };
      const nextMeta = patch
        ? {
            ...s.patchMetadata,
            [id]: {
              centroid: patch.centroid,
              averageNormal: patch.averageNormal,
              area: patch.area,
              radius: patch.radius,
              triangleIndices,
            },
          }
        : s.patchMetadata;
      return {
        highlightedRegionId: id,
        pickingActive: false,
        pickIntent: null,
        patchMetadata: nextMeta,
        regions: [
          ...s.regions,
          { id, name: name.trim() || id, color, selector },
        ],
      };
    });
    return id;
  },

  addSimpleFixedFace: (name, triangleIndices, patch) => {
    const id = nextId("fix-face");
    set((s) => {
      const reg: RegionWithColor = {
        id,
        name: name.trim() || `Cara fija ${s.supports.length + 1}`,
        color: "#22c55e",
        selector: {
          kind: "surface_patch",
          sample_points: patch.samplePoints,
          sample_normals: patch.sampleNormals,
          search_radius: patch.searchRadius,
        },
      };
      return {
        highlightedRegionId: id,
        pickingActive: false,
        pickIntent: null,
        patchMetadata: {
          ...s.patchMetadata,
          [id]: {
            centroid: patch.centroid,
            averageNormal: patch.averageNormal,
            area: patch.area,
            radius: patch.radius,
            triangleIndices,
          },
        },
        regions: [...s.regions, reg],
        supports: [
          ...s.supports,
          { region_id: id, support_type: "fixed", restrained_dofs: [true, true, true] },
        ],
      };
    });
    return id;
  },

  addSimpleLoadFace: (name, triangleIndices, patch) => {
    const id = nextId("load-face");
    set((s) => {
      const reg: RegionWithColor = {
        id,
        name: name.trim() || `Cara carga ${Object.keys(s.simpleLoads).length + 1}`,
        color: "#f59e0b",
        selector: {
          kind: "surface_patch",
          sample_points: patch.samplePoints,
          sample_normals: patch.sampleNormals,
          search_radius: patch.searchRadius,
        },
      };
      const meta: PatchVisualMetadata = {
        centroid: patch.centroid,
        averageNormal: patch.averageNormal,
        area: patch.area,
        radius: patch.radius,
        triangleIndices,
      };
      const cfg: SimpleLoadConfig = {
        regionId: id,
        kind: "compression",
        magnitude: 50,
        unit: "kg",
        axis: "normal",
        flipped: false,
      };
      const nextLoadCases = syncSimpleLoadInCases(s.loadCases, cfg, meta, s.unitSystem);
      return {
        highlightedRegionId: id,
        selectedLoadRegionId: id,
        pickingActive: false,
        pickIntent: null,
        patchMetadata: { ...s.patchMetadata, [id]: meta },
        simpleLoads: { ...s.simpleLoads, [id]: cfg },
        regions: [...s.regions, reg],
        loadCases: nextLoadCases,
      };
    });
    return id;
  },

  updateSimpleLoad: (regionId, update) =>
    set((s) => {
      const cur = s.simpleLoads[regionId];
      if (!cur) return s;
      const nextKind = update.kind ?? cur.kind;
      const unitChangedForKind =
        update.kind && update.kind !== cur.kind && !update.unit
          ? defaultUnitForLoadKind(nextKind)
          : update.unit ?? cur.unit;
      const updatedCfg: SimpleLoadConfig = {
        ...cur,
        ...update,
        kind: nextKind,
        unit: unitChangedForKind,
      };
      const updatedRegions = s.regions.map((r) =>
        r.id === regionId
          ? { ...r, color: updatedCfg.kind === "torque" ? "#a855f7" : "#f59e0b" }
          : r,
      );
      const nextLoadCases = syncSimpleLoadInCases(
        s.loadCases,
        updatedCfg,
        s.patchMetadata[regionId],
        s.unitSystem,
      );
      return {
        regions: updatedRegions,
        simpleLoads: { ...s.simpleLoads, [regionId]: updatedCfg },
        loadCases: nextLoadCases,
      };
    }),

  addPlaneRegion: (name, point, normal, tolerance) => {
    const id = nextId("reg-plane");
    set((s) => {
      const color = REGION_PALETTE[s.regions.length % REGION_PALETTE.length];
      return {
        highlightedRegionId: id,
        regions: [
          ...s.regions,
          {
            id,
            name: name.trim() || id,
            color,
            selector: { kind: "plane", point, normal, tolerance },
          },
        ],
      };
    });
    return id;
  },

  addBoxRegion: (name, minCorner, maxCorner) => {
    const id = nextId("reg-box");
    set((s) => {
      const color = REGION_PALETTE[s.regions.length % REGION_PALETTE.length];
      return {
        highlightedRegionId: id,
        regions: [
          ...s.regions,
          {
            id,
            name: name.trim() || id,
            color,
            selector: {
              kind: "bounding_box",
              min_corner: minCorner,
              max_corner: maxCorner,
            },
          },
        ],
      };
    });
    return id;
  },

  removeRegion: (id) =>
    set((s) => {
      const restMeta = { ...s.patchMetadata };
      delete restMeta[id];
      const restSimple = { ...s.simpleLoads };
      delete restSimple[id];
      return {
        regions: s.regions.filter((r) => r.id !== id),
        supports: s.supports.filter((sup) => sup.region_id !== id),
        designZones: s.designZones.filter((dz) => dz.region_id !== id),
        patchMetadata: restMeta,
        simpleLoads: restSimple,
        selectedLoadRegionId:
          s.selectedLoadRegionId === id ? null : s.selectedLoadRegionId,
        loadCases: s.loadCases.map((lc) => ({
          ...lc,
          loads: lc.loads.filter((ld) => ld.kind === "gravity" || ld.region_id !== id),
        })),
        highlightedRegionId: s.highlightedRegionId === id ? null : s.highlightedRegionId,
      };
    }),

  addSupport: (regionId) =>
    set((s) => ({
      supports: [
        ...s.supports,
        { region_id: regionId, support_type: "fixed", restrained_dofs: [true, true, true] },
      ],
    })),

  removeSupport: (index) =>
    set((s) => ({ supports: s.supports.filter((_, idx) => idx !== index) })),

  addLoad: (loadCaseId, load) =>
    set((s) => ({
      loadCases: s.loadCases.map((lc) =>
        lc.id === loadCaseId ? { ...lc, loads: [...lc.loads, load] } : lc,
      ),
    })),

  removeLoad: (loadCaseId, index) =>
    set((s) => ({
      loadCases: s.loadCases.map((lc) =>
        lc.id === loadCaseId
          ? { ...lc, loads: lc.loads.filter((_, idx) => idx !== index) }
          : lc,
      ),
    })),

  addLoadCase: (name, weight = 1.0) =>
    set((s) => ({
      loadCases: [
        ...s.loadCases,
        {
          id: nextId("lc"),
          name: name.trim() || `Load Case ${s.loadCases.length + 1}`,
          weight,
          loads: [],
        },
      ],
    })),

  addDesignZone: (regionId, zoneType) =>
    set((s) => ({ designZones: [...s.designZones, { region_id: regionId, zone_type: zoneType }] })),

  removeDesignZone: (index) =>
    set((s) => ({ designZones: s.designZones.filter((_, idx) => idx !== index) })),

  setTopOptField: (key, val) => set({ [key]: val } as Partial<StudyBuilderState>),

  setStressConstraint: (patch) =>
    set((s) => {
      const updated = { ...s.stressConstraint, ...patch };
      const optimizerKind = updated.enabled ? "mma" : s.optimizerKind;
      return { stressConstraint: updated, optimizerKind };
    }),

  loadCantileverPreset: (boundsMin, boundsMax) => {
    const [xmin, ymin, zmin] = boundsMin;
    const [xmax, ymax, zmax] = boundsMax;
    const dx = Math.max(xmax - xmin, 1e-6);
    const tol = Math.max(dx * 1e-3, 1e-5);
    const rootId = "preset-root";
    const tipId = "preset-tip";
    set({
      regions: [
        {
          id: rootId,
          name: "Root Clamp (X min)",
          color: "#22c55e",
          selector: {
            kind: "plane",
            point: [xmin, 0.5 * (ymin + ymax), 0.5 * (zmin + zmax)],
            normal: [1, 0, 0],
            tolerance: tol,
          },
        },
        {
          id: tipId,
          name: "Tip Load Pad (X max)",
          color: "#f59e0b",
          selector: {
            kind: "bounding_box",
            min_corner: [xmax - tol, ymin, zmin],
            max_corner: [xmax + tol, ymax, zmin + 0.5 * (zmax - zmin) + tol],
          },
        },
      ],
      supports: [{ region_id: rootId, support_type: "fixed", restrained_dofs: [true, true, true] }],
      loadCases: [
        {
          id: "lc-1",
          name: "Cantilever Shear",
          weight: 1.0,
          loads: [{ kind: "force", region_id: tipId, force_vector: [0, 0, -500] }],
        },
      ],
      patchMetadata: {},
      simpleLoads: {},
      designZones: [],
      highlightedRegionId: rootId,
    });
  },

  resetStudy: () =>
    set({
      regions: [],
      supports: [],
      loadCases: [{ id: "lc-1", name: "Load Case 1", weight: 1.0, loads: [] }],
      patchMetadata: {},
      simpleLoads: {},
      designZones: [],
      pickIntent: null,
      pickingActive: false,
      highlightedRegionId: null,
      selectedLoadRegionId: null,
      bandSection: {
        enabled: false,
        axis: "Z",
        plane1Ratio: 0.2,
        plane2Ratio: 0.8,
        fixLowerCap: true,
        rigidLowerCap: false,
        rigidUpperCap: true,
        protectOutsideInTopOpt: true,
      },
      softSprings: false,
    }),
}));
