import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "@/App";
import { HelpTip } from "@/components/ui/help-tip";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  buildTriangleAdjacency,
  computePatchSummary,
  floodFillTriangles,
} from "@/engine/floodFillPicker";
import {
  computeInfillEstimate,
  computeScaleBarSpec,
  formatMass,
  pickNiceScaleLength,
} from "@/engine/infillModel";
import {
  buildBackendLoad,
  computeDirectionVector,
  KG_TO_NEWTONS,
  toNewtons,
  toSolverTorque,
} from "@/engine/unitConversions";
import { computeAutoDeformFactor } from "@/features/viewport/VtkResultsViewport";
import { applyDisplacementWarp } from "@/engine/rotationalWarp";
import { applyCadCreaseNormals, sceneRegistry } from "@/engine/sceneRegistry";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { compileSectionBand, useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

function wrapWithQuery(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

describe("Unit Conversions & Intuitive Load Compilation", () => {
  it("converts kg, kN, Nm, and kg·cm accurately to solver units", () => {
    expect(toNewtons(10, "kg")).toBeCloseTo(10 * KG_TO_NEWTONS, 4);
    expect(toNewtons(2.5, "kN")).toBeCloseTo(2500, 4);
    expect(toSolverTorque(5, "Nm", "mm_N_MPa")).toBeCloseTo(5000, 4);
    expect(toSolverTorque(5, "Nm", "m_N_Pa")).toBeCloseTo(5, 4);
    expect(toSolverTorque(10, "kgcm", "mm_N_MPa")).toBeCloseTo(10 * KG_TO_NEWTONS * 10, 3);
  });

  it("computes inward compression, outward tension, and flips directions cleanly", () => {
    const faceNormal: [number, number, number] = [0, 0, 1];
    expect(computeDirectionVector("compression", "normal", faceNormal, false)).toEqual([
      -0,
      -0,
      -1,
    ]);
    expect(computeDirectionVector("compression", "normal", faceNormal, true)).toEqual([
      0, 0, 1,
    ]);
    expect(computeDirectionVector("tension", "normal", faceNormal, false)).toEqual([
      0, 0, 1,
    ]);

    const torquePayload = buildBackendLoad(
      {
        regionId: "face-1",
        kind: "torque",
        magnitude: 12,
        unit: "Nm",
        axis: "normal",
        flipped: false,
        faceNormal: [1, 0, 0],
      },
      "mm_N_MPa",
    );
    expect(torquePayload).toEqual({
      kind: "torque",
      region_id: "face-1",
      torque_magnitude: 12000,
      axis: [1, 0, 0],
    });
  });
});

describe("Scale-Invariant Flood-Fill & VTK Auto-Deformation", () => {
  it("selects planar face on micro meter-scale geometry (0.005 m) and computes patch summary", () => {
    const microBox = new THREE.BoxGeometry(0.005, 0.002, 0.002);
    const nonIndexed = microBox.toNonIndexed();
    const adj = buildTriangleAdjacency(nonIndexed);
    const picked = floodFillTriangles(adj, 0, 22);
    expect(picked.length).toBe(2);

    const summary = computePatchSummary(nonIndexed, picked);
    expect(summary.area).toBeGreaterThan(0);
    expect(summary.samplePoints.length).toBeGreaterThan(2);
    expect(summary.searchRadius).toBeGreaterThan(0);
    microBox.dispose();
    nonIndexed.dispose();
  });

  it("auto-normalizes visual deformation factor independently of stiffness scale", () => {
    // 100 mm diagonal, max displacement 0.01 mm, 10% visual target => factor = 1000
    const factor = computeAutoDeformFactor([0, 80, 0, 60, 0, 0], 0.01, 10);
    expect(factor).toBeCloseTo(1000, 1);
    expect(computeAutoDeformFactor([0, 80, 0, 60, 0, 0], 0, 10)).toBe(0);
  });
});

describe("Simple Mode 4-Step Wizard & Mode Toggle", () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({
      uiMode: "simple",
      wizardStep: 1,
      activeProjectId: "proj-1",
      activeGeometryId: null,
      activeMeshId: null,
      activeJobId: null,
    });
    useStudyBuilderStore.getState().resetStudy();
  });

  it("starts in Simple Mode with 4-step wizard and switches to Advanced Mode preserving state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/health")) {
          return {
            ok: true,
            json: async () => ({
              status: "ok",
              version: "0.6.11a0",
              execution_mode: "local_first",
              supported_formats: ["stl", "obj", "ply", "step"],
              gmsh_available: true,
              supported_elements: ["H8", "HEX20", "C3D4", "C3D10"],
            }),
          };
        }
        if (url.includes("/projects") && !url.includes("/geometries") && !url.includes("/meshes") && !url.includes("/jobs")) {
          return {
            ok: true,
            json: async () => [
              { id: "proj-1", name: "Mi Proyecto", description: "", created_at: "2026-11-28T00:00:00Z" },
            ],
          };
        }
        return { ok: true, json: async () => [] };
      }),
    );

    render(wrapWithQuery(<App />));
    expect(screen.getByTestId("wizard-step-1")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-step-4")).toBeInTheDocument();
    expect(screen.getByTestId("empty-viewport-hint")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByTestId("ui-mode-advanced-btn"));
    expect(screen.getByRole("tab", { name: /Modelo|Model/i })).toBeInTheDocument();

    await user.click(screen.getByTestId("ui-mode-simple-btn"));
    expect(screen.getByTestId("wizard-step-2")).toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  it("starts with empty selection, null compareJobId, and clears activeJobId when geometry changes", () => {
    const initial = useWorkspaceStore.getState();
    expect(initial.activeGeometryId).toBeNull();
    expect(initial.activeMeshId).toBeNull();
    expect(initial.activeJobId).toBeNull();
    expect(initial.compareJobId).toBeNull();

    initial.setActiveGeometryId("geom-1");
    initial.setActiveMeshId("mesh-1");
    initial.setActiveJobId("job-1");
    expect(useWorkspaceStore.getState().activeJobId).toBe("job-1");

    useWorkspaceStore.getState().setActiveGeometryId("geom-2");
    const afterChange = useWorkspaceStore.getState();
    expect(afterChange.activeGeometryId).toBe("geom-2");
    expect(afterChange.activeMeshId).toBeNull();
    expect(afterChange.activeJobId).toBeNull();
  });

  it("defaults to real 1x deformation, wireframe off, reconstructed GLB TopOpt view, and splits CAD crease normals", () => {
    const ppState = usePostProcessStore.getState();
    expect(ppState.deformMode).toBe("real");
    expect(ppState.showGhostWireframe).toBe(false);
    expect(ppState.topOptViewMode).toBe("reconstructed_glb");

    ppState.setShowGhostWireframe(true);
    expect(usePostProcessStore.getState().showGhostWireframe).toBe(true);
    usePostProcessStore.getState().setShowGhostWireframe(false);

    const indexedBox = new THREE.BoxGeometry(10, 10, 10);
    const creased = applyCadCreaseNormals(indexedBox, 35);
    const res = sceneRegistry.registerR3fGeometry("test-crease-box", creased);
    // toCreasedNormals expands to non-indexed 36 vertices (12 triangles * 3) with crisp normals
    expect(res.vertexCount).toBe(36);
    expect(res.geometry.getAttribute("normal")).toBeDefined();
    sceneRegistry.deleteResource("test-crease-box");
  });

  it("applies Rodrigues rotational warp without radial cone expansion under large twist angles", () => {
    const r = 10;
    const base = new Float32Array([r, 0, 15, 0, 0, 15]);
    // Tangential displacements corresponding to theta = 60 deg and 90 deg
    const theta60 = Math.PI / 3;
    const disp60 = new Float32Array([0, r * theta60, 0.2, 0, 0, 0.2]);
    const out = new Float32Array(6);

    applyDisplacementWarp(base, disp60, out, 1, {
      origin: [0, 0, 0],
      axis: [0, 0, 1],
    });
    const newRadius = Math.hypot(out[0], out[1]);
    expect(newRadius).toBeCloseTo(r, 4);
    expect(out[0]).toBeCloseTo(r * Math.cos(theta60), 4);
    expect(out[1]).toBeCloseTo(r * Math.sin(theta60), 4);
    expect(out[2]).toBeCloseTo(15.2, 4);
    // Axis center point stays centered axially without NaN
    expect(out[5]).toBeCloseTo(15.2, 4);
  });

  it("enforces plane1 <= plane2 - 0.05 gap and compiles physical SectionBand coordinates", () => {
    const store = useStudyBuilderStore.getState();
    store.setBandSection({ enabled: true, axis: "Z", plane1Ratio: 0.9, plane2Ratio: 0.4 });
    const band = useStudyBuilderStore.getState().bandSection;
    expect(band.plane2Ratio - band.plane1Ratio).toBeGreaterThanOrEqual(0.049);

    store.setBandSection({ enabled: true, axis: "Z", plane1Ratio: 0.25, plane2Ratio: 0.75 });
    const compiled = compileSectionBand(useStudyBuilderStore.getState().bandSection, {
      min_corner: [-5, -5, 0],
      max_corner: [5, 5, 40],
    });
    expect(compiled).toEqual({
      axis: "Z",
      plane1_coord: 10,
      plane2_coord: 30,
      fix_lower_cap: true,
      rigid_lower_cap: false,
      rigid_upper_cap: true,
      protect_outside_in_topopt: true,
      rigid_stiffness_factor: 500,
    });
  });

  it("opens HelpTip on immediate click, closes on Escape, and respects 3000ms hover delay", async () => {
    vi.useFakeTimers();
    render(
      <TooltipProvider>
        <HelpTip topic="Proteger tapas" text="Explicación detallada de prueba" />
      </TooltipProvider>,
    );
    const btn = screen.getByRole("button", { name: /Ayuda: Proteger tapas/i });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Hover waits 3000ms before opening
    fireEvent.mouseEnter(btn);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Clicking toggles immediately without waiting 3s
    fireEvent.click(btn);
    expect(screen.getAllByText(/Explicación detallada de prueba/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("creates opposing cap torques for Estrujar mode and twists ends oppositely via Rodrigues warp", () => {
    const store = useStudyBuilderStore.getState();
    store.setBandSection({ enabled: true, axis: "Z", plane1Ratio: 0.2, plane2Ratio: 0.8 });
    store.addOpposingCapTorques({ min_corner: [-5, -5, 0], max_corner: [5, 5, 40] });

    const next = useStudyBuilderStore.getState();
    expect(next.softSprings).toBe(true);
    expect(next.bandSection.fixLowerCap).toBe(false);
    expect(next.bandSection.rigidLowerCap).toBe(true);
    expect(next.bandSection.rigidUpperCap).toBe(true);
    expect(next.loadCases[0].loads.length).toBe(2);

    const axes = next.loadCases[0].loads.map((ld) => (ld.kind === "torque" ? ld.axis : null));
    expect(axes).toEqual([
      [0, 0, 1],
      [-0, -0, -1],
    ]);

    // Counter-torsion displacement warp: top twists +30 deg, bottom twists -30 deg, preserving radius
    const r = 10;
    const th = Math.PI / 6;
    const base = new Float32Array([r, 0, 20, r, 0, -20]);
    const disp = new Float32Array([0, r * th, 0, 0, -r * th, 0]);
    const out = new Float32Array(6);
    applyDisplacementWarp(base, disp, out, 1, { origin: [0, 0, 0], axis: [0, 0, 1] });
    expect(Math.hypot(out[0], out[1])).toBeCloseTo(r, 4);
    expect(Math.hypot(out[3], out[4])).toBeCloseTo(r, 4);
    expect(out[1]).toBeGreaterThan(0);
    expect(out[4]).toBeLessThan(0);
  });

  it("supports toggling between Real (1x) and exaggerated deformation modes while animation is active", () => {
    const pp = usePostProcessStore.getState();
    pp.setAnimateDeform(true);
    pp.setDeformMode("real");
    expect(usePostProcessStore.getState().animateDeform).toBe(true);
    expect(usePostProcessStore.getState().deformMode).toBe("real");

    pp.setVisualAmplitudePct(12);
    pp.setDeformMode("auto");
    expect(usePostProcessStore.getState().deformMode).toBe("auto");
    expect(usePostProcessStore.getState().visualAmplitudePct).toBe(12);

    pp.setDeformMode("real");
    pp.setAnimateDeform(false);
    expect(usePostProcessStore.getState().deformMode).toBe("real");
  });

  it("computes infill weight, Gibson-Ashby effective stiffness/strength, scale bars, and 2-point ruler state", () => {
    // 10x10x10 mm PLA cube (volume = 1000 mm^3, surfaceArea = 600 mm^2, rho = 1240 kg/m^3 -> 1.24 g solid)
    const solid = computeInfillEstimate({
      volume: 1000,
      surfaceArea: 600,
      unitSystem: "mm_N_MPa",
      densityKgM3: 1240,
      youngsModulus: 3200,
      yieldStrength: 50,
      infillPercent: 100,
      shellThicknessMm: 0,
      pattern: "gyroid",
    });
    expect(solid.effectiveRelativeDensity).toBeCloseTo(1.0, 5);
    expect(solid.effectiveMassG).toBeCloseTo(1.24, 4);
    expect(formatMass(solid.effectiveMassG)).toBe("1.24 g");

    const pure20 = computeInfillEstimate({
      volume: 1000,
      surfaceArea: 600,
      unitSystem: "mm_N_MPa",
      densityKgM3: 1240,
      youngsModulus: 3200,
      yieldStrength: 50,
      infillPercent: 20,
      shellThicknessMm: 0,
      pattern: "gyroid",
    });
    expect(pure20.effectiveRelativeDensity).toBeCloseTo(0.2, 5);
    expect(pure20.effectiveMassG).toBeCloseTo(0.248, 4);
    expect(pure20.effectiveYoungsModulus).toBeCloseTo(3200 * 0.2 ** 2.0, 2);

    const walled20 = computeInfillEstimate({
      volume: 1000,
      surfaceArea: 600,
      unitSystem: "mm_N_MPa",
      densityKgM3: 1240,
      youngsModulus: 3200,
      yieldStrength: 50,
      infillPercent: 20,
      shellThicknessMm: 0.8,
      pattern: "gyroid",
    });
    // 3D shrinkage: 1 - (1 - 600*0.8/3000)^3 = 1 - 0.84^3 = 0.407296 -> mass density ≈ 0.5258
    expect(walled20.shellFraction).toBeCloseTo(0.4073, 3);
    expect(walled20.effectiveRelativeDensity).toBeCloseTo(0.5258, 3);
    expect(walled20.effectiveYoungsModulus).toBeLessThan(400);

    // 37x20x7 mm PETG cap (V=3449 mm^3, S=2371 mm^2) at 15% gyroid + 0.8 mm walls:
    // Hashin-Shtrikman avoids turning the part into a 1000+ MPa pseudo-solid
    const petgCap = computeInfillEstimate({
      volume: 3449,
      surfaceArea: 2371,
      unitSystem: "mm_N_MPa",
      densityKgM3: 1270,
      youngsModulus: 2100,
      yieldStrength: 45,
      infillPercent: 15,
      shellThicknessMm: 0.8,
      pattern: "gyroid",
    });
    expect(petgCap.effectiveYoungsModulus).toBeGreaterThan(2100 * 0.15 ** 2.0);
    expect(petgCap.effectiveYoungsModulus).toBeLessThan(200);
    expect(petgCap.effectiveYieldStrength).toBeLessThan(8);

    expect(pickNiceScaleLength(24)).toBe(20);
    expect(pickNiceScaleLength(9.5)).toBe(5);
    const bar = computeScaleBarSpec(4.0, 96);
    expect(bar?.worldLength).toBe(20);
    expect(bar?.widthPx).toBe(80);

    const pp = usePostProcessStore.getState();
    pp.clearMeasurePoints();
    pp.setMeasureMode(true);
    pp.addMeasurePoint({ basePos: [0, 0, 0] });
    pp.addMeasurePoint({ basePos: [10, 0, 0] });
    expect(usePostProcessStore.getState().measurePoints.length).toBe(2);
    // 3rd point starts a new measurement cleanly
    pp.addMeasurePoint({ basePos: [5, 5, 0] });
    expect(usePostProcessStore.getState().measurePoints.length).toBe(1);
    pp.setMeasureMode(false);
    pp.clearMeasurePoints();
  });

  it("samples large triangles with interior subdivisions and covers full 0..N-1 range on dense patches", () => {
    // 1. Large 2-triangle rectangle 40x20 mm
    const largeQuad = new THREE.PlaneGeometry(40, 20, 1, 1);
    largeQuad.translate(20, 10, 0);
    const largeSummary = computePatchSummary(largeQuad, [0, 1]);
    const xsLarge = largeSummary.samplePoints.map((p) => p[0]);
    const ysLarge = largeSummary.samplePoints.map((p) => p[1]);
    expect(largeSummary.samplePoints.length).toBeGreaterThan(10);
    expect(Math.min(...xsLarge)).toBeCloseTo(0, 4);
    expect(Math.max(...xsLarge)).toBeCloseTo(40, 4);
    expect(Math.min(...ysLarge)).toBeCloseTo(0, 4);
    expect(Math.max(...ysLarge)).toBeCloseTo(20, 4);

    // 2. Dense 400-triangle strip (> maxSamples=120): must cover full [0..100] X span, not stop early
    const denseStrip = new THREE.PlaneGeometry(100, 10, 200, 1);
    denseStrip.translate(50, 5, 0);
    const triIndices = Array.from({ length: 400 }, (_, i) => i);
    const denseSummary = computePatchSummary(denseStrip, triIndices, 120);
    const xsDense = denseSummary.samplePoints.map((p) => p[0]);
    expect(denseSummary.samplePoints.length).toBe(120);
    expect(Math.min(...xsDense)).toBeLessThan(1.0);
    expect(Math.max(...xsDense)).toBeGreaterThan(99.0);
  });

  it("defaults H8 formulation to anti-locking B-bar and allows toggling to standard", () => {
    const store = useStudyBuilderStore.getState();
    expect(store.h8Formulation).toBe("b_bar");
    store.setH8Formulation("standard");
    expect(useStudyBuilderStore.getState().h8Formulation).toBe("standard");
    store.setH8Formulation("b_bar");
    expect(useStudyBuilderStore.getState().h8Formulation).toBe("b_bar");
  });

  it("toggles 3D mesh quality map metric and resets overlay on geometry switch", () => {
    const ws = useWorkspaceStore.getState();
    ws.setMeshQualityMapActive(true);
    ws.setMeshQualityMetric("aspect_ratio");
    expect(useWorkspaceStore.getState().meshQualityMapActive).toBe(true);
    expect(useWorkspaceStore.getState().meshQualityMetric).toBe("aspect_ratio");
    ws.setActiveGeometryId("geom-next");
    expect(useWorkspaceStore.getState().meshQualityMapActive).toBe(false);
  });

  it("supports FDM orthotropy configuration and custom material library persistence", () => {
    const store = useStudyBuilderStore.getState();
    store.setOrthotropy({ enabled: true, layer_axis: "X", e_interlayer_ratio: 0.55 });
    expect(useStudyBuilderStore.getState().orthotropy.enabled).toBe(true);
    expect(useStudyBuilderStore.getState().orthotropy.layer_axis).toBe("X");
    store.setCustomMaterialField("name", "My Custom PETG");
    store.saveCustomMaterialToLibrary();
    expect(
      useStudyBuilderStore
        .getState()
        .customMaterialsLibrary.some((m) => m.name === "My Custom PETG"),
    ).toBe(true);
    store.setOrthotropy({ enabled: false, layer_axis: "Z", e_interlayer_ratio: 0.65 });
  });

  it("toggles volumetric gravity load and manages load combinations", () => {
    const store = useStudyBuilderStore.getState();
    store.toggleGravityLoad(true, "-Z");
    expect(
      useStudyBuilderStore.getState().loadCases[0].loads.some((l) => l.kind === "gravity"),
    ).toBe(true);
    store.addLoadCombination({ id: "c-1", name: "Combo 1", factors: [["lc-1", 1.5]] });
    expect(useStudyBuilderStore.getState().loadCombinations.length).toBe(1);
    store.removeLoadCombination("c-1");
    expect(useStudyBuilderStore.getState().loadCombinations.length).toBe(0);
    store.toggleGravityLoad(false);
    expect(
      useStudyBuilderStore.getState().loadCases[0].loads.some((l) => l.kind === "gravity"),
    ).toBe(false);
  });

  it("controls 3D reaction glyphs, scientific fields, and synchronized compare scale", () => {
    const pp = usePostProcessStore.getState();
    pp.setShowReactions(false);
    pp.setReactionScale(1.8);
    pp.setScalarField("tresca_shear");
    pp.setLockCompareScale(false);
    expect(usePostProcessStore.getState().showReactions).toBe(false);
    expect(usePostProcessStore.getState().reactionScale).toBeCloseTo(1.8);
    expect(usePostProcessStore.getState().scalarField).toBe("tresca_shear");
    expect(usePostProcessStore.getState().lockCompareScale).toBe(false);
    pp.setShowReactions(true);
    pp.setReactionScale(1.0);
    pp.setScalarField("von_mises");
    pp.setLockCompareScale(true);
  });
});
