export interface TorsionAxisSpec {
  origin: [number, number, number];
  axis: [number, number, number];
}

/**
 * Warp nodal coordinates using finite Rodrigues rotation around torsionAxis when active,
 * eliminating artificial linear-FEM radial cone expansion (sqrt(1 + theta^2)) under large twists.
 */
export function applyDisplacementWarp(
  basePoints: Float32Array,
  displacement: Float32Array,
  outPoints: Float32Array,
  factor: number,
  torsionAxis: TorsionAxisSpec | null,
): void {
  const count = basePoints.length;
  if (!torsionAxis || factor === 0) {
    for (let i = 0; i < count; i++) {
      outPoints[i] = basePoints[i] + factor * displacement[i];
    }
    return;
  }

  const [ox, oy, oz] = torsionAxis.origin;
  const rawAx = torsionAxis.axis[0];
  const rawAy = torsionAxis.axis[1];
  const rawAz = torsionAxis.axis[2];
  const axisLen = Math.hypot(rawAx, rawAy, rawAz);
  if (axisLen < 1e-12) {
    for (let i = 0; i < count; i++) {
      outPoints[i] = basePoints[i] + factor * displacement[i];
    }
    return;
  }

  const ax = rawAx / axisLen;
  const ay = rawAy / axisLen;
  const az = rawAz / axisLen;

  for (let i = 0; i < count; i += 3) {
    const px = basePoints[i] - ox;
    const py = basePoints[i + 1] - oy;
    const pz = basePoints[i + 2] - oz;

    const dx = factor * displacement[i];
    const dy = factor * displacement[i + 1];
    const dz = factor * displacement[i + 2];

    // Axial components along torsion axis
    const pPar = px * ax + py * ay + pz * az;
    const dPar = dx * ax + dy * ay + dz * az;

    // Radial vector perpendicular to axis: rVec = p - (p · a) a
    const rx = px - pPar * ax;
    const ry = py - pPar * ay;
    const rz = pz - pPar * az;
    const r = Math.hypot(rx, ry, rz);

    if (r < 1e-6) {
      outPoints[i] = basePoints[i] + dx;
      outPoints[i + 1] = basePoints[i + 1] + dy;
      outPoints[i + 2] = basePoints[i + 2] + dz;
      continue;
    }

    // Circumferential tangent: cVec = axis x rVec (magnitude = r)
    const cx = ay * rz - az * ry;
    const cy = az * rx - ax * rz;
    const cz = ax * ry - ay * rx;

    // Decompose in-plane displacement into radial d_r and circumferential d_theta
    const dr = (dx * rx + dy * ry + dz * rz) / r;
    const dTheta = (dx * cx + dy * cy + dz * cz) / r;
    const theta = dTheta / r;

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const scaleR = Math.max(0.05, 1 + dr / r);

    // Exact Rodrigues rotation in perpendicular plane preserves true radius r * scaleR
    const rRotX = scaleR * (rx * cosT + cx * sinT);
    const rRotY = scaleR * (ry * cosT + cy * sinT);
    const rRotZ = scaleR * (rz * cosT + cz * sinT);

    const newPar = pPar + dPar;
    outPoints[i] = ox + newPar * ax + rRotX;
    outPoints[i + 1] = oy + newPar * ay + rRotY;
    outPoints[i + 2] = oz + newPar * az + rRotZ;
  }
}
