"""Phase 4.6.9 verification: Pareto dominance, Tornado sensitivities, and sweep API."""

from __future__ import annotations

import io
import math

import trimesh
from fastapi.testclient import TestClient

from topo_logic.domain.results import ParametricSampleResult
from topo_logic.infrastructure.config import AppSettings
from topo_logic.infrastructure.fem.parametric import compute_pareto_front
from topo_logic.interfaces.api.app import create_app


def test_pareto_frontier_exact_dominance() -> None:
    """Only non-dominated alternatives are flagged is_pareto_optimal=True."""
    samples = [
        ParametricSampleResult("a", "A", (), 10.0, 1.0, 0.1, 50.0, 2.0, 1.0),
        ParametricSampleResult("b", "B", (), 5.0, 2.0, 0.2, 80.0, 1.5, 0.5),
        # Strictly dominated by A on every objective:
        ParametricSampleResult("c", "C", (), 12.0, 1.5, 0.15, 60.0, 1.8, 1.2),
    ]
    ranked = compute_pareto_front(samples)
    by_id = {s.sample_id: s.is_pareto_optimal for s in ranked}
    assert by_id == {"a": True, "b": True, "c": False}


def test_parametric_sweep_api_tornado_and_pareto(tmp_path) -> None:
    """POST /studies/parametric-sweep returns ranked Tornado items and Pareto front."""
    settings = AppSettings(data_dir=tmp_path / "data")
    app = create_app(settings)
    with TestClient(app) as client:
        pid = client.post("/api/v1/projects", json={"name": "SweepProj"}).json()["id"]
        box = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
        box.apply_translation((10.0, 5.0, 5.0))
        buf = io.BytesIO()
        box.export(buf, file_type="stl")
        gid = client.post(
            f"/api/v1/projects/{pid}/geometries/upload",
            files={"file": ("blk.stl", buf.getvalue(), "application/octet-stream")},
            data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up"},
        ).json()["id"]
        mid = client.post(
            f"/api/v1/projects/{pid}/meshes",
            json={"geometry_id": gid, "element_type": "H8", "target_element_size": 5.0},
        ).json()["id"]
        r = client.post(
            f"/api/v1/projects/{pid}/studies/parametric-sweep",
            json={
                "geometry_id": gid,
                "mesh_id": mid,
                "unit_system": "mm_N_MPa",
                "material": {"preset_id": "aluminum_6061_t6"},
                "regions": [
                    {
                        "id": "fix",
                        "name": "Fix",
                        "selector": {
                            "kind": "plane",
                            "point": [0, 5, 5],
                            "normal": [-1, 0, 0],
                            "tolerance": 0.5,
                        },
                    },
                    {
                        "id": "tip",
                        "name": "Tip",
                        "selector": {
                            "kind": "plane",
                            "point": [20, 5, 5],
                            "normal": [1, 0, 0],
                            "tolerance": 0.5,
                        },
                    },
                ],
                "supports": [{"region_id": "fix", "support_type": "fixed"}],
                "load_cases": [
                    {
                        "id": "lc1",
                        "name": "LC1",
                        "loads": [
                            {"kind": "force", "region_id": "tip", "force_vector": [0, 0, -100]}
                        ],
                    }
                ],
                "infill_values": [0.5, 1.0],
                "load_scales": [1.0, 2.0],
                "output_metric": "max_von_mises",
            },
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert len(data["samples"]) == 4
        assert len(data["pareto_front_ids"]) >= 1
        swings = [t["swing_abs"] for t in data["tornado_items"]]
        assert swings == sorted(swings, reverse=True)
        # Doubling load doubles max Von Mises for same infill
        s_1x = next(
            s
            for s in data["samples"]
            if s["parameters"]["infill_ratio"] == 1.0 and s["parameters"]["load_scale"] == 1.0
        )
        s_2x = next(
            s
            for s in data["samples"]
            if s["parameters"]["infill_ratio"] == 1.0 and s["parameters"]["load_scale"] == 2.0
        )
        assert math.isclose(s_2x["max_von_mises"], 2.0 * s_1x["max_von_mises"], rel_tol=1e-4)
        assert s_1x["estimated_cost_usd"] is not None
