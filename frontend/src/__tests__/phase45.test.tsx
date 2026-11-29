import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "@/App";
import {
  buildTriangleAdjacency,
  computePatchSummary,
  floodFillTriangles,
} from "@/engine/floodFillPicker";
import {
  buildBackendLoad,
  computeDirectionVector,
  KG_TO_NEWTONS,
  toNewtons,
  toSolverTorque,
} from "@/engine/unitConversions";
import { computeAutoDeformFactor } from "@/features/viewport/VtkResultsViewport";
import { applyCadCreaseNormals, sceneRegistry } from "@/engine/sceneRegistry";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

function wrapWithQuery(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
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
    expect(summary.samplePoints.length).toBe(2);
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
              version: "0.5.0a0",
              execution_mode: "local_first",
              supported_formats: ["stl", "obj", "ply", "step"],
              gmsh_available: true,
              supported_elements: ["H8", "C3D4", "C3D10"],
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

    const user = userEvent.setup();
    await user.click(screen.getByTestId("ui-mode-advanced-btn"));
    expect(screen.getByRole("tab", { name: /Modelo|Model/i })).toBeInTheDocument();

    await user.click(screen.getByTestId("ui-mode-simple-btn"));
    expect(screen.getByTestId("wizard-step-2")).toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  it("defaults to real 1x deformation, reconstructed GLB TopOpt view, and splits sharp CAD crease normals", () => {
    const ppState = usePostProcessStore.getState();
    expect(ppState.deformMode).toBe("real");
    expect(ppState.topOptViewMode).toBe("reconstructed_glb");

    const indexedBox = new THREE.BoxGeometry(10, 10, 10);
    const creased = applyCadCreaseNormals(indexedBox, 35);
    const res = sceneRegistry.registerR3fGeometry("test-crease-box", creased);
    // toCreasedNormals expands to non-indexed 36 vertices (12 triangles * 3) with crisp normals
    expect(res.vertexCount).toBe(36);
    expect(res.geometry.getAttribute("normal")).toBeDefined();
    sceneRegistry.deleteResource("test-crease-box");
  });
});
