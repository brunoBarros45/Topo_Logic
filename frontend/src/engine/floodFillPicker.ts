import * as THREE from "three";

export interface TriangleAdjacency {
  triangleCount: number;
  neighbors: Int32Array[];
  normals: Float32Array;
}

export interface FacePatchSummary {
  centroid: [number, number, number];
  averageNormal: [number, number, number];
  area: number;
  radius: number;
  samplePoints: [number, number, number][];
  sampleNormals: [number, number, number][];
  searchRadius: number;
}

/**
 * Builds edge-shared triangle adjacency and per-triangle unit normals once on mesh load.
 * Quantizes vertex coordinates relative to bounding-box diagonal so micro/meter meshes work cleanly.
 */
export function buildTriangleAdjacency(geometry: THREE.BufferGeometry): TriangleAdjacency {
  const posAttr = geometry.getAttribute("position");
  if (!(posAttr instanceof THREE.BufferAttribute) || posAttr.count === 0) {
    return { triangleCount: 0, neighbors: [], normals: new Float32Array(0) };
  }

  const indexAttr = geometry.getIndex();
  const triangleCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3);
  if (triangleCount <= 0) {
    return { triangleCount: 0, neighbors: [], normals: new Float32Array(0) };
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  const quantScale = 1.0 / Math.max(diag * 1e-5, 1e-9);

  // Collapse coincident vertices by scale-relative quantized position
  const spatialMap = new Map<string, number>();
  const vertToSpatial = new Int32Array(posAttr.count);
  let nextSpatialId = 0;

  for (let i = 0; i < posAttr.count; i++) {
    const qx = Math.round(posAttr.getX(i) * quantScale);
    const qy = Math.round(posAttr.getY(i) * quantScale);
    const qz = Math.round(posAttr.getZ(i) * quantScale);
    const key = `${qx},${qy},${qz}`;
    let id = spatialMap.get(key);
    if (id === undefined) {
      id = nextSpatialId++;
      spatialMap.set(key, id);
    }
    vertToSpatial[i] = id;
  }

  const normals = new Float32Array(triangleCount * 3);
  const edgeToTris = new Map<string, number[]>();

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let t = 0; t < triangleCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    a.fromBufferAttribute(posAttr, i0);
    b.fromBufferAttribute(posAttr, i1);
    c.fromBufferAttribute(posAttr, i2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac);
    const len = n.length();
    if (len > 1e-12) {
      n.divideScalar(len);
    } else {
      n.set(0, 0, 1);
    }
    normals[t * 3] = n.x;
    normals[t * 3 + 1] = n.y;
    normals[t * 3 + 2] = n.z;

    const s0 = vertToSpatial[i0];
    const s1 = vertToSpatial[i1];
    const s2 = vertToSpatial[i2];
    const edges: [number, number][] = [
      [s0, s1],
      [s1, s2],
      [s2, s0],
    ];
    for (const [u, v] of edges) {
      if (u === v) continue;
      const eKey = u < v ? `${u}:${v}` : `${v}:${u}`;
      let list = edgeToTris.get(eKey);
      if (!list) {
        list = [];
        edgeToTris.set(eKey, list);
      }
      list.push(t);
    }
  }

  const neighborSets: Set<number>[] = Array.from({ length: triangleCount }, () => new Set());
  for (const tris of edgeToTris.values()) {
    if (tris.length < 2) continue;
    for (let i = 0; i < tris.length; i++) {
      for (let j = i + 1; j < tris.length; j++) {
        const ti = tris[i];
        const tj = tris[j];
        neighborSets[ti].add(tj);
        neighborSets[tj].add(ti);
      }
    }
  }

  const neighbors = neighborSets.map((set) => Int32Array.from(set));
  return { triangleCount, neighbors, normals };
}

/**
 * Flood-fills across neighboring triangles whose dihedral angle <= creaseAngleDeg.
 */
