import "@kitware/vtk.js/Rendering/Profiles/Geometry";
import vtkDataArray from "@kitware/vtk.js/Common/Core/DataArray";
import vtkPoints from "@kitware/vtk.js/Common/Core/Points";
import vtkPlane from "@kitware/vtk.js/Common/DataModel/Plane";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkImageMarchingCubes from "@kitware/vtk.js/Filters/General/ImageMarchingCubes";
import vtkActor from "@kitware/vtk.js/Rendering/Core/Actor";
import vtkColorTransferFunction from "@kitware/vtk.js/Rendering/Core/ColorTransferFunction";
import vtkMapper from "@kitware/vtk.js/Rendering/Core/Mapper";
import vtkPointPicker from "@kitware/vtk.js/Rendering/Core/PointPicker";
import vtkGenericRenderWindow from "@kitware/vtk.js/Rendering/Misc/GenericRenderWindow";
import { useEffect, useRef, useState } from "react";

import { apiClient } from "@/api/apiClient";
import { useSceneResourceRevision } from "@/api/queries";
import type { AxisConvention } from "@/api/types";
import {
  publishCameraPose,
  subscribeCameraPose,
  type CameraPose,
} from "@/engine/cameraBridge";
import { applyColormapToTransferFunction } from "@/engine/colormaps";
import { computeScaleBarSpec, type ScaleBarSpec } from "@/engine/infillModel";
import { applyDisplacementWarp } from "@/engine/rotationalWarp";
import { sceneRegistry } from "@/engine/sceneRegistry";
import { ScaleBarOverlay } from "@/features/viewport/ScaleBarOverlay";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface VtkResultsViewportProps {
  viewerId?: string;
  resourceKey: string | null;
  axisConvention?: AxisConvention;
  unitLabel: string;
  statusLabel?: string | null;
  overrideScalarField?: string | null;
}

interface VtkRuntime {
  grw: ReturnType<typeof vtkGenericRenderWindow.newInstance>;
  actor: ReturnType<typeof vtkActor.newInstance>;
  mapper: ReturnType<typeof vtkMapper.newInstance>;
  ctf: ReturnType<typeof vtkColorTransferFunction.newInstance>;
  ghostActor: ReturnType<typeof vtkActor.newInstance>;
  ghostMapper: ReturnType<typeof vtkMapper.newInstance>;
  measureActor: ReturnType<typeof vtkActor.newInstance>;
  measureMapper: ReturnType<typeof vtkMapper.newInstance>;
  measurePoly: ReturnType<typeof vtkPolyData.newInstance>;
  measurePoints: ReturnType<typeof vtkPoints.newInstance>;
  marchingCubes: ReturnType<typeof vtkImageMarchingCubes.newInstance>;
  picker: ReturnType<typeof vtkPointPicker.newInstance>;
  warpedPoly: ReturnType<typeof vtkPolyData.newInstance>;
  warpedPoints: ReturnType<typeof vtkPoints.newInstance>;
  planeX: ReturnType<typeof vtkPlane.newInstance>;
  planeY: ReturnType<typeof vtkPlane.newInstance>;
  planeZ: ReturnType<typeof vtkPlane.newInstance>;
  warpedPointsBuf: Float32Array | null;
  bounds: [number, number, number, number, number, number];
}

function computeVtkScaleBar(
  renderer: ReturnType<ReturnType<typeof vtkGenericRenderWindow.newInstance>["getRenderer"]>,
  container: HTMLDivElement | null,
): ScaleBarSpec | null {
  if (!container || container.clientHeight <= 0) return null;
  const cam = renderer.getActiveCamera();
  const viewH = cam.getParallelProjection()
    ? 2 * cam.getParallelScale()
    : 2 *
      Math.max(cam.getDistance(), 1e-6) *
      Math.tan((cam.getViewAngle() * Math.PI) / 360);
  if (!Number.isFinite(viewH) || viewH <= 0) return null;
  return computeScaleBarSpec(container.clientHeight / viewH);
}

