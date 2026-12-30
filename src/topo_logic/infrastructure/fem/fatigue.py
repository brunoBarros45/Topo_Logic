"""High-cycle Basquin S-N fatigue analysis with mean-stress corrections & Palmgren-Miner."""

from __future__ import annotations

import io
import math

import numpy as np
from numpy.typing import NDArray

from topo_logic.domain.results import FatigueBlockDamageSummary, FatigueResultSummary
from topo_logic.domain.study import FatigueStudyConfig, MeanStressCorrection

_INFINITE_LIFE = 1e9


def compute_equivalent_amplitude(
    sigma_a: NDArray[np.float64],
    sigma_m: NDArray[np.float64],
    *,
    correction: MeanStressCorrection,
    ultimate_strength: float,
    yield_strength: float,
) -> NDArray[np.float64]:
    """Convert (amplitude, mean) stress cycle to fully reversed equivalent amplitude."""
    sm_pos = np.maximum(sigma_m, 0.0)
    if correction is MeanStressCorrection.NONE:
        return np.asarray(sigma_a, dtype=np.float64)
    if correction is MeanStressCorrection.GOODMAN:
        denom = np.maximum(1.0 - sm_pos / ultimate_strength, 1e-6)
        return np.asarray(sigma_a / denom, dtype=np.float64)
    if correction is MeanStressCorrection.GERBER:
        denom = np.maximum(1.0 - (sm_pos / ultimate_strength) ** 2, 1e-6)
        return np.asarray(sigma_a / denom, dtype=np.float64)
    # SODERBERG
    denom = np.maximum(1.0 - sm_pos / yield_strength, 1e-6)
    return np.asarray(sigma_a / denom, dtype=np.float64)


def basquin_cycles_to_failure(
    sigma_eq: NDArray[np.float64],
    *,
    endurance_limit_eff: float,
    basquin_slope: float,
    knee_cycles: float,
) -> NDArray[np.float64]:
    """Compute S-N cycles to failure N_f with infinite-life endurance cutoff."""
    inv_b = 1.0 / abs(basquin_slope)
    safe_eq = np.maximum(sigma_eq, 1e-12)
    ratio = endurance_limit_eff / safe_eq
    raw_life = np.where(
        sigma_eq > endurance_limit_eff,
        knee_cycles * np.power(np.maximum(ratio, 1e-12), inv_b),
        _INFINITE_LIFE,
    )
    return np.clip(raw_life, 1.0, _INFINITE_LIFE).astype(np.float64)


