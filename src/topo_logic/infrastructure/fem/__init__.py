"""3D linear static FEM engine infrastructure package."""

from __future__ import annotations

from topo_logic.infrastructure.fem.fatigue import (
    compute_high_cycle_fatigue,
    extract_fatigue_field_binary,
)
from topo_logic.infrastructure.fem.modal_buckling import (
    assemble_geometric_stiffness,
    assemble_mass_matrix,
    extract_mode_shape_binary,
    solve_linear_buckling,
    solve_modal_analysis,
)
from topo_logic.infrastructure.fem.parametric import (
    compute_pareto_front,
    run_parametric_sweep,
)
from topo_logic.infrastructure.fem.postprocess import extract_binary_field
from topo_logic.infrastructure.fem.static_fem_solver import StaticFemSolver

__all__ = [
    "StaticFemSolver",
    "assemble_geometric_stiffness",
    "assemble_mass_matrix",
    "compute_high_cycle_fatigue",
    "compute_pareto_front",
    "extract_binary_field",
    "extract_fatigue_field_binary",
    "extract_mode_shape_binary",
    "run_parametric_sweep",
    "solve_linear_buckling",
    "solve_modal_analysis",
]