export function floodFillTriangles(
  adjacency: TriangleAdjacency,
  seedTriangle: number,
  creaseAngleDeg: number,
): number[] {
  if (
    seedTriangle < 0 ||
    seedTriangle >= adjacency.triangleCount ||
    adjacency.triangleCount === 0
  ) {
    return [];
  }

  const clampedDeg = Math.min(Math.max(creaseAngleDeg, 0.5), 89.5);
  const minDot = Math.cos((clampedDeg * Math.PI) / 180.0);

  const visited = new Uint8Array(adjacency.triangleCount);
  const queue: number[] = [seedTriangle];
  visited[seedTriangle] = 1;

  const { normals, neighbors } = adjacency;
  const result: number[] = [];

  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    result.push(cur);

    const nx = normals[cur * 3];
    const ny = normals[cur * 3 + 1];
    const nz = normals[cur * 3 + 2];

    const nbrs = neighbors[cur];
    for (let i = 0; i < nbrs.length; i++) {
      const nb = nbrs[i];
      if (visited[nb]) continue;
      const dot =
        nx * normals[nb * 3] + ny * normals[nb * 3 + 1] + nz * normals[nb * 3 + 2];
      if (dot >= minDot) {
        visited[nb] = 1;
        queue.push(nb);
      }
    }
  }

  result.sort((x, y) => x - y);
  return result;
}

/**
 * Builds packed unindexed XYZ Float32 vertices for rendering selected triangle patches.
 */
export function extractPatchPositions(
  geometry: THREE.BufferGeometry,
  triangleIndices: readonly number[],
): Float32Array {
  const posAttr = geometry.getAttribute("position");
  if (!(posAttr instanceof THREE.BufferAttribute) || triangleIndices.length === 0) {
    return new Float32Array(0);
  }
  const indexAttr = geometry.getIndex();
  const out = new Float32Array(triangleIndices.length * 9);

  for (let k = 0; k < triangleIndices.length; k++) {
    const t = triangleIndices[k];
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    const base = k * 9;
    out[base] = posAttr.getX(i0);
    out[base + 1] = posAttr.getY(i0);
    out[base + 2] = posAttr.getZ(i0);
    out[base + 3] = posAttr.getX(i1);
    out[base + 4] = posAttr.getY(i1);
    out[base + 5] = posAttr.getZ(i1);
    out[base + 6] = posAttr.getX(i2);
    out[base + 7] = posAttr.getY(i2);
    out[base + 8] = posAttr.getZ(i2);
  }
  return out;
}

/**
 * Computes patch centroid, area-weighted normal, bounding radius, and uniformly distributed
 * surface markers (including vertices and edge/interior subdivisions for large triangles)
 * so selections on smooth CAD geometry project 100% cleanly onto any FEM mesh.
 */
