import { expect, test } from "@playwright/test";

function makeBoxBinaryStl(lx = 20, ly = 10, lz = 10): Buffer {
  const v: [number, number, number][] = [
    [0, 0, 0],
    [lx, 0, 0],
    [lx, ly, 0],
    [0, ly, 0],
    [0, 0, lz],
    [lx, 0, lz],
    [lx, ly, lz],
    [0, ly, lz],
  ];
  const tris: [number, number, number][] = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6],
    [3, 0, 4], [3, 4, 7],
  ];
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write("Topo_Logic E2E Binary STL", 0, "ascii");
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach(([i0, i1, i2], idx) => {
    const off = 84 + idx * 50;
    const pts = [v[i0], v[i1], v[i2]];
    buf.writeFloatLE(0, off);
    buf.writeFloatLE(0, off + 4);
    buf.writeFloatLE(0, off + 8);
    pts.forEach((p, k) => {
      buf.writeFloatLE(p[0], off + 12 + k * 12);
      buf.writeFloatLE(p[1], off + 16 + k * 12);
      buf.writeFloatLE(p[2], off + 20 + k * 12);
    });
  });
  return buf;
}

test("Simple Mode 4-step CAE workflow + Advanced Mode TopOpt & Recharts", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => {
    console.error("[E2E pageerror]", err);
    pageErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      console.error("[E2E console.error]", msg.text());
    }
  });

  await page.goto("/");
  await expect(page.getByText(/v0\.6\./)).toBeVisible();
  await expect(page.getByAltText("Topo_Logic logo")).toBeVisible();
  await expect(page.getByTestId("empty-viewport-hint")).toBeVisible();

  // 1. Simple Mode starts ready without manual project creation — Upload small box STL
  await page.getByTestId("geometry-file-input").setInputFiles({
    name: "small_part.stl",
    mimeType: "application/octet-stream",
    buffer: makeBoxBinaryStl(20, 10, 10),
  });
  await expect(page.getByText(/Estanca|Watertight/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Fidelidad/i)).toBeVisible({ timeout: 25_000 });

  // Verify infill density & live printed weight estimator + 2-point ruler toggle
  await expect(page.getByTestId("infill-control-card")).toBeVisible();
  await expect(page.getByTestId("part-weight-summary")).toBeVisible();
  await page.getByTestId("infill-preset-20").click();
  await expect(page.getByTestId("part-weight-summary")).toContainText("20%");
  await page.getByTestId("infill-preset-100").click();

  await page.getByTestId("toggle-measure-btn").click();
  await expect(page.getByTestId("measure-readout-card")).toBeVisible();
  await page.getByTestId("toggle-measure-btn").click();

  // 2. Step 2 — Exercise 2-Plane Section Band (both Fixed & Wring/Estrujar modes) + opposing torques + CAD picking
  await page.getByTestId("wizard-step-2").click();
  await page.getByTestId("band-section-toggle").click();
  await expect(page.getByTestId("band-plane1-slider")).toBeVisible();
  await page.getByTestId("band-axis-Z").click();
  await page.getByTestId("band-mode-wring-btn").click();
  await page.getByTestId("wizard-step-3").click();
  await expect(page.getByTestId("band-apply-opposing-torques-btn")).toBeVisible();
  await page.getByTestId("band-apply-opposing-torques-btn").click();

  await page.getByTestId("wizard-step-2").click();
  await page.getByTestId("band-mode-fixed-btn").click();

  await page.getByTestId("wizard-pick-fixed-btn").click();
  await expect(page.getByTestId("selection-banner")).toBeVisible();

  const canvasBox = await page.locator('[data-testid="r3f-viewport-r3f-main"] canvas').boundingBox();
  if (!canvasBox) throw new Error("R3F canvas bounding box not found");
  await page.mouse.click(
    canvasBox.x + canvasBox.width * 0.55,
    canvasBox.y + canvasBox.height * 0.45,
  );
  await expect(page.getByText(/Cara fija 1/i)).toBeVisible({ timeout: 10_000 });

  // 3. Step 3 — Verify 1-click upper cap load button & CAD load picking, then turn band off before deterministic preset
  await page.getByTestId("wizard-step-3").click();
  await expect(page.getByTestId("band-apply-upper-load-btn")).toBeVisible();
  await page.getByTestId("band-apply-upper-load-btn").click();
  await expect(page.getByTestId("load-kind-torque")).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("flip-load-direction-btn").click();
  await page.getByTestId("load-kind-compression").click();

  await page.getByTestId("wizard-step-2").click();
  await page.getByTestId("band-section-toggle").click();

  // 4. Switch to Advanced Mode -> Load deterministic Cantilever Preset -> Run Static FEM -> Verify VTK.js Results
  await page.getByTestId("ui-mode-advanced-btn").click();
  await page.getByRole("tab", { name: /Cargas|Loads/i }).click();
  await page.getByTestId("cantilever-preset-btn").click();
  await page.getByTestId("run-study-btn").click();
  await expect(page.getByText("COMPLETED").first()).toBeVisible({ timeout: 25_000 });

  // Verify VTK.js Results, tab switching persistence (Results -> Setup -> Results), & Simple Mode Step 4
  await page.getByTestId("ui-mode-simple-btn").click();
  await page.getByTestId("wizard-step-4").click();
  await expect(page.getByTestId("wizard-fem-results-card")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("vtk-viewport-vtk-main")).toBeVisible();

  // Verify wireframe toggle starts OFF cleanly and unified Real (1x) -> Exaggerate slider is visible
  const wireframeSwitch = page.getByTestId("toggle-ghost-wireframe");
  await expect(wireframeSwitch).toBeVisible();
  await expect(wireframeSwitch).toHaveAttribute("aria-checked", "false");
  await wireframeSwitch.click();
  await expect(wireframeSwitch).toHaveAttribute("aria-checked", "true");
  await wireframeSwitch.click();
  await expect(wireframeSwitch).toHaveAttribute("aria-checked", "false");

  await expect(page.getByTestId("deform-real-btn")).toBeVisible();
  await expect(page.getByTestId("deform-exaggeration-slider")).toBeVisible();
  await expect(page.getByTestId("vtk-scale-bar")).toBeVisible();

  await page.getByTestId("viewport-mode-setup").click();
  await expect(page.getByTestId("r3f-viewport-r3f-main")).toBeVisible();
  await page.getByTestId("viewport-mode-results").click();
  await expect(page.getByTestId("vtk-viewport-vtk-main")).toBeVisible();
  const vtkCanvasBox = await page
    .locator('[data-testid="vtk-viewport-vtk-main"] canvas')
    .boundingBox();
  expect(vtkCanvasBox?.width ?? 0).toBeGreaterThan(100);
  expect(vtkCanvasBox?.height ?? 0).toBeGreaterThan(100);

  // 5. Switch back to Advanced Mode -> generate H8 mesh -> Run TopOpt SIMP & verify Recharts + .vti/.stl + Reset
  await page.getByTestId("ui-mode-advanced-btn").click();
  await page.getByRole("tab", { name: /Modelo|Model/i }).click();
  await page.getByTestId("generate-mesh-btn").click();
  await expect(page.getByText(/J_min: 1\.000/).first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole("tab", { name: /Cargas|Loads/i }).click();
  const modeSelect = page.locator("select").filter({ hasText: /SIMP/i }).first();
  await modeSelect.selectOption("topology_optimization");
  await page.fill("#max-iters", "8");
  await page.getByTestId("run-study-btn").click();

  await expect(page.getByRole("button", { name: /\.vti/i })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("button", { name: /\.stl/i }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/iters\)/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("r3f-viewport-r3f-reconstructed")).toBeVisible({ timeout: 15_000 });

  // Switch back to VTK .vti view and test Results -> Setup -> Results remount
  await page.selectOption("#topopt-vmode", "vti_isosurface");
  await expect(page.getByTestId("vtk-viewport-vtk-main")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("viewport-mode-setup").click();
  await expect(page.getByTestId("r3f-viewport-r3f-main")).toBeVisible();
  await page.getByTestId("viewport-mode-results").click();
  await expect(page.getByTestId("vtk-viewport-vtk-main")).toBeVisible();

  // Switch to Simple Mode -> Validate optimized part with FEM -> Reset to original part
  await page.getByTestId("ui-mode-simple-btn").click();
  await page.getByTestId("validate-optimized-fem-btn").click();
  await expect(page.getByTestId("wizard-fem-results-card")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("vtk-viewport-vtk-main")).toBeVisible();

  await page.getByTestId("reset-fem-results-btn").click();
  await expect(page.getByTestId("r3f-viewport-r3f-main")).toBeVisible();

  // Verify reload starts completely clean without preloaded parts or saved results
  await page.reload();
  await expect(page.getByText(/v0\.6\./)).toBeVisible();
  await expect(page.getByTestId("empty-viewport-hint")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("wizard-fem-results-card")).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
