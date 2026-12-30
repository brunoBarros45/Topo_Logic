import { useMemo } from "react";
import * as THREE from "three";

import { normalizeVec3 } from "@/engine/unitConversions";
import type {
  LoadCaseReactionsResponse,
  LoadCaseSchema,
  SupportBCSchema,
} from "@/api/types";
import type {
  PatchVisualMetadata,
  RegionWithColor,
  SimpleLoadConfig,
} from "@/stores/studyBuilderStore";

export interface LoadGlyphs3DProps {
  regions: RegionWithColor[];
  supports: SupportBCSchema[];
  loadCases: LoadCaseSchema[];
  patchMetadata: Record<string, PatchVisualMetadata>;
  simpleLoads: Record<string, SimpleLoadConfig>;
  modelRadius: number;
  reactions?: LoadCaseReactionsResponse | null;
  showReactions?: boolean;
  reactionScale?: number;
}

function quatFromUpTo(dir: readonly [number, number, number]): THREE.Quaternion {
  const [dx, dy, dz] = normalizeVec3(dir, [0, 0, 1]);
  const q = new THREE.Quaternion();
  q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz));
  return q;
}

function ForceArrowGlyph({
  origin,
  direction,
  scale,
  color,
  inward,
}: {
  origin: [number, number, number];
  direction: [number, number, number];
  scale: number;
  color: string;
  inward: boolean;
}) {
  const dir = useMemo(() => normalizeVec3(direction, [0, 0, -1]), [direction]);
  const quat = useMemo(() => quatFromUpTo(dir), [dir]);
  const shaftLen = scale * 0.92;
  const headLen = scale * 0.34;
  const totalLen = shaftLen + headLen;

  // If inward (e.g. compression), tip touches face centroid; otherwise base starts at centroid
  const groupPos: [number, number, number] = inward
    ? [
        origin[0] - dir[0] * totalLen,
        origin[1] - dir[1] * totalLen,
        origin[2] - dir[2] * totalLen,
      ]
    : origin;

  return (
    <group position={groupPos} quaternion={quat}>
      <mesh position={[0, shaftLen * 0.5, 0]}>
        <cylinderGeometry args={[scale * 0.02, scale * 0.02, shaftLen, 12]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.2}
          transparent
          opacity={0.85}
        />
      </mesh>
      <mesh position={[0, shaftLen + headLen * 0.5, 0]}>
        <coneGeometry args={[scale * 0.125, headLen, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
      </mesh>
    </group>
  );
}

function TorqueRingGlyph({
  origin,
  axis,
  radius,
  clockwiseSign,
}: {
  origin: [number, number, number];
  axis: [number, number, number];
  radius: number;
  clockwiseSign: number;
}) {
  const quat = useMemo(() => {
    const [ax, ay, az] = normalizeVec3(axis, [0, 0, 1]);
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(ax, ay, az));
    return q;
  }, [axis]);

  const r = Math.max(radius, 0.5);
  const tube = r * 0.022;
  const arcSpan = Math.PI * 0.72;
  const tipAngle1 = clockwiseSign >= 0 ? arcSpan : 0;
  const tipAngle2 = clockwiseSign >= 0 ? Math.PI + arcSpan : Math.PI;

  const headQuat1 = useMemo(() => {
    const dir: [number, number, number] =
      clockwiseSign >= 0
        ? [-Math.sin(tipAngle1), Math.cos(tipAngle1), 0]
        : [Math.sin(tipAngle1), -Math.cos(tipAngle1), 0];
    return quatFromUpTo(dir);
  }, [clockwiseSign, tipAngle1]);

  const headQuat2 = useMemo(() => {
    const dir: [number, number, number] =
      clockwiseSign >= 0
        ? [-Math.sin(tipAngle2), Math.cos(tipAngle2), 0]
        : [Math.sin(tipAngle2), -Math.cos(tipAngle2), 0];
    return quatFromUpTo(dir);
  }, [clockwiseSign, tipAngle2]);

  const tipRadius = r * 0.088;
  const tipHeight = r * 0.24;

  return (
    <group position={origin} quaternion={quat}>
      <mesh rotation={[0, 0, 0]}>
        <torusGeometry args={[r, tube, 10, 32, arcSpan]} />
        <meshStandardMaterial
          color="#9333ea"
          emissive="#7e22ce"
          emissiveIntensity={0.25}
          transparent
          opacity={0.78}
        />
      </mesh>
      <mesh rotation={[0, 0, Math.PI]}>
        <torusGeometry args={[r, tube, 10, 32, arcSpan]} />
        <meshStandardMaterial
          color="#9333ea"
          emissive="#7e22ce"
          emissiveIntensity={0.25}
          transparent
          opacity={0.78}
        />
      </mesh>
      <mesh
        position={[r * Math.cos(tipAngle1), r * Math.sin(tipAngle1), 0]}
        quaternion={headQuat1}
      >
        <coneGeometry args={[tipRadius, tipHeight, 16]} />
        <meshStandardMaterial color="#e879f9" emissive="#c084fc" emissiveIntensity={0.45} />
      </mesh>
      <mesh
        position={[r * Math.cos(tipAngle2), r * Math.sin(tipAngle2), 0]}
        quaternion={headQuat2}
      >
        <coneGeometry args={[tipRadius, tipHeight, 16]} />
        <meshStandardMaterial color="#e879f9" emissive="#c084fc" emissiveIntensity={0.45} />
      </mesh>
    </group>
  );
}

export function LoadGlyphs3D({
  regions,
  supports,
  loadCases,
  patchMetadata,
  simpleLoads,
  modelRadius,
  reactions = null,
  showReactions = false,
  reactionScale = 1.0,
}: LoadGlyphs3DProps) {
  const arrowScale = Math.max(modelRadius * 0.34, 0.8);
  const maxRxnForce = Math.max(
    ...(reactions?.supports.map((s) => s.force_magnitude) ?? [0]),
    1e-9,
  );

  return (
    <group>
      {/* Green anchor cones on fixed supports */}
      {supports.map((sup, i) => {
        const meta = patchMetadata[sup.region_id];
        if (!meta) return null;
        const [nx, ny, nz] = normalizeVec3(meta.averageNormal, [0, 0, 1]);
        const quat = quatFromUpTo(meta.averageNormal);
        const offset = arrowScale * 0.28;
        return (
          <group
            key={`sup-glyph-${sup.region_id}-${i}`}
            position={[
              meta.centroid[0] + nx * offset,
              meta.centroid[1] + ny * offset,
              meta.centroid[2] + nz * offset,
            ]}
            quaternion={quat}
          >
            <mesh>
              <coneGeometry args={[arrowScale * 0.22, arrowScale * 0.45, 4]} />
              <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.25} />
            </mesh>
          </group>
        );
      })}

      {/* 3D Force / Pressure / Torque arrows */}
      {loadCases.flatMap((lc) =>
        lc.loads.map((load, i) => {
          if (load.kind === "gravity") return null;
          const meta = patchMetadata[load.region_id];
          const reg = regions.find((r) => r.id === load.region_id);
          const origin: [number, number, number] | null = meta
            ? meta.centroid
            : reg?.selector.kind === "plane"
              ? reg.selector.point
              : reg?.selector.kind === "bounding_box"
                ? [
                    0.5 * (reg.selector.min_corner[0] + reg.selector.max_corner[0]),
                    0.5 * (reg.selector.min_corner[1] + reg.selector.max_corner[1]),
                    0.5 * (reg.selector.min_corner[2] + reg.selector.max_corner[2]),
                  ]
                : null;
          if (!origin) return null;

          if (load.kind === "torque") {
            const axis: [number, number, number] =
              load.axis ?? meta?.averageNormal ?? [0, 0, 1];
            const ringRadius = Math.max(
              Math.min((meta?.radius ?? modelRadius * 0.35) * 0.75, modelRadius * 0.55),
              arrowScale * 0.45,
            );
            return (
              <TorqueRingGlyph
                key={`load-glyph-${lc.id}-${i}`}
                origin={origin}
                axis={axis}
                radius={ringRadius}
                clockwiseSign={load.torque_magnitude >= 0 ? 1 : -1}
              />
            );
          }

          if (load.kind === "pressure") {
            const n = meta?.averageNormal ?? [0, 0, 1];
            const dir: [number, number, number] =
              load.magnitude >= 0 ? [-n[0], -n[1], -n[2]] : [n[0], n[1], n[2]];
            return (
              <ForceArrowGlyph
                key={`load-glyph-${lc.id}-${i}`}
                origin={origin}
                direction={dir}
                scale={arrowScale}
                color="#f59e0b"
                inward={load.magnitude >= 0}
              />
            );
          }

          const simpleCfg = simpleLoads[load.region_id];
          const inward = simpleCfg
            ? (simpleCfg.kind === "compression" && !simpleCfg.flipped) ||
              (simpleCfg.kind === "tension" && simpleCfg.flipped)
            : true;
          return (
            <ForceArrowGlyph
              key={`load-glyph-${lc.id}-${i}`}
              origin={origin}
              direction={load.force_vector}
              scale={arrowScale}
              color="#f59e0b"
              inward={inward}
            />
          );
        }),
      )}

      {/* 3D Reaction Force arrows (emerald) and Reaction Moment rings (cyan) */}
      {showReactions &&
        reactions &&
        reactions.supports.map((rxn) => {
          const forceRatio = Math.max(0.35, rxn.force_magnitude / maxRxnForce);
          const fScale = arrowScale * 0.9 * forceRatio * reactionScale;
          return (
            <group key={`rxn-glyph-${rxn.region_id}`}>
              {rxn.force_magnitude > 1e-6 && (
                <ForceArrowGlyph
                  origin={rxn.centroid}
                  direction={rxn.force_global}
                  scale={fScale}
                  color="#10b981"
                  inward={false}
                />
              )}
              {rxn.moment_magnitude > 1e-6 && (
                <TorqueRingGlyph
                  origin={rxn.centroid}
                  axis={rxn.moment_about_centroid}
                  radius={Math.max(modelRadius * 0.16 * reactionScale, 0.4)}
                  clockwiseSign={1}
                />
              )}
            </group>
          );
        })}
    </group>
  );
}
