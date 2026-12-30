"""Optional external Gmsh CLI subprocess adapter (C3D4 / C3D10) preserving MIT core."""

from __future__ import annotations

import math
import os
import shutil
import struct
import subprocess
import tempfile
import uuid
from collections.abc import Sequence
from pathlib import Path

import numpy as np
from numpy.typing import NDArray

from topo_logic.application.ports.geometry import VolumetricMesherPort
from topo_logic.domain.exceptions import DomainValidationError, InvalidGeometryError
from topo_logic.domain.geometry import (
    ElementType,
    LocalRefinementZone,
    RefinementZoneKind,
    VolumeMeshSummary,
)
from topo_logic.infrastructure.mesh.volume_mesh import VolumeMeshData, serialize_volume_mesh


def _is_accessible_file(path: Path) -> bool:
    """Safely check file existence when a directory may deny stat access."""
    try:
        return path.is_file()
    except OSError:
        return False


def _sanitize_stl_for_gmsh(raw: bytes) -> bytes:
    """Replace empty binary STL headers with an ASCII label so Gmsh loads reliably."""
    if len(raw) >= 84:
        tri_count = struct.unpack("<I", raw[80:84])[0]
        if len(raw) == 84 + tri_count * 50:
            return b"Topo_Logic Binary STL".ljust(80, b" ") + raw[80:]
    return raw


def discover_gmsh_executable(preferred: str = "gmsh") -> str | None:
    """Locate external Gmsh CLI binary via env override, PATH, or local tool folder."""
    if preferred != "gmsh":
        if _is_accessible_file(Path(preferred)):
            return preferred
        return shutil.which(preferred)

    env_path = (os.environ.get("TOPO_GMSH_PATH") or "").strip()
    if env_path and _is_accessible_file(Path(env_path)):
        return env_path

    which_found = shutil.which(preferred)
    if which_found:
        return which_found

    candidates: list[Path] = []
    local_app_data = (os.environ.get("LOCALAPPDATA") or "").strip()
    if local_app_data:
        candidates.append(Path(local_app_data) / "Topo_Logic" / "tools" / "gmsh" / "gmsh.exe")
    program_files = (os.environ.get("PROGRAMFILES") or "").strip()
    if program_files:
        candidates.append(Path(program_files) / "Gmsh" / "gmsh.exe")
    candidates.extend([Path("/usr/bin/gmsh"), Path("/usr/local/bin/gmsh")])

    for candidate in candidates:
        if _is_accessible_file(candidate):
            return str(candidate)
    return None


