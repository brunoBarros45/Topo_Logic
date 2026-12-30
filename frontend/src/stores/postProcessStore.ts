import { create } from "zustand";

import type { ColormapName } from "@/engine/colormaps";
import type { TorsionAxisSpec } from "@/engine/rotationalWarp";

export type ScalarFieldName =
  | "von_mises"
  | "von_mises_unaveraged"
  | "sigma_1"
  | "sigma_2"
  | "sigma_3"
  | "tresca_shear"
  | "equivalent_strain"
  | "displacement_magnitude"
  | "safety_factor";
export type TopOptViewMode = "vti_isosurface" | "reconstructed_glb";
export type DeformMode = "auto" | "real" | "custom";

export interface ClipAxisState {
  enabled: boolean;
  ratio: number; // 0..1 across bounding box axis
}

export interface ProbeReading {
  pointId: number;
  position: [number, number, number];
  value: number;
  field: ScalarFieldName;
  unit: string;
  basePosition?: [number, number, number];
  displacement?: [number, number, number];
  displacementMag?: number;
  vonMises?: number;
  safetyFactor?: number;
  lengthUnit?: string;
  stressUnit?: string;
}

export interface MeasurePoint {
  id: number;
  pointId?: number;
  basePos: [number, number, number];
  disp?: [number, number, number];
}

export interface DeformedExtentSummary {
  origSize: [number, number, number];
  defSize: [number, number, number];
  unit: string;
}

export interface ActiveModeOverlay {
  artifactKey: string;
  modeIndex: number;
  label: string;
  isBuckling: boolean;
}

export interface ActiveFatigueOverlay {
  artifactKey: string;
  field: "fatigue_log10_life" | "fatigue_safety_factor" | "miner_damage";
  label: string;
}

export interface PostProcessState {
  activeLoadCaseId: string | null;
  activeModeOverlay: ActiveModeOverlay | null;
  activeFatigueOverlay: ActiveFatigueOverlay | null;
  scalarField: ScalarFieldName;
  colormap: ColormapName;
  autoRange: boolean;
  manualMin: number;
  manualMax: number;
  deformEnabled: boolean;
  deformMode: DeformMode;
  visualAmplitudePct: number;
  deformScale: number;
  lastAppliedScaleFactor: number;
  animateDeform: boolean;
  rotationalWarpEnabled: boolean;
  activeTorsionAxis: TorsionAxisSpec | null;
  showGhostWireframe: boolean;
  showReactions: boolean;
  reactionScale: number;
  selectedReactionRegionId: string | null;
  lockCompareScale: boolean;
  clipX: ClipAxisState;
  clipY: ClipAxisState;
  clipZ: ClipAxisState;
  densityThreshold: number;
  topOptViewMode: TopOptViewMode;
  probeReading: ProbeReading | null;
  measureMode: boolean;
  measurePoints: MeasurePoint[];
  deformedExtentSummary: DeformedExtentSummary | null;
  drawerOpen: boolean;

  setActiveLoadCaseId: (id: string | null) => void;
  setActiveModeOverlay: (overlay: ActiveModeOverlay | null) => void;
  setActiveFatigueOverlay: (overlay: ActiveFatigueOverlay | null) => void;
  setScalarField: (field: ScalarFieldName) => void;
  setColormap: (cmap: ColormapName) => void;
  setAutoRange: (auto: boolean) => void;
  setManualRange: (minVal: number, maxVal: number) => void;
  setDeformEnabled: (enabled: boolean) => void;
  setDeformMode: (mode: DeformMode) => void;
  setVisualAmplitudePct: (pct: number) => void;
  setDeformScale: (scale: number) => void;
  setLastAppliedScaleFactor: (factor: number) => void;
  setAnimateDeform: (animate: boolean) => void;
  setRotationalWarpEnabled: (enabled: boolean) => void;
  setActiveTorsionAxis: (axis: TorsionAxisSpec | null) => void;
  setShowGhostWireframe: (show: boolean) => void;
  setShowReactions: (show: boolean) => void;
  setReactionScale: (scale: number) => void;
  setSelectedReactionRegionId: (regionId: string | null) => void;
  setLockCompareScale: (lock: boolean) => void;
  setClipAxis: (axis: "clipX" | "clipY" | "clipZ", patch: Partial<ClipAxisState>) => void;
  setDensityThreshold: (threshold: number) => void;
  setTopOptViewMode: (mode: TopOptViewMode) => void;
  setProbeReading: (reading: ProbeReading | null) => void;
  setMeasureMode: (enabled: boolean) => void;
  addMeasurePoint: (pt: Omit<MeasurePoint, "id">) => void;
  clearMeasurePoints: () => void;
  setDeformedExtentSummary: (summary: DeformedExtentSummary | null) => void;
  setDrawerOpen: (open: boolean) => void;
}

