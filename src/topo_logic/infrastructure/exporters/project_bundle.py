"""Project .topologic.zip bundle packaging and printable HTML engineering report."""

from __future__ import annotations

import html
import io
import json
import zipfile
from pathlib import PurePosixPath
from typing import Any

from topo_logic.application.ports.persistence import ArtifactStoragePort
from topo_logic.domain.exceptions import DomainValidationError
from topo_logic.domain.geometry import GeometryAsset, VolumeMeshSummary
from topo_logic.domain.jobs import JobRecord, ProjectRecord
from topo_logic.domain.results import FemResultSummary


def build_project_zip_bundle(
    *,
    project: ProjectRecord,
    geometries: list[GeometryAsset],
    meshes: list[VolumeMeshSummary],
    jobs: list[JobRecord],
    storage: ArtifactStoragePort,
) -> bytes:
    """Package a project's metadata and raw geometry artifacts into .topologic.zip."""
    manifest: dict[str, Any] = {
        "format": "topologic.bundle.v1",
        "project": {
            "id": project.id,
            "name": project.name,
            "description": project.description,
        },
        "geometries": [],
        "meshes": [
            {
                "id": m.id,
                "geometry_id": m.geometry_id,
                "element_type": m.element_type.value,
                "node_count": m.node_count,
                "element_count": m.element_count,
                "total_volume": m.total_volume,
                "min_scaled_jacobian": m.min_scaled_jacobian,
            }
            for m in meshes
        ],
        "jobs": [
            {
                "id": j.id,
                "study_type": j.study_type.value,
                "status": j.status.value,
                "message": j.message,
            }
            for j in jobs
        ],
    }

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for geom in geometries:
            safe_name = PurePosixPath(geom.filename.replace("\\", "/")).name or f"{geom.id}.stl"
            arc_path = f"geometries/{geom.id}/{safe_name}"
            key = geom.raw_artifact_key
            try:
                raw_bytes = storage.read_bytes(key)
            except Exception:
                continue
            zf.writestr(arc_path, raw_bytes)
            manifest["geometries"].append(
                {
                    "id": geom.id,
                    "filename": safe_name,
                    "unit_system": geom.unit_system.value,
                    "axis_convention": geom.axis_convention.value,
                    "archive_path": arc_path,
                }
            )
        zf.writestr("manifest.json", json.dumps(manifest, indent=2).encode("utf-8"))
    return buf.getvalue()