def _build_gmsh_refinement_lines(
    refinement_zones: tuple[LocalRefinementZone, ...],
    global_size: float,
) -> tuple[list[str], float, bool]:
    """Emit Gmsh Distance/Threshold/Min background field and curvature directives."""
    if not refinement_zones:
        return [], 0.4 * global_size, False

    geo_lines: list[str] = []
    threshold_ids: list[int] = []
    pid = 100000
    fid = 1
    min_char_len = 0.4 * global_size

    for zone in refinement_zones:
        min_char_len = min(min_char_len, zone.target_size)
        if zone.kind is RefinementZoneKind.CURVATURE_FEATURES:
            segs = max(12, min(24, round(12.0 * global_size / max(zone.target_size, 1e-9))))
            geo_lines.append(f"Mesh.MeshSizeFromCurvature = {segs};")
            continue

        if zone.kind is RefinementZoneKind.SPHERE:
            assert zone.center is not None and zone.radius is not None
            cx, cy, cz = zone.center
            dist_min = zone.radius
            transition = (
                zone.transition_distance
                if zone.transition_distance is not None
                else max(zone.radius, 2.0 * zone.target_size)
            )
            geo_lines.append(f"Point({pid}) = {{{cx:.9g}, {cy:.9g}, {cz:.9g}}};")
            point_ids = [pid]
            pid += 1
        else:
            # FACE_REGION: sample up to 24 evenly distributed points
            raw_pts = list(zone.sample_points)
            if not raw_pts and zone.center is not None:
                raw_pts = [zone.center]
            if len(raw_pts) > 24:
                step = (len(raw_pts) - 1) / 23.0
                chosen = [raw_pts[round(i * step)] for i in range(24)]
            else:
                chosen = raw_pts
            point_ids = []
            for px, py, pz in chosen:
                geo_lines.append(f"Point({pid}) = {{{px:.9g}, {py:.9g}, {pz:.9g}}};")
                point_ids.append(pid)
                pid += 1
            dist_min = zone.radius if zone.radius is not None else zone.target_size
            transition = (
                zone.transition_distance
                if zone.transition_distance is not None
                else 3.0 * zone.target_size
            )

        dist_max = dist_min + transition
        pts_csv = ", ".join(str(p) for p in point_ids)
        dist_fid = fid
        thr_fid = fid + 1
        fid += 2

        geo_lines.extend(
            [
                f"Field[{dist_fid}] = Distance;",
                f"Field[{dist_fid}].PointsList = {{{pts_csv}}};",
                f"Field[{thr_fid}] = Threshold;",
                f"Field[{thr_fid}].InField = {dist_fid};",
                f"Field[{thr_fid}].SizeMin = {zone.target_size:.6g};",
                f"Field[{thr_fid}].SizeMax = {global_size:.6g};",
                f"Field[{thr_fid}].DistMin = {dist_min:.6g};",
                f"Field[{thr_fid}].DistMax = {dist_max:.6g};",
            ]
        )
        threshold_ids.append(thr_fid)

    has_bg_field = len(threshold_ids) > 0
    if has_bg_field:
        min_fid = fid
        fields_csv = ", ".join(str(t) for t in threshold_ids)
        geo_lines.extend(
            [
                f"Field[{min_fid}] = Min;",
                f"Field[{min_fid}].FieldsList = {{{fields_csv}}};",
                f"Background Field = {min_fid};",
                "Mesh.MeshSizeExtendFromBoundary = 0;",
                "Mesh.MeshSizeFromPoints = 0;",
            ]
        )
    return geo_lines, min_char_len, has_bg_field