export function computeAutoDeformFactor(
  bounds: readonly [number, number, number, number, number, number],
  maxDisplacement: number,
  amplitudePct: number,
): number {
  const diag = Math.hypot(
    bounds[1] - bounds[0],
    bounds[3] - bounds[2],
    bounds[5] - bounds[4],
  );
  if (!Number.isFinite(diag) || diag <= 0) return 0;
  if (!Number.isFinite(maxDisplacement) || maxDisplacement <= 1e-12) return 0;
  const targetDisp = (Math.max(0, amplitudePct) / 100) * diag;
  const factor = targetDisp / maxDisplacement;
  return Number.isFinite(factor) ? factor : 0;
}

export function VtkResultsViewport({
  viewerId = "vtk-main",
  resourceKey,
  axisConvention = "Z_up",
  unitLabel,
  statusLabel,
  overrideScalarField = null,
}: VtkResultsViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<VtkRuntime | null>(null);
  const framedKeyRef = useRef<string | null>(null);

  const revision = useSceneResourceRevision(resourceKey);
  const resource = sceneRegistry.get(resourceKey);
  const [scaleBar, setScaleBar] = useState<ScaleBarSpec | null>(null);
  const lengthUnit = useStudyBuilderStore((s) =>
    s.unitSystem === "m_N_Pa" ? "m" : "mm",
  );

  const cameraSyncEnabled = useWorkspaceStore((s) => s.cameraSyncEnabled);
  const {
    activeModeOverlay,
    activeFatigueOverlay,
    scalarField,
    colormap,
    autoRange,
    manualMin,
    manualMax,
    deformEnabled,
    deformMode,
    visualAmplitudePct,
    deformScale,
    animateDeform,
    rotationalWarpEnabled,
    activeTorsionAxis,
    showGhostWireframe,
    clipX,
    clipY,
    clipZ,
    densityThreshold,
    measureMode,
    measurePoints,
    deformedExtentSummary,
    setLastAppliedScaleFactor,
    setProbeReading,
    addMeasurePoint,
    setDeformedExtentSummary,
  } = usePostProcessStore();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const grw = vtkGenericRenderWindow.newInstance({
      background: [0.04, 0.06, 0.09],
      listenWindowResize: false,
    });
    grw.setContainer(el);
    grw.resize();

    const ctf = vtkColorTransferFunction.newInstance();
    const mapper = vtkMapper.newInstance();
    mapper.setLookupTable(ctf);
    mapper.setColorModeToMapScalars();
    mapper.setScalarModeToUsePointData();

    const actor = vtkActor.newInstance();
    actor.setMapper(mapper);

    const ghostMapper = vtkMapper.newInstance();
    ghostMapper.setScalarVisibility(false);
    const ghostActor = vtkActor.newInstance();
    ghostActor.setMapper(ghostMapper);
    ghostActor.getProperty().setRepresentationToWireframe();
    ghostActor.getProperty().setOpacity(0.2);
    ghostActor.getProperty().setColor(0.55, 0.65, 0.78);
    ghostActor.setVisibility(false);

    const marchingCubes = vtkImageMarchingCubes.newInstance({
      contourValue: 0.5,
      computeNormals: true,
      mergePoints: true,
    });

    const picker = vtkPointPicker.newInstance();
    picker.setPickFromList(true);
    picker.addPickList(actor);

    const warpedPoly = vtkPolyData.newInstance();
    const warpedPoints = vtkPoints.newInstance();
    warpedPoly.setPoints(warpedPoints);

    const measurePoly = vtkPolyData.newInstance();
    const measurePointsVtk = vtkPoints.newInstance();
    measurePointsVtk.setData(new Float32Array(6), 3);
    measurePoly.setPoints(measurePointsVtk);
    measurePoly.getLines().setData(new Uint32Array([2, 0, 1]));
    const measureMapper = vtkMapper.newInstance();
    measureMapper.setScalarVisibility(false);
    measureMapper.setInputData(measurePoly);
    const measureActor = vtkActor.newInstance();
    measureActor.setMapper(measureMapper);
    measureActor.getProperty().setColor(0.22, 0.74, 0.97);
    measureActor.getProperty().setLineWidth(3);
    measureActor.setVisibility(false);

    const planeX = vtkPlane.newInstance({ normal: [-1, 0, 0], origin: [0, 0, 0] });
    const planeY = vtkPlane.newInstance({ normal: [0, -1, 0], origin: [0, 0, 0] });
    const planeZ = vtkPlane.newInstance({ normal: [0, 0, -1], origin: [0, 0, 0] });

    const renderer = grw.getRenderer();
    renderer.addActor(actor);
    renderer.addActor(ghostActor);
    renderer.addActor(measureActor);

    const rt: VtkRuntime = {
      grw,
      actor,
      mapper,
      ctf,
      ghostActor,
      ghostMapper,
      measureActor,
      measureMapper,
      measurePoly,
      measurePoints: measurePointsVtk,
      marchingCubes,
      picker,
      warpedPoly,
      warpedPoints,
      planeX,
      planeY,
      planeZ,
      warpedPointsBuf: null,
      bounds: [0, 1, 0, 1, 0, 1],
    };
    runtimeRef.current = rt;

    const ro = new ResizeObserver(() => {
      grw.resize();
      grw.getRenderer().resetCameraClippingRange();
      setScaleBar(computeVtkScaleBar(renderer, el));
      grw.getRenderWindow().render();
    });
    ro.observe(el);

    const interactor = grw.getInteractor();
    const emitCamera = () => {
      setScaleBar(computeVtkScaleBar(renderer, el));
      if (!useWorkspaceStore.getState().cameraSyncEnabled) return;
      const cam = renderer.getActiveCamera();
      const pos = cam.getPosition();
      const fp = cam.getFocalPoint();
      const up = cam.getViewUp();
      publishCameraPose(viewerId, {
        position: [pos[0], pos[1], pos[2]],
        focalPoint: [fp[0], fp[1], fp[2]],
        viewUp: [up[0], up[1], up[2]],
        fovDeg: cam.getViewAngle(),
      });
    };
    const subAnim = interactor.onAnimation(emitCamera);
    const subEnd = interactor.onEndAnimation(emitCamera);

    return () => {
      subAnim.unsubscribe();
      subEnd.unsubscribe();
      ro.disconnect();
      marchingCubes.setInputData(null as unknown as never);
      measureMapper.setInputData(null as unknown as never);
      ghostMapper.setInputData(null as unknown as never);
      mapper.setInputData(null as unknown as never);
      framedKeyRef.current = null;
      grw.setContainer(null as unknown as HTMLElement);
      planeX.delete();
      planeY.delete();
      planeZ.delete();
      measurePointsVtk.delete();
      measurePoly.delete();
      measureActor.delete();
      measureMapper.delete();
      warpedPoints.delete();
      warpedPoly.delete();
      picker.delete();
      marchingCubes.delete();
      ghostActor.delete();
      ghostMapper.delete();
      actor.delete();
      mapper.delete();
      ctf.delete();
      grw.delete();
      runtimeRef.current = null;
    };
  }, [viewerId]);

  useEffect(() => {
    if (!cameraSyncEnabled) return;
    return subscribeCameraPose(viewerId, (pose: CameraPose) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const renderer = rt.grw.getRenderer();
      const cam = renderer.getActiveCamera();
      cam.setPosition(...pose.position);
      cam.setFocalPoint(...pose.focalPoint);
      cam.setViewUp(...pose.viewUp);
      renderer.resetCameraClippingRange();
      rt.grw.getRenderWindow().render();
    });
  }, [viewerId, cameraSyncEnabled]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const renderer = rt.grw.getRenderer();
    const rw = rt.grw.getRenderWindow();

    if (!resource) {
      rt.actor.setVisibility(false);
      rt.ghostActor.setVisibility(false);
      rw.render();
      return;
    }

    rt.actor.setVisibility(true);

    if (resource.kind === "vtk-fem") {
      // Detach warpedPoly from resource.polyData points so ghost wireframe stays immutable
      rt.warpedPoly.shallowCopy(resource.polyData);
      rt.warpedPoly.setPoints(rt.warpedPoints);
      if (
        !rt.warpedPointsBuf ||
        rt.warpedPointsBuf.length !== resource.basePoints.length
      ) {
        rt.warpedPointsBuf = new Float32Array(resource.basePoints.length);
      }
      rt.warpedPointsBuf.set(resource.basePoints);
      rt.warpedPoints.setData(rt.warpedPointsBuf, 3);
      rt.warpedPoints.modified();

      const pd = rt.warpedPoly.getPointData();
      const requestedField = overrideScalarField ?? scalarField;
      const chosen =
        resource.fieldNames.includes(requestedField)
          ? requestedField
          : resource.fieldNames[0] ?? "von_mises";
      pd.setActiveScalars(chosen);

      const range = resource.fieldRanges[chosen] ?? [0, 1];
      const minVal = autoRange ? range[0] : manualMin;
      const maxVal = autoRange ? range[1] : manualMax;
      applyColormapToTransferFunction(rt.ctf, minVal, maxVal, colormap);

      rt.mapper.setScalarVisibility(true);
      rt.mapper.setScalarModeToUsePointData();
      rt.mapper.setScalarRange(minVal, Math.max(maxVal, minVal + 1e-6));
      rt.warpedPoly.modified();
      rt.mapper.setInputData(rt.warpedPoly);
      rt.mapper.modified();

      rt.ghostMapper.setInputData(resource.polyData);
      rt.ghostActor.setVisibility(showGhostWireframe);

      const b = resource.polyData.getBounds();
      rt.bounds = [b[0], b[1], b[2], b[3], b[4], b[5]];

      if (resource.displacement && resource.basePoints.length >= 3) {
        let minDx = Infinity;
        let maxDx = -Infinity;
        let minDy = Infinity;
        let maxDy = -Infinity;
        let minDz = Infinity;
        let maxDz = -Infinity;
        for (let i = 0; i < resource.basePoints.length; i += 3) {
          const px = resource.basePoints[i] + resource.displacement[i];
          const py = resource.basePoints[i + 1] + resource.displacement[i + 1];
          const pz = resource.basePoints[i + 2] + resource.displacement[i + 2];
          if (px < minDx) minDx = px;
          if (px > maxDx) maxDx = px;
          if (py < minDy) minDy = py;
          if (py > maxDy) maxDy = py;
          if (pz < minDz) minDz = pz;
          if (pz > maxDz) maxDz = pz;
        }
        setDeformedExtentSummary({
          origSize: [b[1] - b[0], b[3] - b[2], b[5] - b[4]],
          defSize: [maxDx - minDx, maxDy - minDy, maxDz - minDz],
          unit: lengthUnit,
        });
      }
    } else if (resource.kind === "vtk-vti") {
      rt.ghostActor.setVisibility(false);
      rt.marchingCubes.setInputData(resource.imageData);
      rt.marchingCubes.setContourValue(densityThreshold);
      rt.marchingCubes.modified();
      rt.marchingCubes.update();
      const isoPoly = rt.marchingCubes.getOutputData();
      rt.mapper.setScalarVisibility(false);
      rt.actor.getProperty().setColor(0.22, 0.74, 0.97);
      rt.mapper.setInputData(isoPoly);
      rt.mapper.modified();
      rt.bounds = resource.bounds;
    }

    rt.mapper.removeAllClippingPlanes();
    const [xmin, xmax, ymin, ymax, zmin, zmax] = rt.bounds;
    if (clipX.enabled) {
      rt.planeX.setOrigin(xmin + clipX.ratio * (xmax - xmin), ymin, zmin);
      rt.mapper.addClippingPlane(rt.planeX);
    }
    if (clipY.enabled) {
      rt.planeY.setOrigin(xmin, ymin + clipY.ratio * (ymax - ymin), zmin);
      rt.mapper.addClippingPlane(rt.planeY);
    }
    if (clipZ.enabled) {
      rt.planeZ.setOrigin(xmin, ymin, zmin + clipZ.ratio * (zmax - zmin));
      rt.mapper.addClippingPlane(rt.planeZ);
    }

    if (framedKeyRef.current !== `${resource.key}:${revision}`) {
      framedKeyRef.current = `${resource.key}:${revision}`;
      const cx = 0.5 * (xmin + xmax);
      const cy = 0.5 * (ymin + ymax);
      const cz = 0.5 * (zmin + zmax);
      const diag = Math.max(Math.hypot(xmax - xmin, ymax - ymin, zmax - zmin), 1e-3);
      const cam = renderer.getActiveCamera();
      cam.setFocalPoint(cx, cy, cz);
      if (axisConvention === "Z_up") {
        cam.setPosition(cx + 1.4 * diag, cy - 1.4 * diag, cz + 0.9 * diag);
        cam.setViewUp(0, 0, 1);
      } else {
        cam.setPosition(cx + 1.4 * diag, cy + 0.9 * diag, cz + 1.4 * diag);
        cam.setViewUp(0, 1, 0);
      }
      renderer.resetCamera();
      renderer.resetCameraClippingRange();
    }
    rw.render();
    setScaleBar(computeVtkScaleBar(renderer, containerRef.current));
    const raf = requestAnimationFrame(() => {
      if (!runtimeRef.current) return;
      rt.grw.resize();
      renderer.resetCameraClippingRange();
      setScaleBar(computeVtkScaleBar(renderer, containerRef.current));
      rw.render();
    });
    return () => cancelAnimationFrame(raf);
  }, [
    resource,
    revision,
    axisConvention,
    lengthUnit,
    scalarField,
    overrideScalarField,
    colormap,
    autoRange,
    manualMin,
    manualMax,
    showGhostWireframe,
    clipX,
    clipY,
    clipZ,
    densityThreshold,
    setDeformedExtentSummary,
  ]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || !resource || resource.kind !== "vtk-fem" || activeModeOverlay) return;
    const { basePoints, displacement, fieldRanges } = resource;
    const buf = rt.warpedPointsBuf;
    if (!buf || !displacement) return;

    const maxDispRange = fieldRanges.displacement_magnitude?.[1] ?? 0;
    let targetFactor = 0;
    if (deformEnabled) {
      if (deformMode === "real") {
        targetFactor = 1;
      } else if (deformMode === "auto") {
        const autoFactor = computeAutoDeformFactor(
          rt.bounds,
          maxDispRange,
          visualAmplitudePct,
        );
        targetFactor = Math.max(1 + visualAmplitudePct * 0.2, autoFactor);
      } else {
        targetFactor = deformScale;
      }
    }
    setLastAppliedScaleFactor(targetFactor);

    const applyScale = (factor: number) => {
      applyDisplacementWarp(
        basePoints,
        displacement,
        buf,
        factor,
        rotationalWarpEnabled ? activeTorsionAxis : null,
      );
      rt.warpedPoints.setData(buf, 3);
      rt.warpedPoints.modified();
      rt.warpedPoly.modified();
      rt.grw.getRenderer().resetCameraClippingRange();
      rt.grw.getRenderWindow().render();
    };

    if (!animateDeform || !deformEnabled || targetFactor === 0) {
      applyScale(targetFactor);
      return;
    }

    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - t0) * 0.004;
      const factor = targetFactor * 0.5 * (1 - Math.cos(elapsed));
      applyScale(factor);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    resource,
    revision,
    activeModeOverlay,
    deformEnabled,
    deformMode,
    visualAmplitudePct,
    deformScale,
    animateDeform,
    rotationalWarpEnabled,
    activeTorsionAxis,
    setLastAppliedScaleFactor,
  ]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || !resource || resource.kind !== "vtk-fem" || !activeModeOverlay) return;
    const buf = rt.warpedPointsBuf;
    if (!buf) return;
    const basePoints = resource.basePoints;
    let cancelled = false;
    let rafId = 0;

    void apiClient
      .fetchModeShapeField(activeModeOverlay.artifactKey, activeModeOverlay.modeIndex)
      .then((ab) => {
        if (cancelled) return;
        const modeVec = new Float32Array(ab);
        if (modeVec.length !== basePoints.length) return;
        const diag = Math.hypot(
          rt.bounds[1] - rt.bounds[0],
          rt.bounds[3] - rt.bounds[2],
          rt.bounds[5] - rt.bounds[4],
        );
        const amp = Math.max(diag * 0.08, 1e-4);
        const t0 = performance.now();
        const animate = (now: number) => {
          if (cancelled || !runtimeRef.current) return;
          const phase = Math.sin((now - t0) * 0.005) * amp;
          for (let i = 0; i < basePoints.length; i += 1) {
            buf[i] = basePoints[i] + phase * modeVec[i];
          }
          rt.warpedPoints.setData(buf, 3);
          rt.warpedPoints.modified();
          rt.warpedPoly.modified();
          rt.grw.getRenderer().resetCameraClippingRange();
          rt.grw.getRenderWindow().render();
          rafId = requestAnimationFrame(animate);
        };
        rafId = requestAnimationFrame(animate);
      })
      .catch(() => {
        /* ignore transient fetch cancellation */
      });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeModeOverlay, resource, revision]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || !resource || resource.kind !== "vtk-fem" || !activeFatigueOverlay) return;
    let cancelled = false;
    void apiClient
      .fetchFatigueField(activeFatigueOverlay.artifactKey, activeFatigueOverlay.field)
      .then((ab) => {
        if (cancelled || !runtimeRef.current) return;
        const arr = new Float32Array(ab);
        const pd = rt.warpedPoly.getPointData();
        if (arr.length !== rt.warpedPoints.getNumberOfPoints()) return;
        const name = activeFatigueOverlay.field;
        let minV = Infinity;
        let maxV = -Infinity;
        for (let i = 0; i < arr.length; i += 1) {
          if (arr[i] < minV) minV = arr[i];
          if (arr[i] > maxV) maxV = arr[i];
        }
        const da = vtkDataArray.newInstance({ name, values: arr, numberOfComponents: 1 });
        pd.addArray(da);
        pd.setActiveScalars(name);
        applyColormapToTransferFunction(rt.ctf, minV, Math.max(maxV, minV + 1e-6), colormap);
        rt.mapper.setScalarRange(minV, Math.max(maxV, minV + 1e-6));
        rt.warpedPoly.modified();
        rt.mapper.modified();
        rt.grw.getRenderWindow().render();
      })
      .catch(() => {
        /* ignore cancelled fatigue fetch */
      });
    return () => {
      cancelled = true;
    };
  }, [activeFatigueOverlay, resource, revision, colormap]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (measurePoints.length < 2) {
      rt.measureActor.setVisibility(false);
      rt.grw.getRenderWindow().render();
      return;
    }
    const [pA, pB] = measurePoints;
    const factor = !deformEnabled
      ? 0
      : deformMode === "real"
        ? 1
        : deformMode === "auto"
          ? Math.max(
              1 + visualAmplitudePct * 0.2,
              computeAutoDeformFactor(
                rt.bounds,
                resource?.kind === "vtk-fem"
                  ? (resource.fieldRanges.displacement_magnitude?.[1] ?? 0)
                  : 0,
                visualAmplitudePct,
              ),
            )
          : deformScale;

    const baseArr = new Float32Array([...pA.basePos, ...pB.basePos]);
    const dispArr = new Float32Array([
      ...(pA.disp ?? [0, 0, 0]),
      ...(pB.disp ?? [0, 0, 0]),
    ]);
    const ptsData = new Float32Array(6);
    applyDisplacementWarp(
      baseArr,
      dispArr,
      ptsData,
      factor,
      rotationalWarpEnabled ? activeTorsionAxis : null,
    );
    rt.measurePoints.setData(ptsData, 3);
    rt.measurePoints.modified();
    rt.measurePoly.modified();
    rt.measureActor.setVisibility(true);
    rt.grw.getRenderWindow().render();
  }, [
    measurePoints,
    resource,
    revision,
    deformEnabled,
    deformMode,
    visualAmplitudePct,
    deformScale,
    rotationalWarpEnabled,
    activeTorsionAxis,
  ]);

  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || !resource || resource.kind !== "vtk-fem") return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;

    const rt = runtimeRef.current;
    const el = containerRef.current;
    if (!rt || !el) return;

    const rect = el.getBoundingClientRect();
    const size = rt.grw.getApiSpecificRenderWindow().getSize();
    const scaleX = rect.width > 0 ? size[0] / rect.width : 1;
    const scaleY = rect.height > 0 ? size[1] / rect.height : 1;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (rect.height - (e.clientY - rect.top)) * scaleY;

    rt.picker.pick([x, y, 0], rt.grw.getRenderer());
    const pointId = rt.picker.getPointId();
    if (pointId < 0) return;

    const basePos: [number, number, number] = [
      resource.basePoints[3 * pointId] ?? 0,
      resource.basePoints[3 * pointId + 1] ?? 0,
      resource.basePoints[3 * pointId + 2] ?? 0,
    ];
    const disp: [number, number, number] | undefined = resource.displacement
      ? [
          resource.displacement[3 * pointId] ?? 0,
          resource.displacement[3 * pointId + 1] ?? 0,
          resource.displacement[3 * pointId + 2] ?? 0,
        ]
      : undefined;

    if (measureMode) {
      addMeasurePoint({ pointId, basePos, disp });
      return;
    }

    const pd = rt.warpedPoly.getPointData();
    const scalars = pd.getArrayByName(scalarField);
    const val = scalars ? scalars.getTuple(pointId)[0] : 0;
    const vmArr = pd.getArrayByName("von_mises");
    const dmArr = pd.getArrayByName("displacement_magnitude");
    const sfArr = pd.getArrayByName("safety_factor");
    const pts = rt.warpedPoly.getPoints();
    const pt = pts.getTuple(pointId);
    setProbeReading({
      pointId,
      position: [pt[0], pt[1], pt[2]],
      value: val,
      field: scalarField,
      unit: unitLabel,
      basePosition: basePos,
      displacement: disp,
      displacementMag: dmArr ? dmArr.getTuple(pointId)[0] : undefined,
      vonMises: vmArr ? vmArr.getTuple(pointId)[0] : undefined,
      safetyFactor: sfArr ? sfArr.getTuple(pointId)[0] : undefined,
      lengthUnit,
      stressUnit: lengthUnit === "m" ? "Pa" : "MPa",
    });
  };

  const dimsText = deformedExtentSummary
    ? `${deformedExtentSummary.defSize[0].toFixed(2)} × ${deformedExtentSummary.defSize[1].toFixed(2)} × ${deformedExtentSummary.defSize[2].toFixed(2)} ${deformedExtentSummary.unit}`
    : null;

  return (
    <div
      className={`relative h-full w-full bg-[#090d13] ${
        measureMode ? "cursor-crosshair" : "cursor-grab"
      }`}
      data-testid={`vtk-viewport-${viewerId}`}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div ref={containerRef} className="h-full w-full" />
      {statusLabel && (
        <div className="pointer-events-none absolute top-3 left-3 rounded bg-slate-950/75 px-2 py-1 text-[11px] font-mono-tech text-slate-300 border border-slate-800">
          {statusLabel}
        </div>
      )}
      {resource && (
        <ScaleBarOverlay
          testId="vtk-scale-bar"
          scaleBar={scaleBar}
          unitLabel={lengthUnit}
          dimensionsText={dimsText}
        />
      )}
    </div>
  );
}
