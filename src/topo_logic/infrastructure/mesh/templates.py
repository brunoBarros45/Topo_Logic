"""Guided Engineering Templates generating watertight parametric STL geometries."""

from __future__ import annotations

import io
import math
from dataclasses import dataclass

import numpy as np
import trimesh


@dataclass(frozen=True)
class EngineeringTemplateSpec:
    """Metadata and recommended setup for a guided 1-click engineering template."""

    id: str
    name: str
    description: str
    filename: str
    recommended_material: str
    recommended_study: str
    target_element_size: float


GUIDED_TEMPLATES: tuple[EngineeringTemplateSpec, ...] = (
    EngineeringTemplateSpec(
        id="bracket_3dprint",
        name="Soporte L (Impresión 3D)",
        description="Escuadra de montaje para FDM en PLA (25% relleno) con carga vertical.",
        filename="template_bracket_3dprint.stl",
        recommended_material="pla_generic",
        recommended_study="static_fem",
        target_element_size=5.0,
    ),
    EngineeringTemplateSpec(
        id="torsion_shaft",
        name="Eje a Torsión",
        description="Cilindro macizo de Aluminio 6061 para ensayos de torsión Saint-Venant.",
        filename="template_torsion_shaft.stl",
        recommended_material="aluminum_6061_t6",
        recommended_study="static_fem",
        target_element_size=4.0,
    ),
    EngineeringTemplateSpec(
        id="slender_column",
        name="Columna Esbelta (Pandeo/Modal)",
        description="Columna vertical esbelta en PETG ideal para pandeo de Euler y vibración.",
        filename="template_slender_column.stl",
        recommended_material="petg_generic",
        recommended_study="buckling",
        target_element_size=5.0,
    ),
    EngineeringTemplateSpec(
        id="bolted_plate",
        name="Placa con Agujero (Kirsch)",
        description="Placa rectangular perforada para observar concentración de tensiones Kt≈3.",
        filename="template_bolted_plate.stl",
        recommended_material="steel_aisi_1020",
        recommended_study="static_fem",
        target_element_size=4.0,
    ),
)


def _export_stl(mesh: trimesh.Trimesh) -> bytes:
    buf = io.BytesIO()
    mesh.export(buf, file_type="stl")
    return buf.getvalue()


def _build_l_bracket(
    lx: float = 60.0, lz: float = 50.0, thick: float = 12.0, width: float = 20.0
) -> trimesh.Trimesh:
    """Pure numpy/trimesh watertight L-bracket mesh (zero shapely dependency)."""
    # 6 vertices of the L profile in X-Z plane (CCW)
    prof = np.array(
        [
            [0.0, 0.0],
            [lx, 0.0],
            [lx, thick],
            [thick, thick],
            [thick, lz],
            [0.0, lz],
        ],
        dtype=np.float64,
    )
    n = len(prof)
    # y=0 front ring (0..n-1), y=width back ring (n..2n-1)
    v_front = np.column_stack([prof[:, 0], np.zeros(n), prof[:, 1]])
    v_back = np.column_stack([prof[:, 0], np.full(n, width), prof[:, 1]])
    verts = np.vstack([v_front, v_back])
    # Triangulate L into 2 rectangles: bottom (0,1,2,3) and vertical (0,3,4,5)
    cap_tris = [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)]
    faces: list[list[int]] = []
    for a, b, c in cap_tris:
        faces.append([a, c, b])  # front (-Y normal)
        faces.append([n + a, n + b, n + c])  # back (+Y normal)
    for i in range(n):
        j = (i + 1) % n
        faces.append([i, j, n + j])
        faces.append([i, n + j, n + i])
    mesh = trimesh.Trimesh(vertices=verts, faces=np.asarray(faces, dtype=np.int64), process=True)
    trimesh.repair.fix_normals(mesh)  # type: ignore[no-untyped-call]
    return mesh


def _build_plate_with_hole(
    lx: float = 80.0, ly: float = 40.0, thickness: float = 8.0, radius: float = 8.0, segs: int = 32
) -> trimesh.Trimesh:
    """Pure numpy/trimesh watertight rectangular plate with centered circular hole."""
    cx, cy = 0.5 * lx, 0.5 * ly
    inner = np.zeros((segs, 2), dtype=np.float64)
    outer = np.zeros((segs, 2), dtype=np.float64)
    for i in range(segs):
        theta = (2.0 * math.pi * i) / segs
        dx, dy = math.cos(theta), math.sin(theta)
        inner[i] = [cx + radius * dx, cy + radius * dy]
        tx = (0.5 * lx) / abs(dx) if abs(dx) > 1e-12 else float("inf")
        ty = (0.5 * ly) / abs(dy) if abs(dy) > 1e-12 else float("inf")
        t = min(tx, ty)
        outer[i] = [cx + t * dx, cy + t * dy]

    # 4 rings: 0=inner_bot, 1=outer_bot, 2=inner_top, 3=outer_top
    verts = np.vstack(
        [
            np.column_stack([inner, np.zeros(segs)]),
            np.column_stack([outer, np.zeros(segs)]),
            np.column_stack([inner, np.full(segs, thickness)]),
            np.column_stack([outer, np.full(segs, thickness)]),
        ]
    )
    faces: list[list[int]] = []
    ib, ob, it, ot = 0, segs, 2 * segs, 3 * segs
    for i in range(segs):
        j = (i + 1) % segs
        # Bottom (-Z)
        faces.append([ib + i, ob + j, ob + i])
        faces.append([ib + i, ib + j, ob + j])
        # Top (+Z)
        faces.append([it + i, ot + i, ot + j])
        faces.append([it + i, ot + j, it + j])
        # Outer wall
        faces.append([ob + i, ob + j, ot + j])
        faces.append([ob + i, ot + j, ot + i])
        # Inner hole wall
        faces.append([ib + i, it + j, ib + j])
        faces.append([ib + i, it + i, it + j])
    mesh = trimesh.Trimesh(vertices=verts, faces=np.asarray(faces, dtype=np.int64), process=True)
    trimesh.repair.fix_normals(mesh)  # type: ignore[no-untyped-call]
    return mesh


def generate_template_stl(template_id: str) -> tuple[EngineeringTemplateSpec, bytes]:
    """Generate watertight binary STL bytes for a named Guided Engineering Template."""
    spec = next((t for t in GUIDED_TEMPLATES if t.id == template_id), None)
    if spec is None:
        raise KeyError(f"Unknown template_id '{template_id}'.")

    if template_id == "bracket_3dprint":
        mesh = _build_l_bracket()
    elif template_id == "torsion_shaft":
        mesh = trimesh.creation.cylinder(radius=10.0, height=80.0, sections=32)
        mesh.apply_translation((0.0, 0.0, 40.0))
    elif template_id == "slender_column":
        mesh = trimesh.creation.box(extents=(10.0, 10.0, 100.0))
        mesh.apply_translation((5.0, 5.0, 50.0))
    else:  # bolted_plate
        mesh = _build_plate_with_hole()

    trimesh.repair.fix_normals(mesh)  # type: ignore[no-untyped-call]
    return spec, _export_stl(mesh)