def compute_high_cycle_fatigue(
    *,
    job_id: str,
    fields_bundle_bytes: bytes,
    yield_strength: float,
    fatigue_endurance_limit: float | None,
    fatigue_basquin_slope: float | None,
    config: FatigueStudyConfig,
    stress_unit: str,
    fields_artifact_key: str,
) -> tuple[FatigueResultSummary, bytes]:
    """Run high-cycle S-N fatigue and Palmgren-Miner cumulative damage across load blocks."""
    su = config.ultimate_strength if config.ultimate_strength is not None else 1.25 * yield_strength
    se_base = (
        config.endurance_limit
        if config.endurance_limit is not None
        else (fatigue_endurance_limit or 0.4 * yield_strength)
    )
    b_slope = (
        config.basquin_slope
        if config.basquin_slope is not None
        else (fatigue_basquin_slope or -0.09)
    )
    se_eff = config.surface_finish_factor * config.fdm_anisotropy_factor * se_base

    with np.load(io.BytesIO(fields_bundle_bytes), allow_pickle=False) as archive:
        # Determine node count from first matching block
        first_key = f"{config.blocks[0].load_case_id}__von_mises"
        if first_key not in archive:
            raise KeyError(f"Von Mises field '{first_key}' not found in FEM results bundle.")
        n_nodes = len(archive[first_key])

        total_damage = np.zeros(n_nodes, dtype=np.float64)
        total_cycles = 0.0
        worst_seq = np.zeros(n_nodes, dtype=np.float64)
        block_summaries: list[FatigueBlockDamageSummary] = []

        for blk in config.blocks:
            vm_key = f"{blk.load_case_id}__von_mises"
            if vm_key not in archive:
                raise KeyError(f"Von Mises field '{vm_key}' not found in FEM results bundle.")
            vm = np.asarray(archive[vm_key], dtype=np.float64) * abs(blk.scale_factor)

            s1_k = f"{blk.load_case_id}__sigma_1"
            s2_k = f"{blk.load_case_id}__sigma_2"
            s3_k = f"{blk.load_case_id}__sigma_3"
            if s1_k in archive and s2_k in archive and s3_k in archive:
                trace = (
                    np.asarray(archive[s1_k], dtype=np.float64)
                    + np.asarray(archive[s2_k], dtype=np.float64)
                    + np.asarray(archive[s3_k], dtype=np.float64)
                )
                sgn = np.where(trace >= 0.0, 1.0, -1.0)
            else:
                sgn = np.ones(n_nodes, dtype=np.float64)

            s1 = sgn * vm
            s2 = blk.load_ratio_r * s1
            s_max = np.maximum(s1, s2)
            s_min = np.minimum(s1, s2)
            sigma_a = 0.5 * (s_max - s_min)
            sigma_m = 0.5 * (s_max + s_min)

            sigma_eq = compute_equivalent_amplitude(
                sigma_a,
                sigma_m,
                correction=config.mean_stress_correction,
                ultimate_strength=su,
                yield_strength=yield_strength,
            )
            nf = basquin_cycles_to_failure(
                sigma_eq,
                endurance_limit_eff=se_eff,
                basquin_slope=b_slope,
                knee_cycles=config.knee_cycles,
            )
            dmg = blk.cycles / nf
            total_damage += dmg
            total_cycles += blk.cycles
            worst_seq = np.maximum(worst_seq, sigma_eq)

            block_summaries.append(
                FatigueBlockDamageSummary(
                    load_case_id=blk.load_case_id,
                    cycles=blk.cycles,
                    load_ratio_r=blk.load_ratio_r,
                    max_damage=float(np.max(dmg)),
                    min_life_cycles=float(np.min(nf)),
                )
            )

    eff_life = np.where(
        total_damage > 1e-12,
        np.clip(total_cycles / np.maximum(total_damage, 1e-12), 1.0, _INFINITE_LIFE),
        _INFINITE_LIFE,
    )
    log10_life = np.log10(np.clip(eff_life, 1.0, _INFINITE_LIFE))
    safety_factor = np.clip(se_eff / np.maximum(worst_seq, 1e-12), 0.0, 99.0)

    min_life = float(np.min(eff_life))
    min_log10 = float(np.min(log10_life))
    min_sf = float(np.min(safety_factor))
    max_dmg = float(np.max(total_damage))
    is_inf = bool(max_dmg < 1.0 and min_life >= _INFINITE_LIFE * 0.99)

    assumptions = (
        f"Basquin S-N slope b={b_slope:.3f}, knee={config.knee_cycles:.0e} cycles.",
        f"Base Se={se_base:.2f} {stress_unit}, surface={config.surface_finish_factor:.2f}, "
        f"FDM={config.fdm_anisotropy_factor:.2f} → Se_eff={se_eff:.2f} {stress_unit}.",
        f"Mean-stress correction: {config.mean_stress_correction.value} "
        f"(Su={su:.2f} {stress_unit}, Sy={yield_strength:.2f} {stress_unit}).",
        "High-cycle elastic regime assumed; notch plasticity & multiaxial phase excluded.",
    )

    buf = io.BytesIO()
    np.savez_compressed(
        buf,
        fatigue_log10_life=np.asarray(log10_life, dtype="<f4"),
        fatigue_safety_factor=np.asarray(safety_factor, dtype="<f4"),
        miner_damage=np.asarray(total_damage, dtype="<f4"),
    )

    summary = FatigueResultSummary(
        job_id=job_id,
        mean_stress_correction=config.mean_stress_correction.value,
        min_life_cycles=min_life,
        min_log10_life=min_log10,
        min_safety_factor=min_sf,
        max_miner_damage=max_dmg,
        is_infinite_life=is_inf,
        effective_endurance_limit=se_eff,
        stress_unit=stress_unit,
        assumptions=assumptions,
        block_damages=tuple(block_summaries),
        fields_artifact_key=fields_artifact_key,
    )
    return summary, buf.getvalue()


def extract_fatigue_field_binary(
    npz_bytes: bytes, field_name: str
) -> tuple[bytes, dict[str, str]]:
    """Extract a packed Float32 nodal fatigue field array."""
    units = {
        "fatigue_log10_life": "log10(cycles)",
        "fatigue_safety_factor": "n_f",
        "miner_damage": "D",
    }
    if field_name not in units:
        raise KeyError(f"Unsupported fatigue field '{field_name}'.")
    with np.load(io.BytesIO(npz_bytes), allow_pickle=False) as archive:
        if field_name not in archive:
            raise KeyError(f"Fatigue field '{field_name}' missing from archive.")
        arr = np.asarray(archive[field_name], dtype="<f4")
    return arr.tobytes(), {
        "X-Array-Shape": str(arr.shape[0]),
        "X-Field-Unit": units[field_name],
        "X-Data-Type": "float32",
    }


def _check_finite(val: float) -> bool:
    return math.isfinite(val)
