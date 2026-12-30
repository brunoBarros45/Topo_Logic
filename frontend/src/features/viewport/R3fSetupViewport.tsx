import { Edges, GizmoHelper, GizmoViewport, OrbitControls } from "@react-three/drei";
import { Canvas, type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import * as THREE from "three";
import { acceleratedRaycast } from "three-mesh-bvh";

import { useFemSummaryQuery, useJobsQuery, useSceneResourceRevision } from "@/api/queries";
import type { AxisConvention } from "@/api/types";
import {
  publishCameraPose,
  subscribeCameraPose,
  type CameraPose,
} from "@/engine/cameraBridge";
import {
  computePatchSummary,
  extractPatchPositions,
  floodFillTriangles,
} from "@/engine/floodFillPicker";
import { computeScaleBarSpec, type ScaleBarSpec } from "@/engine/infillModel";
import { sceneRegistry, type R3fMeshResource } from "@/engine/sceneRegistry";
import { LoadGlyphs3D } from "@/features/viewport/LoadGlyphs3D";
import { ScaleBarOverlay } from "@/features/viewport/ScaleBarOverlay";
import { useT } from "@/i18n/useT";
import { usePostProcessStore, type MeasurePoint } from "@/stores/postProcessStore";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

// Enable BVH raycast acceleration globally once
THREE.Mesh.prototype.raycast = acceleratedRaycast;

function cadToScene(v: readonly [number, number, number], isZUp: boolean): [number, number, number] {
  return isZUp ? [v[0], v[2], -v[1]] : [v[0], v[1], v[2]];
}

function sceneToCad(v: THREE.Vector3, isZUp: boolean): [number, number, number] {
  return isZUp ? [v.x, -v.z, v.y] : [v.x, v.y, v.z];
}

function cadVecToScene(v: THREE.Vector3, isZUp: boolean): THREE.Vector3 {
  return isZUp ? new THREE.Vector3(v.x, v.z, -v.y) : v.clone();
}

function PatchOverlayMesh({
  geometry,
  triangleIndices,
  color,
  opacity = 0.65,
}: {
  geometry: THREE.BufferGeometry;
  triangleIndices: readonly number[];
  color: string;
  opacity?: number;
}) {
  const overlayGeo = useMemo(() => {
    const positions = extractPatchPositions(geometry, triangleIndices);
    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }, [geometry, triangleIndices]);

  useEffect(() => {
    return () => {
      overlayGeo?.dispose();
    };
  }, [overlayGeo]);

  if (!overlayGeo) return null;

  return (
    <mesh geometry={overlayGeo}>
      <meshBasicMaterial
        color={color}
        transparent
        opacity={opacity}
        polygonOffset
        polygonOffsetFactor={-2}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function SceneCameraBridge({
  viewerId,
  resource,
  isZUp,
  syncEnabled,
}: {
  viewerId: string;
  resource: R3fMeshResource | null;
  isZUp: boolean;
  syncEnabled: boolean;
}) {
  const { camera, invalidate } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const lastFramedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!resource || lastFramedKeyRef.current === resource.key) return;
    lastFramedKeyRef.current = resource.key;

    const [cx, cy, cz] = cadToScene(resource.center, isZUp);
    const dist = Math.max(resource.radius * 2.6, 2);
    camera.position.set(cx + dist * 0.7, cy + dist * 0.55, cz + dist * 0.7);
    camera.lookAt(cx, cy, cz);
    if (controlsRef.current) {
      controlsRef.current.target.set(cx, cy, cz);
      controlsRef.current.update();
    }
    invalidate();
  }, [resource, isZUp, camera, invalidate]);

  useEffect(() => {
    if (!syncEnabled) return;
    return subscribeCameraPose(viewerId, (pose: CameraPose) => {
      const [px, py, pz] = cadToScene(pose.position, isZUp);
      const [fx, fy, fz] = cadToScene(pose.focalPoint, isZUp);
      const [ux, uy, uz] = cadToScene(pose.viewUp, isZUp);
      camera.position.set(px, py, pz);
      camera.up.set(ux, uy, uz);
      if (controlsRef.current) {
        controlsRef.current.target.set(fx, fy, fz);
        controlsRef.current.update();
      } else {
        camera.lookAt(fx, fy, fz);
      }
      invalidate();
    });
  }, [viewerId, isZUp, syncEnabled, camera, invalidate]);

  const handleOrbitChange = () => {
    if (!syncEnabled || !controlsRef.current) return;
    const persp = camera as THREE.PerspectiveCamera;
    publishCameraPose(viewerId, {
      position: sceneToCad(camera.position, isZUp),
      focalPoint: sceneToCad(controlsRef.current.target, isZUp),
      viewUp: sceneToCad(cadVecToScene(camera.up, false), isZUp),
      fovDeg: persp.fov ?? 45,
    });
  };

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={false}
      onChange={handleOrbitChange}
    />
  );
}

