"""Phase 4.6.10 verification: Guided templates, V&V API, batch runner, and CLI."""

from __future__ import annotations

import io
import json

import trimesh
from fastapi.testclient import TestClient

from topo_logic.infrastructure.config import AppSettings
from topo_logic.infrastructure.mesh.templates import GUIDED_TEMPLATES, generate_template_stl
from topo_logic.interfaces.api.app import create_app
from topo_logic.interfaces.cli.main import main as cli_main


def test_all_guided_templates_are_watertight_stl() -> None:
    """Every guided engineering template generates a valid watertight STL."""
    assert len(GUIDED_TEMPLATES) == 4
    for spec in GUIDED_TEMPLATES:
        loaded_spec, stl_bytes = generate_template_stl(spec.id)
        assert loaded_spec.id == spec.id
        mesh = trimesh.load(io.BytesIO(stl_bytes), file_type="stl")
        assert isinstance(mesh, trimesh.Trimesh)
        assert mesh.is_watertight, f"Template '{spec.id}' is not watertight!"


def test_vv_templates_and_batch_api_roundtrip(tmp_path) -> None:
    """API endpoints /vv/benchmarks, /templates, /projects/{id}/templates, /batch/execute."""
    settings = AppSettings(data_dir=tmp_path / "data")
    app = create_app(settings)
    with TestClient(app) as client:
        r_vv = client.get("/api/v1/vv/benchmarks")
        assert r_vv.status_code == 200
        assert r_vv.json()["all_passed"] is True

        r_tpls = client.get("/api/v1/templates")
        assert r_tpls.status_code == 200
        assert len(r_tpls.json()) == 4

        pid = client.post("/api/v1/projects", json={"name": "TplProj"}).json()["id"]
        r_inst = client.post(f"/api/v1/projects/{pid}/templates/bolted_plate")
        assert r_inst.status_code == 201, r_inst.text
        inst = r_inst.json()
        assert inst["geometry_id"]
        assert inst["mesh_id"]

        r_batch = client.post(
            "/api/v1/batch/execute",
            json={"tasks": [{"name": "vv_check", "kind": "vv"}]},
        )
        assert r_batch.status_code == 200
        assert r_batch.json()["all_ok"] is True


def test_cli_vv_and_batch_commands(tmp_path, capsys) -> None:
    """CLI commands `topo-logic vv --json` and `topo-logic batch` succeed."""
    rc = cli_main(["vv", "--json"])
    assert rc == 0
    vv_out = json.loads(capsys.readouterr().out)
    assert vv_out["all_passed"] is True

    spec_path = tmp_path / "spec.json"
    out_path = tmp_path / "report.json"
    spec_path.write_text(
        json.dumps({"tasks": [{"name": "vv_batch", "kind": "vv"}]}), encoding="utf-8"
    )
    rc2 = cli_main(["batch", str(spec_path), "--output", str(out_path)])
    assert rc2 == 0
    rep = json.loads(out_path.read_text(encoding="utf-8"))
    assert rep["all_ok"] is True