class GmshCliMesher:
    """Invokes an external Gmsh binary via subprocess (never links GPL libgmsh)."""

    _SUPPORTED: frozenset[ElementType] = frozenset({ElementType.C3D4, ElementType.C3D10})

    def __init__(self, gmsh_executable: str = "gmsh") -> None:
        self._executable = gmsh_executable

    def supported_elements(self) -> frozenset[ElementType]:
        return self._SUPPORTED

    def is_available(self) -> bool:
        """Return True when a runnable Gmsh CLI binary is discovered."""
        return discover_gmsh_executable(self._executable) is not None

    def generate_volume_mesh(
        self,
        surface_stl_bytes: bytes,
        *,
        project_id: str = "",
        geometry_id: str,
        element_type: ElementType,
        target_element_size: float,
        refinement_zones: tuple[LocalRefinementZone, ...] = (),
    ) -> tuple[VolumeMeshSummary, bytes]:
        if element_type not in self._SUPPORTED:
            raise DomainValidationError(
                f"GmshCliMesher supports C3D4/C3D10, got '{element_type.value}'."
            )
        if target_element_size <= 0.0:
            raise DomainValidationError("target_element_size must be strictly positive.")

        exe_path = discover_gmsh_executable(self._executable)
        if exe_path is None:
            raise DomainValidationError(
                "Gmsh CLI binary was not found on PATH or local tools folder. Install Gmsh CLI "
                "for unstructured C3D4/C3D10 meshing, or use ElementType.H8.",
                details={"executable": self._executable},
            )

        order = 2 if element_type is ElementType.C3D10 else 1
        with tempfile.TemporaryDirectory(prefix="topologic_gmsh_") as tmp_dir_str:
            tmp_dir = Path(tmp_dir_str)
            stl_path = tmp_dir / "surface.stl"
            geo_path = tmp_dir / "mesh.geo"
            msh_path = tmp_dir / "volume.msh"

            stl_path.write_bytes(_sanitize_stl_for_gmsh(surface_stl_bytes))
            angle_rad = math.radians(40.0)
            curve_rad = math.radians(180.0)
            refine_lines, min_len, has_bg_field = _build_gmsh_refinement_lines(
                refinement_zones, target_element_size
            )
            extend_line = [] if has_bg_field else ["Mesh.MeshSizeExtendFromBoundary = 1;"]
            ho_line = ["Mesh.HighOrderOptimize = 1;"] if order == 2 else []

            primary_geo = "\n".join(
                [
                    f'Merge "{stl_path.as_posix()}";',
                    f"ClassifySurfaces{{{angle_rad:.6f}, 1, 1, {curve_rad:.6f}}};",
                    "CreateGeometry;",
                    "Surface Loop(1) = Surface{:};",
                    "Volume(1) = {1};",
                    *refine_lines,
                    "Mesh.Algorithm = 6;",
                    "Mesh.Algorithm3D = 1;",
                    f"Mesh.CharacteristicLengthMin = {min_len:.6g};",
                    f"Mesh.CharacteristicLengthMax = {target_element_size:.6g};",
                    *extend_line,
                    f"Mesh.ElementOrder = {order};",
                    "Mesh.Optimize = 1;",
                    "Mesh.OptimizeNetgen = 1;",
                    *ho_line,
                    "Mesh.MshFileVersion = 2.2;",
                ]
            )
            fallback_geo = "\n".join(
                [
                    f'Merge "{stl_path.as_posix()}";',
                    "Surface Loop(1) = Surface{:};",
                    "Volume(1) = {1};",
                    *refine_lines,
                    "Mesh.Algorithm3D = 1;",
                    f"Mesh.CharacteristicLengthMin = {min_len:.6g};",
                    f"Mesh.CharacteristicLengthMax = {target_element_size:.6g};",
                    *extend_line,
                    f"Mesh.ElementOrder = {order};",
                    "Mesh.Optimize = 1;",
                    "Mesh.OptimizeNetgen = 1;",
                    *ho_line,
                    "Mesh.MshFileVersion = 2.2;",
                ]
            )

            last_err = ""
            for script in (primary_geo, fallback_geo):
                if msh_path.exists():
                    msh_path.unlink()
                geo_path.write_text(script, encoding="utf-8")
                try:
                    proc = subprocess.run(
                        [exe_path, str(geo_path), "-3", "-format", "msh2", "-o", str(msh_path)],
                        capture_output=True,
                        text=True,
                        check=False,
                        timeout=45,
                    )
                except subprocess.TimeoutExpired:
                    last_err = "Gmsh CLI timed out after 45s."
                    continue
                if proc.returncode != 0 or not msh_path.is_file():
                    last_err = proc.stderr.strip() or proc.stdout.strip()
                    continue
                msh_text = msh_path.read_text(encoding="utf-8", errors="replace")
                try:
                    return parse_msh2_text(
                        msh_text,
                        project_id=project_id,
                        geometry_id=geometry_id,
                        element_type=element_type,
                    )
                except (InvalidGeometryError, DomainValidationError) as exc:
                    last_err = str(exc)
                    continue

            raise InvalidGeometryError(
                f"Gmsh CLI meshing failed after discrete fallback: {last_err}"
            )


