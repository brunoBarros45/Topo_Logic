"""Phase 4.6.7 verification: Basquin S-N fatigue, mean-stress rules, Miner sum, and API."""

from __future__ import annotations

import io
import math

import numpy as np
import trimesh
from fastapi.testclient import TestClient

from topo_logic.domain.study import FatigueLoadBlock, FatigueStudyConfig, MeanStressCorrection
from topo_logic.infrastructure.config import AppSettings
from topo_logic.infrastructure.fem.fatigue import (
    basquin_cycles_to_failure,
    compute_equivalent_amplitude,
    compute_high_cycle_fatigue,
    extract_fatigue_field_binary,
)
from topo_logic.interfaces.api.app import create_app


def _make_bundle(vm_vals: list[float], trace_sign: float = 1.0) -> bytes:
    vm = np.asarray(vm_vals, dtype="<f4")
    s1 = np.asarray([trace_sign * v for v in vm_vals], dtype="<f4")
    s2 = np.zeros_like(vm)
    s3 = np.zeros_like(vm)
    buf = io.BytesIO()
    np.savez_compressed(
        buf,
        lc1__von_mises=vm,
        lc1__sigma_1=s1,
        lc1__sigma_2=s2,
        lc1__sigma_3=s3,
    )
    return buf.getvalue()


def test_mean_stress_corrections_ordering_under_tension() -> None:
    """Under tensile mean stress, Soderberg >= Goodman >= Gerber >= None."""
    sa = np.array([100.0])
    sm = np.array([80.0])
    kw = {"ultimate_strength": 500.0, "yield_strength": 300.0}
    s_none = compute_equivalent_amplitude(sa, sm, correction=MeanStressCorrection.NONE, **kw)[0]
    s_gerb = compute_equivalent_amplitude(sa, sm, correction=MeanStressCorrection.GERBER, **kw)[0]
    s_good = compute_equivalent_amplitude(sa, sm, correction=MeanStressCorrection.GOODMAN, **kw)[0]
    s_sode = compute_equivalent_amplitude(
        sa, sm, correction=MeanStressCorrection.SODERBERG, **kw
    )[0]
    assert s_sode > s_good > s_gerb > s_none


def test_basquin_infinite_life_and_exact_slope() -> None:
    """Basquin equation hits knee_cycles at Se and infinite life below Se."""
    se = 100.0
    nf_below = basquin_cycles_to_failure(
        np.array([80.0]), endurance_limit_eff=se, basquin_slope=-0.1, knee_cycles=1e6
    )[0]
    assert nf_below == 1e9

    nf_2x = basquin_cycles_to_failure(
        np.array([200.0]), endurance_limit_eff=se, basquin_slope=-0.1, knee_cycles=1e6
    )[0]
    expected = 1e6 * (0.5 ** (1.0 / 0.1))
    assert math.isclose(nf_2x, expected, rel_tol=1e-6)


def test_palmgren_miner_multi_block_damage_sum() -> None:
    """Multi-block spectrum sums D_k = n_k / N_f,k linearly."""
    bundle = _make_bundle([200.0, 50.0])
    cfg = FatigueStudyConfig(
        blocks=(
            FatigueLoadBlock(load_case_id="lc1", cycles=500.0, load_ratio_r=-1.0, scale_factor=1.0),
            FatigueLoadBlock(load_case_id="lc1", cycles=250.0, load_ratio_r=-1.0, scale_factor=1.0),
        ),
        mean_stress_correction=MeanStressCorrection.NONE,
        endurance_limit=100.0,
        basquin_slope=-0.1,
        knee_cycles=1e6,
    )
    summary, npz = compute_high_cycle_fatigue(
        job_id="j1",
        fields_bundle_bytes=bundle,
        yield_strength=300.0,
        fatigue_endurance_limit=100.0,
        fatigue_basquin_slope=-0.1,
        config=cfg,
        stress_unit="MPa",
        fields_artifact_key="fatigue/j1.npz",
    )
    expected_nf = 1e6 * (0.5 ** 10.0)
    expected_d = 750.0 / expected_nf
    assert math.isclose(summary.max_miner_damage, expected_d, rel_tol=1e-5)
    assert math.isclose(summary.min_safety_factor, 0.5, rel_tol=1e-5)
    raw, hdrs = extract_fatigue_field_binary(npz, "fatigue_log10_life")
    assert len(raw) == 2 * 4
    assert hdrs["X-Field-Unit"] == "log10(cycles)"


def test_fatigue_api_roundtrip(tmp_path) -> None:
    """End-to-end POST /jobs/{id}/fatigue and GET /fatigue/{key}/field/..."""
    settings = AppSettings(data_dir=tmp_path / "data")
    app = create_app(settings)
    with TestClient(app) as client:
        pid = client.post("/api/v1/projects", json={"name": "FatProj"}).json()["id"]
        box = trimesh.creation.box(extents=(20.0, 10.0, 10.0))
        box.apply_translation((10.0, 5.0, 5.0))
        buf = io.BytesIO()
        box.export(buf, file_type="stl")
        gid = client.post(
            f"/api/v1/projects/{pid}/geometries/upload",
            files={"file": ("bar.stl", buf.getvalue(), "application/octet-stream")},
            data={"unit_system": "mm_N_MPa", "axis_convention": "Z_up"},
        ).json()["id"]
        mid = client.post(
            f"/api/v1/projects/{pid}/meshes",
            json={"geometry_id": gid, "element_type": "H8", "target_element_size": 5.0},
        ).json()["id"]
        r_job = client.post(
            f"/api/v1/projects/{pid}/studies/fem",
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
                            {"kind": "force", "region_id": "tip", "force_vector": [2000, 0, 0]}
                        ],
                    }
                ],
            },
        )
        assert r_job.status_code == 202
        jid = r_job.json()["id"]

        # Wait for local worker to finish
        import time

        for _ in range(50):
            st = client.get(f"/api/v1/jobs/{jid}").json()["status"]
            if st == "completed":
                break
            time.sleep(0.05)

        r_fat = client.post(
            f"/api/v1/jobs/{jid}/fatigue",
            json={
                "blocks": [
                    {
                        "load_case_id": "lc1",
                        "cycles": 100000,
                        "load_ratio_r": 0.0,
                        "scale_factor": 1.0,
                    }
                ],
                "mean_stress_correction": "goodman",
                "surface_finish_factor": 0.9,
                "fdm_anisotropy_factor": 0.85,
            },
        )
        assert r_fat.status_code == 200, r_fat.text
        fdata = r_fat.json()
        assert len(fdata["assumptions"]) >= 3

        r_bin = client.get(
            f"/api/v1/fatigue/{fdata['fields_artifact_key']}/field/fatigue_log10_life"
        )
        assert r_bin.status_code == 200
        assert r_bin.headers["x-field-unit"] == "log10(cycles)"
