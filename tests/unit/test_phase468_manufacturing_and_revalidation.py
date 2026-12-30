"""Phase 4.6.8 verification: TopOpt manufacturing filters & mandatory re-validation gate."""

from __future__ import annotations

import io
import time

import numpy as np
import trimesh
from fastapi.testclient import TestClient

from topo_logic.domain.study import BandAxis
from topo_logic.infrastructure.config import AppSettings
from topo_logic.infrastructure.topopt.manufacturing import (
    apply_draw_direction_filter,
    apply_overhang_filter,
    apply_symmetry_planes,
    effective_min_thickness_radius,
)
from topo_logic.interfaces.api.app import create_app


def _full_grid_ijk(nx: int, ny: int, nz: int) -> np.ndarray:
    pts = [(i, j, k) for i in range(nx) for j in range(ny) for k in range(nz)]
    return np.asarray(pts, dtype=np.int32)


def test_symmetry_filter_exact_mirror_invariance() -> None:
    """Symmetry plane filter enforces zero asymmetry across requested axes."""
    shape = (4, 4, 4)
    ijk = _full_grid_ijk(*shape)
    rng = np.random.default_rng(42)
    rho = rng.uniform(0.1, 1.0, size=len(ijk))
    sym = apply_symmetry_planes(rho, shape, ijk, (BandAxis.X, BandAxis.Y))
    g = sym.reshape(shape)
    assert np.allclose(g, np.flip(g, axis=0), atol=1e-12)
    assert np.allclose(g, np.flip(g, axis=1), atol=1e-12)


def test_overhang_filter_blocks_floating_material() -> None:
    """45-degree overhang filter zeros floating voxels with no support below."""
    shape = (5, 5, 4)
    ijk = _full_grid_ijk(*shape)
    g = np.zeros(shape, dtype=np.float64)
    g[2, 2, 0] = 1.0  # base support at center
    g[2, 2, 1] = 1.0  # supported directly above
    g[0, 0, 2] = 1.0  # floating far corner -> must become 0
    g[3, 3, 2] = 1.0  # within 45-deg cone from (2,2,1) -> stays 1
    out = apply_overhang_filter(
        g.ravel(), shape, ijk, build_axis=BandAxis.Z, build_direction_sign=1
    ).reshape(shape)
    assert out[2, 2, 0] == 1.0
    assert out[2, 2, 1] == 1.0
    assert out[0, 0, 2] == 0.0
    assert out[3, 3, 2] == 1.0


def test_draw_direction_filter_monotonic_and_min_thickness() -> None:
    """Draw-direction filter ensures non-increasing density along +Z."""
    shape = (2, 2, 5)
    ijk = _full_grid_ijk(*shape)
    g = np.zeros(shape, dtype=np.float64)
    g[:, :, 0] = 1.0
    g[:, :, 1] = 0.2
    g[:, :, 2] = 0.9  # undercut -> must be clamped to 0.2
    g[:, :, 3] = 0.5  # clamped to 0.2
    out = apply_draw_direction_filter(
        g.ravel(), shape, ijk, draw_axis=BandAxis.Z, draw_direction_sign=1
    ).reshape(shape)
    for z in range(1, 5):
        assert np.all(out[:, :, z] <= out[:, :, z - 1] + 1e-12)
    assert effective_min_thickness_radius(1.5, 3.0, 2.0) == 6.0


def test_topopt_manufacturing_and_revalidation_api_gate(tmp_path) -> None:
    """TopOpt returns pending revalidation + P-norm/peak, then gate updates status."""
    settings = AppSettings(data_dir=tmp_path / "data")
    app = create_app(settings)
    with TestClient(app) as client:
        pid = client.post("/api/v1/projects", json={"name": "MfgProj"}).json()["id"]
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
        r_job = client.post(
            f"/api/v1/projects/{pid}/studies/topopt",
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
                            {"kind": "force", "region_id": "tip", "force_vector": [0, 0, -50]}
                        ],
                    }
                ],
                "target_volume_fraction": 0.6,
                "max_iterations": 5,
                "manufacturing_constraints": {
                    "symmetry_planes": ["Y"],
                    "overhang_enabled": True,
                    "build_axis": "Z",
                    "build_direction_sign": 1,
                },
            },
        )
        assert r_job.status_code == 202, r_job.text
        jid = r_job.json()["id"]
        for _ in range(80):
            st = client.get(f"/api/v1/jobs/{jid}").json()["status"]
            if st in ("completed", "failed"):
                break
            time.sleep(0.05)

        r_sum = client.get(f"/api/v1/jobs/{jid}/topopt-summary")
        assert r_sum.status_code == 200, r_sum.text
        sdata = r_sum.json()
        assert sdata["revalidation_status"] == "pending"
        assert sdata["true_peak_von_mises"] is not None

        r_rev = client.post(
            f"/api/v1/jobs/{jid}/topopt-revalidate?allowable_stress=500.0"
        )
        assert r_rev.status_code == 200, r_rev.text
        assert r_rev.json()["status"] == "verified"

        r_sum2 = client.get(f"/api/v1/jobs/{jid}/topopt-summary").json()
        assert r_sum2["revalidation_status"] == "verified"