def parse_msh2_text(
    msh_text: str,
    *,
    project_id: str = "",
    geometry_id: str,
    element_type: ElementType,
) -> tuple[VolumeMeshSummary, bytes]:
    """Parse ASCII Gmsh MSH v2.2 tetrahedral nodes/elements into canonical VolumeMeshData."""
    lines = [line.strip() for line in msh_text.splitlines()]
    node_map: dict[int, tuple[float, float, float]] = {}
    tet_rows: list[list[int]] = []

    idx = 0
    while idx < len(lines):
        line = lines[idx]
        if line == "$Nodes":
            idx += 1
            count = int(lines[idx])
            idx += 1
            for _ in range(count):
                parts = lines[idx].split()
                node_map[int(parts[0])] = (float(parts[1]), float(parts[2]), float(parts[3]))
                idx += 1
        elif line == "$Elements":
            idx += 1
            count = int(lines[idx])
            idx += 1
            target_gmsh_type = 11 if element_type is ElementType.C3D10 else 4
            for _ in range(count):
                parts = lines[idx].split()
                el_type = int(parts[1])
                num_tags = int(parts[2])
                raw_nodes = [int(tok) for tok in parts[3 + num_tags :]]
                if el_type == target_gmsh_type:
                    if target_gmsh_type == 11:
                        # Remap Gmsh MSH2 C3D10 [0..7, 8(2-3), 9(1-3)]
                        # into canonical order [0..7, 8(1-3), 9(2-3)]
                        raw_nodes = [
                            raw_nodes[0],
                            raw_nodes[1],
                            raw_nodes[2],
                            raw_nodes[3],
                            raw_nodes[4],
                            raw_nodes[5],
                            raw_nodes[6],
                            raw_nodes[7],
                            raw_nodes[9],
                            raw_nodes[8],
                        ]
                    tet_rows.append(raw_nodes)
                idx += 1
        idx += 1

    if not tet_rows or not node_map:
        raise InvalidGeometryError(
            f"MSH v2.2 output contains no {element_type.value} volumetric elements."
        )

    used_ids = sorted({nid for row in tet_rows for nid in row})
    id_to_idx = {nid: pos for pos, nid in enumerate(used_ids)}
    nodes = np.asarray([node_map[nid] for nid in used_ids], dtype=np.float64)
    elements = np.asarray([[id_to_idx[nid] for nid in row] for row in tet_rows], dtype=np.int32)

    # Ensure positive orientation for every tetrahedron and compute total volume & scaled Jacobian
    c0 = nodes[elements[:, 0]]
    c1 = nodes[elements[:, 1]]
    c2 = nodes[elements[:, 2]]
    c3 = nodes[elements[:, 3]]
    det = np.einsum("ij,ij->i", c1 - c0, np.cross(c2 - c0, c3 - c0))
    neg = det < 0.0
    if np.any(neg):
        tmp_1 = elements[neg, 1].copy()
        elements[neg, 1] = elements[neg, 2]
        elements[neg, 2] = tmp_1
        if element_type is ElementType.C3D10:
            tmp_4 = elements[neg, 4].copy()
            elements[neg, 4] = elements[neg, 6]
            elements[neg, 6] = tmp_4
            tmp_8 = elements[neg, 8].copy()
            elements[neg, 8] = elements[neg, 9]
            elements[neg, 9] = tmp_8
        det = np.abs(det)
        c1 = nodes[elements[:, 1]]
        c2 = nodes[elements[:, 2]]

    total_volume = float(np.sum(det) / 6.0)
    edge_lengths = np.stack(
        [
            np.linalg.norm(c1 - c0, axis=1),
            np.linalg.norm(c2 - c0, axis=1),
            np.linalg.norm(c3 - c0, axis=1),
            np.linalg.norm(c2 - c1, axis=1),
            np.linalg.norm(c3 - c1, axis=1),
            np.linalg.norm(c3 - c2, axis=1),
        ],
        axis=1,
    )
    max_edges = np.max(edge_lengths, axis=1)
    scaled_j = np.where(max_edges > 0.0, (math.sqrt(2.0) * det) / (max_edges**3), 0.0)
    min_jac = float(np.min(scaled_j))

    surface_triangles, surface_face_nodes = extract_tet_boundary_faces(elements)
    mesh_data = VolumeMeshData(
        element_type=element_type,
        nodes=nodes,
        elements=elements,
        surface_triangles=surface_triangles,
        surface_face_nodes=surface_face_nodes,
    )
    summary = VolumeMeshSummary(
        id=str(uuid.uuid4()),
        geometry_id=geometry_id,
        element_type=element_type,
        node_count=len(nodes),
        element_count=len(elements),
        total_volume=total_volume,
        min_scaled_jacobian=min_jac,
        project_id=project_id,
        surface_triangle_count=len(surface_triangles),
    )
    return summary, serialize_volume_mesh(mesh_data)