export function computePatchSummary(
  geometry: THREE.BufferGeometry,
  triangleIndices: readonly number[],
  maxSamples = 1024,
): FacePatchSummary {
  const posAttr = geometry.getAttribute("position");
  if (!(posAttr instanceof THREE.BufferAttribute) || triangleIndices.length === 0) {
    return {
      centroid: [0, 0, 0],
      averageNormal: [0, 0, 1],
      area: 0,
      radius: 1,
      samplePoints: [[0, 0, 0]],
      sampleNormals: [[0, 0, 1]],
      searchRadius: 1,
    };
  }

  const indexAttr = geometry.getIndex();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  let totalArea = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let nxSum = 0;
  let nySum = 0;
  let nzSum = 0;
  let edgeSum = 0;

  const triCenters: [number, number, number][] = [];
  const triNormals: [number, number, number][] = [];
  const triVerts: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ][] = [];
  const triEdgeMax: number[] = [];

  for (let k = 0; k < triangleIndices.length; k++) {
    const t = triangleIndices[k];
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    a.fromBufferAttribute(posAttr, i0);
    b.fromBufferAttribute(posAttr, i1);
    c.fromBufferAttribute(posAttr, i2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    const doubleArea = cross.length();
    const triArea = 0.5 * doubleArea;

    const tx = (a.x + b.x + c.x) / 3;
    const ty = (a.y + b.y + c.y) / 3;
    const tz = (a.z + b.z + c.z) / 3;
    triCenters.push([tx, ty, tz]);
    triVerts.push([
      [a.x, a.y, a.z],
      [b.x, b.y, b.z],
      [c.x, c.y, c.z],
    ]);

    const abLen = ab.length();
    const acLen = ac.length();
    const bcLen = b.distanceTo(c);
    triEdgeMax.push(Math.max(abLen, acLen, bcLen));

    const invNorm = doubleArea > 1e-15 ? 1 / doubleArea : 0;
    const ux = invNorm > 0 ? cross.x * invNorm : 0;
    const uy = invNorm > 0 ? cross.y * invNorm : 0;
    const uz = invNorm > 0 ? cross.z * invNorm : 1;
    triNormals.push([ux, uy, uz]);

    totalArea += triArea;
    cx += tx * triArea;
    cy += ty * triArea;
    cz += tz * triArea;
    nxSum += 0.5 * cross.x;
    nySum += 0.5 * cross.y;
    nzSum += 0.5 * cross.z;
    edgeSum += abLen + acLen + bcLen;
  }

  const centroid: [number, number, number] =
    totalArea > 1e-18
      ? [cx / totalArea, cy / totalArea, cz / totalArea]
      : triCenters[0];

  const nLen = Math.hypot(nxSum, nySum, nzSum);
  const averageNormal: [number, number, number] =
    nLen > 1e-15
      ? [nxSum / nLen, nySum / nLen, nzSum / nLen]
      : triNormals[0];

  let maxR = 0;
  for (const pt of triCenters) {
    const r = Math.hypot(pt[0] - centroid[0], pt[1] - centroid[1], pt[2] - centroid[2]);
    if (r > maxR) maxR = r;
  }
  const equivRadius = Math.max(maxR, Math.sqrt(Math.max(totalArea, 1e-12) / Math.PI));

  const targetSpacing = Math.max(
    equivRadius * 0.06,
    Math.sqrt(Math.max(totalArea, 1e-12) / Math.max(maxSamples, 1)) * 0.75,
    1e-4,
  );
  const qScale = 1 / Math.max(equivRadius * 1e-3, 1e-6);
  const seen = new Set<string>();
  const candPoints: [number, number, number][] = [];
  const candNormals: [number, number, number][] = [];

  const pushCandidate = (pt: [number, number, number], nrm: [number, number, number]) => {
    const key =
      `${Math.round(pt[0] * qScale)},${Math.round(pt[1] * qScale)},${Math.round(pt[2] * qScale)}:` +
      `${Math.round(nrm[0] * 10)},${Math.round(nrm[1] * 10)},${Math.round(nrm[2] * 10)}`;
    if (seen.has(key)) return;
    seen.add(key);
    candPoints.push(pt);
    candNormals.push(nrm);
  };

  for (let k = 0; k < triCenters.length; k++) {
    const nrm = triNormals[k];
    pushCandidate(triCenters[k], nrm);

    const [va, vb, vc] = triVerts[k];
    const subdiv = Math.min(8, Math.max(1, Math.ceil(triEdgeMax[k] / targetSpacing)));
    for (let i = 0; i <= subdiv; i++) {
      const u = i / subdiv;
      for (let j = 0; j <= subdiv - i; j++) {
        const v = j / subdiv;
        const w = 1 - u - v;
        pushCandidate(
          [
            u * va[0] + v * vb[0] + w * vc[0],
            u * va[1] + v * vb[1] + w * vc[1],
            u * va[2] + v * vb[2] + w * vc[2],
          ],
          nrm,
        );
      }
    }
  }

  const samplePoints: [number, number, number][] = [];
  const sampleNormals: [number, number, number][] = [];
  if (candPoints.length <= maxSamples) {
    samplePoints.push(...candPoints);
    sampleNormals.push(...candNormals);
  } else {
    const denom = Math.max(maxSamples - 1, 1);
    for (let k = 0; k < maxSamples; k++) {
      const idx = Math.min(
        candPoints.length - 1,
        Math.floor((k * (candPoints.length - 1)) / denom),
      );
      samplePoints.push(candPoints[idx]);
      sampleNormals.push(candNormals[idx]);
    }
  }

  const avgEdge = edgeSum / Math.max(3 * triCenters.length, 1);
  const sampleStep = Math.max(
    targetSpacing,
    Math.sqrt(Math.max(totalArea, 1e-12) / Math.max(samplePoints.length, 1)),
  );
  const searchRadius = Math.max(
    sampleStep * 1.35,
    avgEdge * 0.75,
    equivRadius * 0.06,
    1e-4,
  );

  return {
    centroid,
    averageNormal,
    area: totalArea,
    radius: equivRadius,
    samplePoints,
    sampleNormals,
    searchRadius,
  };
}
