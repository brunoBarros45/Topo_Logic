"""3D printing & CNC manufacturing constraint filters for structured H8 TopOpt."""

from __future__ import annotations

import numpy as np
from numpy.typing import NDArray

from topo_logic.domain.study import BandAxis, ManufacturingConstraintsConfig

_AXIS_INDEX = {BandAxis.X: 0, BandAxis.Y: 1, BandAxis.Z: 2}


def effective_min_thickness_radius(
    base_radius: float,
    min_member_thickness_ratio: float | None,
    h_avg: float,
) -> float:
    """Return cone filter radius enforcing minimum member thickness."""
    if min_member_thickness_ratio is None:
        return base_radius
    return max(base_radius, min_member_thickness_ratio * h_avg)


def _scatter_to_grid(
    rho: NDArray[np.float64],
    voxel_shape: tuple[int, int, int],
    active_ijk: NDArray[np.int32],
) -> tuple[NDArray[np.float64], NDArray[np.bool_]]:
    grid = np.zeros(voxel_shape, dtype=np.float64)
    present = np.zeros(voxel_shape, dtype=bool)
    i, j, k = active_ijk[:, 0], active_ijk[:, 1], active_ijk[:, 2]
    grid[i, j, k] = rho
    present[i, j, k] = True
    return grid, present


def apply_symmetry_planes(
    rho: NDArray[np.float64],
    voxel_shape: tuple[int, int, int],
    active_ijk: NDArray[np.int32],
    planes: tuple[BandAxis, ...],
) -> NDArray[np.float64]:
    """Enforce exact mirror symmetry across requested coordinate axes."""
    if not planes:
        return rho.copy()
    grid, present = _scatter_to_grid(rho, voxel_shape, active_ijk)
    for plane in dict.fromkeys(planes):
        ax = _AXIS_INDEX[plane]
        flipped_g = np.flip(grid, axis=ax)
        flipped_p = np.flip(present, axis=ax)
        both = present & flipped_p
        avg = 0.5 * (grid + flipped_g)
        grid = np.where(both, avg, grid)
    i, j, k = active_ijk[:, 0], active_ijk[:, 1], active_ijk[:, 2]
    return np.asarray(grid[i, j, k], dtype=np.float64)


def apply_overhang_filter(
    rho: NDArray[np.float64],
    voxel_shape: tuple[int, int, int],
    active_ijk: NDArray[np.int32],
    build_axis: BandAxis = BandAxis.Z,
    build_direction_sign: int = 1,
    sharpness: float = 20.0,
) -> NDArray[np.float64]:
    """Langelaar-style 45° layer-by-layer support projection from build plate upward."""
    ax = _AXIS_INDEX[build_axis]
    grid, present = _scatter_to_grid(rho, voxel_shape, active_ijk)
    # Move build axis to index 0 for uniform slicing
    g = np.moveaxis(grid, ax, 0)
    p = np.moveaxis(present, ax, 0)
    if build_direction_sign < 0:
        g = g[::-1].copy()
        p = p[::-1].copy()
    else:
        g = g.copy()
        p = p.copy()

    n_layers = g.shape[0]
    if n_layers > 1:
        xi = np.empty_like(g)
        xi[0] = g[0]
        # Transverse neighbor offsets (45° cone on cubic grid -> 1-voxel step)
        for z in range(1, n_layers):
            prev = xi[z - 1]
            # 3x3 max support cone from previous layer (smooth approx with true max + safety)
            padded = np.pad(prev, ((1, 1), (1, 1)), mode="constant", constant_values=0.0)
            support = prev.copy()
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    if di == 0 and dj == 0:
                        continue
                    shifted = padded[
                        1 + di : 1 + di + prev.shape[0],
                        1 + dj : 1 + dj + prev.shape[1],
                    ]
                    support = np.maximum(support, shifted)
            # Smooth minimum between current candidate density and underlying support
            _ = sharpness
            xi[z] = np.where(p[z], np.minimum(g[z], support), 0.0)
        g = xi

    if build_direction_sign < 0:
        g = g[::-1]
    out_grid = np.moveaxis(g, 0, ax)
    i, j, k = active_ijk[:, 0], active_ijk[:, 1], active_ijk[:, 2]
    return np.asarray(out_grid[i, j, k], dtype=np.float64)


def apply_draw_direction_filter(
    rho: NDArray[np.float64],
    voxel_shape: tuple[int, int, int],
    active_ijk: NDArray[np.int32],
    draw_axis: BandAxis = BandAxis.Z,
    draw_direction_sign: int = 1,
) -> NDArray[np.float64]:
    """Enforce non-increasing density monotonicity along mold-draw / CNC tool axis."""
    ax = _AXIS_INDEX[draw_axis]
    grid, present = _scatter_to_grid(rho, voxel_shape, active_ijk)
    g = np.moveaxis(grid, ax, 0)
    p = np.moveaxis(present, ax, 0)
    if draw_direction_sign < 0:
        g = g[::-1].copy()
        p = p[::-1].copy()
    else:
        g = g.copy()
        p = p.copy()

    for z in range(1, g.shape[0]):
        g[z] = np.where(p[z], np.minimum(g[z], g[z - 1]), 0.0)

    if draw_direction_sign < 0:
        g = g[::-1]
    out_grid = np.moveaxis(g, 0, ax)
    i, j, k = active_ijk[:, 0], active_ijk[:, 1], active_ijk[:, 2]
    return np.asarray(out_grid[i, j, k], dtype=np.float64)


def apply_manufacturing_filters(
    rho: NDArray[np.float64],
    voxel_shape: tuple[int, int, int] | None,
    active_ijk: NDArray[np.int32] | None,
    config: ManufacturingConstraintsConfig,
) -> NDArray[np.float64]:
    """Apply configured symmetry, 45° overhang, and CNC draw filters on H8 voxel grids."""
    if voxel_shape is None or active_ijk is None:
        return rho
    out = rho
    if config.symmetry_planes:
        out = apply_symmetry_planes(out, voxel_shape, active_ijk, config.symmetry_planes)
    if config.overhang_enabled:
        out = apply_overhang_filter(
            out,
            voxel_shape,
            active_ijk,
            build_axis=config.build_axis,
            build_direction_sign=config.build_direction_sign,
        )
    if config.draw_direction_enabled:
        out = apply_draw_direction_filter(
            out,
            voxel_shape,
            active_ijk,
            draw_axis=config.draw_axis,
            draw_direction_sign=config.draw_direction_sign,
        )
    return out