def extract_tet_boundary_faces(
    elements: NDArray[np.int32],
) -> tuple[NDArray[np.int32], NDArray[np.int32] | None]:
    """Extract outward boundary triangles and optional 6-node T6 face nodes for C3D10."""
    is_quadratic = elements.shape[1] == 10
    if len(elements) == 0:
        empty_tris = np.empty((0, 3), dtype=np.int32)
        empty_t6 = np.empty((0, 6), dtype=np.int32) if is_quadratic else None
        return empty_tris, empty_t6

    # Outward local corner triangles (+ 3 edge midpoints for C3D10) for positive tet (0,1,2,3):
    # face (c0, c1, c2) has midsides (c0-c1, c1-c2, c2-c0)
    corner_idx = np.array([[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]], dtype=np.int32)
    all_corners = elements[:, corner_idx].reshape(-1, 3).astype(np.int32)
    sorted_keys = np.sort(all_corners, axis=1)
    _, first_indices, counts = np.unique(
        sorted_keys, axis=0, return_index=True, return_counts=True
    )
    boundary_mask = counts == 1
    if not np.any(boundary_mask):
        empty_tris = np.empty((0, 3), dtype=np.int32)
        empty_t6 = np.empty((0, 6), dtype=np.int32) if is_quadratic else None
        return empty_tris, empty_t6

    keep_rows = np.sort(first_indices[boundary_mask])
    tris = np.ascontiguousarray(all_corners[keep_rows], dtype=np.int32)
    if not is_quadratic:
        return tris, None

    full_idx = np.array(
        [
            [0, 2, 1, 6, 5, 4],
            [0, 1, 3, 4, 8, 7],
            [0, 3, 2, 7, 9, 6],
            [1, 2, 3, 5, 9, 8],
        ],
        dtype=np.int32,
    )
    all_full = elements[:, full_idx].reshape(-1, 6).astype(np.int32)
    t6_faces = np.ascontiguousarray(all_full[keep_rows], dtype=np.int32)
    return tris, t6_faces


def extract_tet_boundary_triangles(elements: NDArray[np.int32]) -> NDArray[np.int32]:
    """Extract outward-oriented exterior boundary corner triangles from C3D4/C3D10."""
    tris, _ = extract_tet_boundary_faces(elements)
    return tris


class CompositeVolumetricMesher:
    """Dispatches volumetric meshing requests to strategy implementations by ElementType."""

    def __init__(self, meshers: Sequence[VolumetricMesherPort]) -> None:
        self._by_element: dict[ElementType, VolumetricMesherPort] = {}
        for mesher in meshers:
            for elem_type in mesher.supported_elements():
                self._by_element[elem_type] = mesher

    def supported_elements(self) -> frozenset[ElementType]:
        return frozenset(self._by_element.keys())

    def generate_volume_mesh(
        self,
        surface_stl_bytes: bytes,
        *,
        project_id: str = "",
        geometry_id: str,
        element_type: ElementType,
        target_element_size: float,
        refinement_zones: tuple[LocalRefinementZone, ...] = (),
    ) -> tuple[VolumeMeshSummary, bytes]:
        mesher = self._by_element.get(element_type)
        if mesher is None:
            supported = sorted(e.value for e in self._by_element)
            raise DomainValidationError(
                f"ElementType '{element_type.value}' is not supported. Supported: {supported}."
            )
        return mesher.generate_volume_mesh(
            surface_stl_bytes,
            project_id=project_id,
            geometry_id=geometry_id,
            element_type=element_type,
            target_element_size=target_element_size,
            refinement_zones=refinement_zones,
        )
