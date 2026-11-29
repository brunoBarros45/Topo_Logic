import { create } from "zustand";

import type { ColormapName } from "@/engine/colormaps";
import type { TorsionAxisSpec } from "@/engine/rotationalWarp";

export type ScalarFieldName = "von_mises" | "displacement_magnitude" | "safety_factor";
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
}

export interface PostProcessState {
  activeLoadCaseId: string | null;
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
  clipX: ClipAxisState;
  clipY: ClipAxisState;
  clipZ: ClipAxisState;
  densityThreshold: number;
  topOptViewMode: TopOptViewMode;
  probeReading: ProbeReading | null;
  drawerOpen: boolean;

  setActiveLoadCaseId: (id: string | null) => void;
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
  setClipAxis: (axis: "clipX" | "clipY" | "clipZ", patch: Partial<ClipAxisState>) => void;
  setDensityThreshold: (threshold: number) => void;
  setTopOptViewMode: (mode: TopOptViewMode) => void;
  setProbeReading: (reading: ProbeReading | null) => void;
  setDrawerOpen: (open: boolean) => void;
}

export const usePostProcessStore = create<PostProcessState>((set) => ({
  activeLoadCaseId: null,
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
  clipX: { enabled: false, ratio: 0.5 },
  clipY: { enabled: false, ratio: 0.5 },
  clipZ: { enabled: false, ratio: 0.5 },
  densityThreshold: 0.5,
  topOptViewMode: "reconstructed_glb",
  probeReading: null,
  drawerOpen: false,

  setActiveLoadCaseId: (activeLoadCaseId) => set({ activeLoadCaseId }),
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
  setClipAxis: (axis, patch) =>
    set((s) => ({
      [axis]: { ...s[axis], ...patch },
    })),
  setDensityThreshold: (densityThreshold) => set({ densityThreshold }),
  setTopOptViewMode: (topOptViewMode) => set({ topOptViewMode }),
  setProbeReading: (probeReading) => set({ probeReading }),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
}));