def parse_project_zip_bundle(
    zip_bytes: bytes,
) -> tuple[dict[str, Any], list[tuple[dict[str, Any], bytes]]]:
    """Safely validate and extract manifest + geometry files from a .topologic.zip bundle."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes), mode="r")
    except zipfile.BadZipFile as exc:
        raise DomainValidationError("Invalid .topologic.zip archive.") from exc

    with zf:
        names = set(zf.namelist())
        if "manifest.json" not in names:
            raise DomainValidationError("Bundle archive is missing manifest.json.")
        for entry in names:
            p = PurePosixPath(entry)
            if p.is_absolute() or ".." in p.parts:
                raise DomainValidationError(f"Unsafe path in .topologic.zip archive: '{entry}'.")

        manifest: dict[str, Any] = json.loads(zf.read("manifest.json").decode("utf-8"))
        if manifest.get("format") != "topologic.bundle.v1":
            raise DomainValidationError("Unsupported .topologic.zip bundle format version.")

        extracted: list[tuple[dict[str, Any], bytes]] = []
        for g_meta in manifest.get("geometries", []):
            arc_path = str(g_meta.get("archive_path", ""))
            if not arc_path or arc_path not in names:
                continue
            extracted.append((g_meta, zf.read(arc_path)))
        return manifest, extracted


def render_fem_html_report(project_name: str, summary: FemResultSummary) -> str:
    """Render a self-contained printable HTML engineering report for a completed FEM job."""
    esc = html.escape
    tel_html = ""
    if summary.telemetry is not None:
        t = summary.telemetry
        tel_html = (
            "<section><h2>Telemetría del Solver</h2>"
            "<table><tr><th>Solver</th><th>Elemento</th><th>GDL libres</th>"
            "<th>Iteraciones</th><th>Residuo</th><th>Tiempo (ms)</th><th>Versión</th></tr>"
            f"<tr><td>{esc(t.solver_used)}</td><td>{esc(t.element_type)} "
            f"({esc(t.h8_formulation)})</td><td>{t.free_dofs}</td><td>{t.iterations}</td>"
            f"<td>{t.relative_residual:.2e}</td><td>{t.solve_time_ms:.1f}</td>"
            f"<td>{esc(t.engine_version)}</td></tr></table></section>"
        )

    lc_sections: list[str] = []
    for lc in summary.load_case_results:
        rxn_html = ""
        if lc.reactions is not None:
            eq = lc.reactions.equilibrium
            rows = "".join(
                f"<tr><td>{esc(s.support_name)}</td>"
                f"<td>{esc(s.support_set_name or 'Default')}</td>"
                f"<td>{esc(s.support_type)}</td>"
                f"<td>{s.force_global[0]:.3g}</td><td>{s.force_global[1]:.3g}</td>"
                f"<td>{s.force_global[2]:.3g}</td><td>{s.force_magnitude:.3g}</td>"
                f"<td>{s.moment_about_centroid[0]:.3g}</td>"
                f"<td>{s.moment_about_centroid[1]:.3g}</td>"
                f"<td>{s.moment_about_centroid[2]:.3g}</td></tr>"
                for s in lc.reactions.supports
            )
            rxn_html = (
                f"<h3>Reacciones ({esc(lc.reactions.force_unit)}, "
                f"{esc(lc.reactions.moment_unit)}) · Equilibrio: "
                f"<strong>{esc(eq.status.value.upper())}</strong></h3>"
                f"<p>ΔF/F = {eq.relative_force_error:.2e} · "
                f"ΔM/M = {eq.relative_moment_error:.2e}</p>"
                "<table><tr><th>Apoyo</th><th>Conjunto</th><th>Tipo</th>"
                "<th>Rx</th><th>Ry</th><th>Rz</th><th>|R|</th>"
                "<th>Mx</th><th>My</th><th>Mz</th></tr>"
                f"{rows}</table>"
            )
        lc_sections.append(
            f"<section><h2>Caso: {esc(lc.load_case_id)}</h2>"
            "<table><tr><th>Von Mises máx.</th><th>|u| máx.</th>"
            "<th>SF mín.</th><th>Compliance</th><th>Equilibrio</th></tr>"
            f"<tr><td>{lc.von_mises_stats.max_value:.3f} {esc(lc.von_mises_stats.unit)}</td>"
            f"<td>{lc.displacement_stats.max_value:.5f} {esc(lc.displacement_stats.unit)}</td>"
            f"<td>{lc.min_safety_factor:.2f}</td><td>{lc.compliance:.4g}</td>"
            f"<td>{'OK' if lc.equilibrium.is_balanced else 'CHECK'}</td></tr></table>"
            f"{rxn_html}</section>"
        )

    return (
        "<!doctype html><html lang='es'><head><meta charset='utf-8'/>"
        f"<title>Topo_Logic Report — {esc(summary.job_id)}</title>"
        "<style>body{font-family:system-ui,sans-serif;max-width:960px;margin:2rem auto;"
        "padding:0 1rem;color:#0f172a}table{width:100%;border-collapse:collapse;margin:.75rem 0}"
        "th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:right;font-size:12px}"
        "th:first-child,td:first-child{text-align:left}th{background:#f1f5f9}"
        "h1{margin-bottom:.2rem}h2{margin-top:1.5rem;border-bottom:1px solid #e2e8f0;"
        "padding-bottom:4px}</style></head><body>"
        f"<h1>Topo_Logic — Informe Técnico FEM</h1>"
        f"<p>Proyecto: <strong>{esc(project_name)}</strong> · Job: {esc(summary.job_id)}</p>"
        f"{tel_html}{''.join(lc_sections)}</body></html>"
    )