function ScaleTracker({
  targetCenter,
  onScaleChange,
}: {
  targetCenter: readonly [number, number, number];
  onScaleChange: (spec: ScaleBarSpec | null) => void;
}) {
  const { camera, size } = useThree();
  const lastPxRef = useRef<number>(0);

  useFrame(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || size.height <= 0) return;
    const dist = Math.max(
      camera.position.distanceTo(
        new THREE.Vector3(targetCenter[0], targetCenter[1], targetCenter[2]),
      ),
      1e-5,
    );
    const viewHeight = 2 * dist * Math.tan((camera.fov * Math.PI) / 360);
    const pxPerUnit = viewHeight > 0 ? size.height / viewHeight : 0;
    if (
      lastPxRef.current === 0 ||
      Math.abs(pxPerUnit - lastPxRef.current) / Math.max(lastPxRef.current, 1e-6) > 0.025
    ) {
      lastPxRef.current = pxPerUnit;
      onScaleChange(computeScaleBarSpec(pxPerUnit));
    }
  });

  return null;
}

function MeasureOverlay3D({
  points,
  modelRadius,
}: {
  points: readonly MeasurePoint[];
  modelRadius: number;
}) {
  if (points.length === 0) return null;
  const ptRadius = Math.max(modelRadius * 0.032, 0.25);
  const p0 = points[0];
  const p1 = points[1];

  let lineMid: [number, number, number] | null = null;
  let lineLen = 0;
  let lineQuat: THREE.Quaternion | null = null;
  if (p0 && p1) {
    const v0 = new THREE.Vector3(...p0.basePos);
    const v1 = new THREE.Vector3(...p1.basePos);
    const delta = v1.clone().sub(v0);
    lineLen = delta.length();
    if (lineLen > 1e-6) {
      lineMid = [
        0.5 * (v0.x + v1.x),
        0.5 * (v0.y + v1.y),
        0.5 * (v0.z + v1.z),
      ];
      lineQuat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        delta.normalize(),
      );
    }
  }

  return (
    <group>
      {points.map((pt, idx) => (
        <mesh key={pt.id} position={pt.basePos} raycast={() => null}>
          <sphereGeometry args={[ptRadius, 16, 16]} />
          <meshStandardMaterial
            color={idx === 0 ? "#38bdf8" : "#22c55e"}
            emissive={idx === 0 ? "#0284c7" : "#16a34a"}
            emissiveIntensity={0.6}
          />
        </mesh>
      ))}
      {lineMid && lineQuat && (
        <mesh position={lineMid} quaternion={lineQuat} raycast={() => null}>
          <cylinderGeometry args={[ptRadius * 0.35, ptRadius * 0.35, lineLen, 10]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={0.5} />
        </mesh>
      )}
    </group>
  );
}