export const usePostProcessStore = create<PostProcessState>((set) => ({
  activeLoadCaseId: null,
  activeModeOverlay: null,
  activeFatigueOverlay: null,
  scalarField: "von_mises",
  colormap: "turbo",
  autoRange: true,
  manualMin: 0,
  manualMax: 100,
  deformEnabled: true,
  deformMode: "real",
  visualAmplitudePct: 10,
  deformScale: 10,
  lastAppliedScaleFactor: 1,
  animateDeform: false,
  rotationalWarpEnabled: true,
  activeTorsionAxis: null,
  showGhostWireframe: false,
  showReactions: true,
  reactionScale: 1.0,
  selectedReactionRegionId: null,
  lockCompareScale: true,
  clipX: { enabled: false, ratio: 0.5 },
  clipY: { enabled: false, ratio: 0.5 },
  clipZ: { enabled: false, ratio: 0.5 },
  densityThreshold: 0.5,
  topOptViewMode: "reconstructed_glb",
  probeReading: null,
  measureMode: false,
  measurePoints: [],
  deformedExtentSummary: null,
  drawerOpen: false,

  setActiveLoadCaseId: (activeLoadCaseId) => set({ activeLoadCaseId }),
  setActiveModeOverlay: (activeModeOverlay) => set({ activeModeOverlay }),
  setActiveFatigueOverlay: (activeFatigueOverlay) => set({ activeFatigueOverlay }),
  setScalarField: (scalarField) => set({ scalarField, probeReading: null }),
  setColormap: (colormap) => set({ colormap }),
  setAutoRange: (autoRange) => set({ autoRange }),
  setManualRange: (manualMin, manualMax) => set({ manualMin, manualMax }),
  setDeformEnabled: (deformEnabled) => set({ deformEnabled }),
  setDeformMode: (deformMode) => set({ deformMode }),
  setVisualAmplitudePct: (visualAmplitudePct) => set({ visualAmplitudePct }),
  setDeformScale: (deformScale) => set({ deformScale, deformMode: "custom" }),
  setLastAppliedScaleFactor: (lastAppliedScaleFactor) => set({ lastAppliedScaleFactor }),
  setAnimateDeform: (animateDeform) => set({ animateDeform }),
  setRotationalWarpEnabled: (rotationalWarpEnabled) => set({ rotationalWarpEnabled }),
  setActiveTorsionAxis: (activeTorsionAxis) => set({ activeTorsionAxis }),
  setShowGhostWireframe: (showGhostWireframe) => set({ showGhostWireframe }),
  setShowReactions: (showReactions) => set({ showReactions }),
  setReactionScale: (reactionScale) => set({ reactionScale }),
  setSelectedReactionRegionId: (selectedReactionRegionId) =>
    set({ selectedReactionRegionId }),
  setLockCompareScale: (lockCompareScale) => set({ lockCompareScale }),
  setClipAxis: (axis, patch) =>
    set((s) => ({
      [axis]: { ...s[axis], ...patch },
    })),
  setDensityThreshold: (densityThreshold) => set({ densityThreshold }),
  setTopOptViewMode: (topOptViewMode) => set({ topOptViewMode }),
  setProbeReading: (probeReading) => set({ probeReading }),
  setMeasureMode: (measureMode) => set({ measureMode }),
  addMeasurePoint: (pt) =>
    set((s) => {
      const next: MeasurePoint = { ...pt, id: Date.now() + s.measurePoints.length };
      return {
        measurePoints: s.measurePoints.length >= 2 ? [next] : [...s.measurePoints, next],
      };
    }),
  clearMeasurePoints: () => set({ measurePoints: [] }),
  setDeformedExtentSummary: (deformedExtentSummary) => set({ deformedExtentSummary }),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
}));