function EngineeringScene({
  viewerId,
  resourceKey,
  meshOverlayKey,
  axisConvention,
  readOnly = false,
  onScaleChange,
}: {
  viewerId: string;
  resourceKey: string | null;
  meshOverlayKey?: string | null;
  axisConvention: AxisConvention;
  readOnly?: boolean;
  onScaleChange?: (spec: ScaleBarSpec | null) => void;
}) {
  const revision = useSceneResourceRevision(resourceKey);
  const meshOverlayRev = useSceneResourceRevision(meshOverlayKey ?? null);
  const rawResource = sceneRegistry.get(resourceKey);
  const resource = rawResource?.kind === "r3f-mesh" ? rawResource : null;
  const rawMeshOverlay = meshOverlayKey ? sceneRegistry.get(meshOverlayKey) : undefined;
  const meshOverlay =
    rawMeshOverlay?.kind === "r3f-mesh" ? rawMeshOverlay : null;

  const isZUp = axisConvention === "Z_up";

  const {
    regions,
    supports,
    loadCases,
    designZones,
    patchMetadata,
    simpleLoads,
    pickIntent,
    pickMode,
    pickingActive,
    pickingRegionName,
    creaseAngleDeg,
    highlightedRegionId,
    addFloodFillRegion,
    addPointRegion,
    addSimpleFixedFace,
    addSimpleLoadFace,
    setPickIntent,
  } = useStudyBuilderStore();
  const {
    activeProjectId,
    activeJobId,
    cameraSyncEnabled,
    showMeshOverlay,
    announce,
  } = useWorkspaceStore();
  const {
    measureMode,
    measurePoints,
    activeLoadCaseId,
    showReactions,
    reactionScale,
    addMeasurePoint,
    setMeasureMode,
    clearMeasurePoints,
  } = usePostProcessStore();

  const jobsQuery = useJobsQuery(activeProjectId);
  const activeJob = (jobsQuery.data ?? []).find((j) => j.id === activeJobId) ?? null;
  const femSummaryQuery = useFemSummaryQuery(
    activeJobId,
    Boolean(activeJob?.status === "completed" && activeJob?.study_type === "static_fem"),
  );
  const activeReactions =
    femSummaryQuery.data?.load_case_results.find(
      (lc) => lc.load_case_id === (activeLoadCaseId ?? femSummaryQuery.data?.load_case_results[0]?.load_case_id),
    )?.reactions ?? null;

  const [hoverTris, setHoverTris] = useState<number[] | null>(null);
  const lastHoveredSeedRef = useRef<number | null>(null);
  const pointerDownClientRef = useRef<{ x: number; y: number } | null>(null);

  const isPicking = !readOnly && (pickingActive || pickIntent !== null);

  useEffect(() => {
    if (!isPicking && !measureMode) {
      setHoverTris(null);
      lastHoveredSeedRef.current = null;
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setPickIntent(null);
        if (measureMode) {
          setMeasureMode(false);
          clearMeasurePoints();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPicking, measureMode, setPickIntent, setMeasureMode, clearMeasurePoints]);

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!isPicking || !resource || e.faceIndex === undefined || e.faceIndex === null) {
      if (hoverTris !== null) {
        setHoverTris(null);
        lastHoveredSeedRef.current = null;
      }
      return;
    }
    e.stopPropagation();
    if (lastHoveredSeedRef.current === e.faceIndex) return;
    lastHoveredSeedRef.current = e.faceIndex;
    const tris = floodFillTriangles(
      resource.adjacency,
      e.faceIndex,
      creaseAngleDeg,
    );
    setHoverTris(tris);
  };

  const handlePointerOut = () => {
    setHoverTris(null);
    lastHoveredSeedRef.current = null;
  };

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    pointerDownClientRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleMeshClick = (e: ThreeEvent<MouseEvent>) => {
    const start = pointerDownClientRef.current;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
      return;
    }
    if (!readOnly && measureMode && resource) {
      e.stopPropagation();
      const basePos = sceneToCad(e.point, isZUp);
      addMeasurePoint({ basePos });
      return;
    }
    if (
      !isPicking ||
      !resource ||
      e.faceIndex === undefined ||
      e.faceIndex === null
    ) {
      return;
    }
    e.stopPropagation();
    if (pickMode === "vertex") {
      const pt = sceneToCad(e.point, isZUp);
      const radius = Math.max(resource.radius * 0.06, 1e-4);
      addPointRegion(
        `Vertex (${pt.map((v) => v.toFixed(1)).join(",")})`,
        pt,
        radius,
        pickIntent === "fixed" ? "pinned" : undefined,
      );
      announce("Vertex/point selected");
      setHoverTris(null);
      return;
    }
    const picked = floodFillTriangles(
      resource.adjacency,
      e.faceIndex,
      creaseAngleDeg,
    );
    const patch = computePatchSummary(resource.geometry, picked);

    if (pickIntent === "fixed") {
      addSimpleFixedFace("", picked, patch);
      announce(`Fixed face selected (${picked.length} triangles)`);
    } else if (pickIntent === "load") {
      addSimpleLoadFace("", picked, patch);
      announce(`Load face selected (${picked.length} triangles)`);
    } else {
      addFloodFillRegion(pickingRegionName, picked, patch);
      announce(`Flood-fill: ${picked.length} triangles`);
    }
    setHoverTris(null);
    lastHoveredSeedRef.current = null;
  };

  const scaleRef = resource ? Math.max(resource.radius * 0.14, 0.4) : 2;
  const hoverColor = pickIntent === "fixed" ? "#22c55e" : "#f59e0b";

  void revision;
  void meshOverlayRev;

  return (
    <>
      <hemisphereLight args={["#e2e8f0", "#1e293b", 0.85]} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[12, 18, 14]} intensity={0.95} />
      <directionalLight position={[-12, 6, -10]} intensity={0.45} />
      <directionalLight position={[0, -10, -12]} intensity={0.25} />

      <SceneCameraBridge
        viewerId={viewerId}
        resource={resource}
        isZUp={isZUp}
        syncEnabled={cameraSyncEnabled}
      />

      {resource && onScaleChange && (
        <ScaleTracker
          targetCenter={cadToScene(resource.center, isZUp)}
          onScaleChange={onScaleChange}
        />
      )}

      <group rotation={isZUp ? [-Math.PI / 2, 0, 0] : [0, 0, 0]}>
        {resource && (
          <MeasureOverlay3D points={measurePoints} modelRadius={resource.radius} />
        )}
        {resource && (
          <mesh
            geometry={resource.geometry}
            onPointerDown={readOnly ? undefined : handlePointerDown}
            onPointerMove={readOnly ? undefined : handlePointerMove}
            onPointerOut={readOnly ? undefined : handlePointerOut}
            onClick={readOnly ? undefined : handleMeshClick}
          >
            <meshStandardMaterial
              color={readOnly ? "#38bdf8" : "#b8c4d4"}
              metalness={0.08}
              roughness={0.62}
              side={THREE.DoubleSide}
            />
            <Edges
              threshold={32}
              color={readOnly ? "#0c4a6e" : "#1e293b"}
              raycast={() => null}
            />
          </mesh>
        )}

        {/* Optional FEM Volumetric Mesh Wireframe Overlay */}
        {!readOnly && showMeshOverlay && meshOverlay && (
          <mesh geometry={meshOverlay.geometry}>
            <meshBasicMaterial
              color="#38bdf8"
              wireframe
              transparent
              opacity={0.32}
              polygonOffset
              polygonOffsetFactor={-1}
            />
          </mesh>
        )}

        {/* Live hover preview patch */}
        {!readOnly && resource && isPicking && hoverTris && hoverTris.length > 0 && (
          <PatchOverlayMesh
            geometry={resource.geometry}
            triangleIndices={hoverTris}
            color={hoverColor}
            opacity={0.45}
          />
        )}

        {/* Persistent face highlights for fixed/load/region patches */}
        {!readOnly &&
          resource &&
          regions.map((reg) => {
            const meta = patchMetadata[reg.id];
            const tris =
              meta?.triangleIndices ??
              (reg.selector.kind === "triangle_set"
                ? reg.selector.triangle_indices
                : null);
            if (!tris || tris.length === 0) return null;
            const isHighlighted = reg.id === highlightedRegionId;
            return (
              <PatchOverlayMesh
                key={`patch-hl-${reg.id}`}
                geometry={resource.geometry}
                triangleIndices={tris}
                color={reg.color}
                opacity={isHighlighted ? 0.8 : 0.58}
              />
            );
          })}

        {/* 3D Anchor, Force Arrow & Torque Ring Glyphs */}
        {!readOnly && resource && (
          <LoadGlyphs3D
            regions={regions}
            supports={supports}
            loadCases={loadCases}
            patchMetadata={patchMetadata}
            simpleLoads={simpleLoads}
            modelRadius={resource.radius}
            reactions={activeReactions}
            showReactions={showReactions}
            reactionScale={reactionScale}
          />
        )}

        {/* Box & Plane glyphs for advanced selectors without patch metadata */}
        {!readOnly &&
          resource &&
          regions.map((reg) => {
            if (reg.selector.kind === "bounding_box") {
              const [x0, y0, z0] = reg.selector.min_corner;
              const [x1, y1, z1] = reg.selector.max_corner;
              const size: [number, number, number] = [
                Math.max(x1 - x0, scaleRef * 0.15),
                Math.max(y1 - y0, scaleRef * 0.15),
                Math.max(z1 - z0, scaleRef * 0.15),
              ];
              const isZone = designZones.find((d) => d.region_id === reg.id);
              const boxColor =
                isZone?.zone_type === "passive_solid"
                  ? "#22c55e"
                  : isZone?.zone_type === "passive_void"
                    ? "#ef4444"
                    : reg.color;
              return (
                <mesh
                  key={reg.id}
                  position={[0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.5 * (z0 + z1)]}
                >
                  <boxGeometry args={size} />
                  <meshBasicMaterial
                    color={boxColor}
                    wireframe={!isZone}
                    transparent
                    opacity={isZone ? 0.35 : 0.85}
                  />
                </mesh>
              );
            }
            if (reg.selector.kind === "plane") {
              const hasSup = supports.some((s) => s.region_id === reg.id);
              const hasLoad = loadCases.some((lc) =>
                lc.loads.some((l) => l.kind !== "gravity" && l.region_id === reg.id),
              );
              const glyphColor = hasSup ? "#22c55e" : hasLoad ? "#f59e0b" : reg.color;
              const [px, py, pz] = reg.selector.point;
              return (
                <mesh key={reg.id} position={[px, py, pz]}>
                  <coneGeometry args={[scaleRef * 0.35, scaleRef * 0.8, 12]} />
                  <meshStandardMaterial color={glyphColor} />
                </mesh>
              );
            }
            return null;
          })}
      </group>

      {resource && !readOnly && (
        <group rotation={isZUp ? [-Math.PI / 2, 0, 0] : [0, 0, 0]}>
          <SectionBandPlanes3D resource={resource} />
        </group>
      )}

      {resource && (
        <gridHelper
          args={[Math.max(resource.radius * 4, 4), 16, "#334155", "#1e293b"]}
          position={[
            cadToScene(resource.center, isZUp)[0],
            cadToScene(resource.boundsMin, isZUp)[1],
            cadToScene(resource.center, isZUp)[2],
          ]}
        />
      )}

      <GizmoHelper alignment="bottom-left" margin={[56, 56]}>
        <GizmoViewport axisColors={["#ef4444", "#22c55e", "#38bdf8"]} labelColor="white" />
      </GizmoHelper>
    </>
  );
}

function SectionBandPlanes3D({ resource }: { resource: R3fMeshResource }) {
  const band = useStudyBuilderStore((s) => s.bandSection);
  if (!band.enabled) return null;

  const [x0, y0, z0] = resource.boundsMin;
  const [x1, y1, z1] = resource.boundsMax;
  const dx = Math.max(x1 - x0, 1e-3);
  const dy = Math.max(y1 - y0, 1e-3);
  const dz = Math.max(z1 - z0, 1e-3);
  const cx = 0.5 * (x0 + x1);
  const cy = 0.5 * (y0 + y1);
  const cz = 0.5 * (z0 + z1);

  const axIdx = band.axis === "X" ? 0 : band.axis === "Y" ? 1 : 2;
  const lo = resource.boundsMin[axIdx];
  const hi = resource.boundsMax[axIdx];
  const span = Math.max(hi - lo, 1e-4);
  const h1 = lo + band.plane1Ratio * span;
  const h2 = lo + band.plane2Ratio * span;
  const bandThick = Math.max(h2 - h1, 1e-4);

  let pos1: [number, number, number] = [cx, cy, h1];
  let pos2: [number, number, number] = [cx, cy, h2];
  let rot: [number, number, number] = [0, 0, 0];
  let planeArgs: [number, number] = [dx * 1.25, dy * 1.25];
  let boxPos: [number, number, number] = [cx, cy, 0.5 * (h1 + h2)];
  let boxArgs: [number, number, number] = [dx * 1.06, dy * 1.06, bandThick];

  if (band.axis === "Y") {
    pos1 = [cx, h1, cz];
    pos2 = [cx, h2, cz];
    rot = [-Math.PI / 2, 0, 0];
    planeArgs = [dx * 1.25, dz * 1.25];
    boxPos = [cx, 0.5 * (h1 + h2), cz];
    boxArgs = [dx * 1.06, bandThick, dz * 1.06];
  } else if (band.axis === "X") {
    pos1 = [h1, cy, cz];
    pos2 = [h2, cy, cz];
    rot = [0, Math.PI / 2, 0];
    planeArgs = [dz * 1.25, dy * 1.25];
    boxPos = [0.5 * (h1 + h2), cy, cz];
    boxArgs = [bandThick, dy * 1.06, dz * 1.06];
  }

  return (
    <group>
      <mesh position={pos1} rotation={rot} raycast={() => null}>
        <planeGeometry args={planeArgs} />
        <meshBasicMaterial
          color="#22c55e"
          transparent
          opacity={0.22}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
        <Edges color="#22c55e" raycast={() => null} />
      </mesh>
      <mesh position={pos2} rotation={rot} raycast={() => null}>
        <planeGeometry args={planeArgs} />
        <meshBasicMaterial
          color="#f59e0b"
          transparent
          opacity={0.22}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
        <Edges color="#f59e0b" raycast={() => null} />
      </mesh>
      <mesh position={boxPos} raycast={() => null}>
        <boxGeometry args={boxArgs} />
        <meshBasicMaterial
          color="#38bdf8"
          wireframe
          transparent
          opacity={0.28}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

export interface R3fSetupViewportProps {
  viewerId?: string;
  resourceKey: string | null;
  meshOverlayKey?: string | null;
  axisConvention: AxisConvention;
  statusLabel?: string | null;
  readOnly?: boolean;
}

export function R3fSetupViewport({
  viewerId = "r3f-main",
  resourceKey,
  meshOverlayKey = null,
  axisConvention,
  statusLabel,
  readOnly = false,
}: R3fSetupViewportProps) {
  const t = useT();
  const pickIntent = useStudyBuilderStore((s) => s.pickIntent);
  const pickingActive = useStudyBuilderStore((s) => s.pickingActive);
  const unitSystem = useStudyBuilderStore((s) => s.unitSystem);
  const measureMode = usePostProcessStore((s) => s.measureMode);
  const [scaleBar, setScaleBar] = useState<ScaleBarSpec | null>(null);
  const isPicking = !readOnly && (pickingActive || pickIntent !== null || measureMode);

  useSceneResourceRevision(resourceKey);
  const rawRes = sceneRegistry.get(resourceKey);
  const res = rawRes?.kind === "r3f-mesh" ? rawRes : null;
  const lengthUnit = unitSystem === "m_N_Pa" ? "m" : "mm";
  const dimensionsText = res
    ? `${(res.boundsMax[0] - res.boundsMin[0]).toFixed(1)} × ${(res.boundsMax[1] - res.boundsMin[1]).toFixed(1)} × ${(res.boundsMax[2] - res.boundsMin[2]).toFixed(1)} ${lengthUnit}`
    : null;

  return (
    <div
      className={`relative h-full w-full bg-[#090d13] ${
        isPicking ? "cursor-crosshair" : "cursor-grab"
      }`}
      data-testid={`r3f-viewport-${viewerId}`}
    >
      <Canvas
        dpr={[1, 2]}
        camera={{ fov: 45, near: 0.001, far: 100000 }}
        gl={{ antialias: true }}
      >
        <EngineeringScene
          viewerId={viewerId}
          resourceKey={resourceKey}
          meshOverlayKey={meshOverlayKey}
          axisConvention={axisConvention}
          readOnly={readOnly}
          onScaleChange={setScaleBar}
        />
      </Canvas>

      {!resourceKey && !readOnly && (
        <div
          data-testid="empty-viewport-hint"
          className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
        >
          <div className="max-w-sm rounded-lg border border-slate-800 bg-slate-950/80 px-4 py-3 text-center text-xs text-slate-300 backdrop-blur">
            {t("emptyViewportHint")}
          </div>
        </div>
      )}

      {statusLabel && (
        <div className="pointer-events-none absolute top-3 left-3 rounded bg-slate-950/75 px-2 py-1 text-[11px] font-mono-tech text-slate-300 border border-slate-800">
          {statusLabel}
        </div>
      )}

      {res && (
        <ScaleBarOverlay
          testId="r3f-scale-bar"
          scaleBar={scaleBar}
          unitLabel={lengthUnit}
          dimensionsText={dimensionsText}
        />
      )}
    </div>
  );
}
