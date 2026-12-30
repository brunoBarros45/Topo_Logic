"""Sparse linear elasticity solvers: Direct LU (splu) and PyAMG/Jacobi PCG."""

from __future__ import annotations

import time
from dataclasses import dataclass

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spla
from numpy.typing import NDArray

from topo_logic.domain.exceptions import UnderconstrainedModelError
from topo_logic.domain.study import SolverKind

_DIRECT_DOF_THRESHOLD = 4_500


@dataclass(frozen=True)
class LinearSolveStats:
    """Numerical telemetry collected from a reduced sparse elasticity solve."""

    solver_used: str
    iterations: int
    relative_residual: float
    condition_estimate: float
    solve_time_ms: float


def _build_pcg_preconditioner(k_csr: sp.csr_matrix) -> spla.LinearOperator:
    try:
        import pyamg

        ml = pyamg.smoothed_aggregation_solver(k_csr)
        precond: spla.LinearOperator = ml.aspreconditioner(cycle="V")
        return precond
    except Exception:
        diag = k_csr.diagonal().astype(np.float64)
        safe_diag = np.where(np.abs(diag) > 1e-18, diag, 1.0)
        inv_diag = 1.0 / safe_diag
        n = k_csr.shape[0]
        return spla.LinearOperator(
            shape=(n, n),
            dtype=np.float64,
            matvec=lambda x: inv_diag * x,
        )


def solve_reduced_systems_with_stats(
    k_ff: sp.csc_matrix,
    rhs_list: list[NDArray[np.float64]],
    *,
    solver_kind: SolverKind,
    x0_list: list[NDArray[np.float64]] | None = None,
    rtol: float = 1e-9,
) -> tuple[list[NDArray[np.float64]], LinearSolveStats]:
    """Solve K_ff * u_f = f_f across multiple RHS vectors and return solver telemetry."""
    t0 = time.perf_counter()
    n_free = int(k_ff.shape[0])
    if n_free == 0:
        stats = LinearSolveStats(
            solver_used="trivial_zero_dof",
            iterations=0,
            relative_residual=0.0,
            condition_estimate=1.0,
            solve_time_ms=0.0,
        )
        return [np.empty(0, dtype=np.float64) for _ in rhs_list], stats

    diag = k_ff.diagonal()
    if np.any(diag <= 0.0) or not bool(np.all(np.isfinite(diag))):
        raise UnderconstrainedModelError(
            "Reduced stiffness matrix has non-positive diagonal pivots (rigid-body mode or "
            "disconnected component)."
        )
    min_diag = float(np.min(diag))
    max_diag = float(np.max(diag))
    cond_est = float(max_diag / max(min_diag, 1e-30))

    effective_kind = solver_kind
    if effective_kind is SolverKind.AUTO:
        effective_kind = (
            SolverKind.DIRECT if n_free < _DIRECT_DOF_THRESHOLD else SolverKind.PCG_AMG
        )

    solutions: list[NDArray[np.float64]] = []
    total_iters = 0
    solver_used = "direct_splu" if effective_kind is SolverKind.DIRECT else "pcg_pyamg"

    if effective_kind is SolverKind.DIRECT:
        try:
            factor = spla.splu(k_ff.tocsc())
        except RuntimeError as exc:
            raise UnderconstrainedModelError(
                f"Direct sparse factorization failed (singular stiffness matrix): {exc}"
            ) from exc

        for rhs in rhs_list:
            sol = np.asarray(factor.solve(rhs), dtype=np.float64)
            if not bool(np.all(np.isfinite(sol))):
                raise UnderconstrainedModelError(
                    "Direct sparse solve produced non-finite displacements."
                )
            solutions.append(sol)
        total_iters = 1
    else:
        # PCG with Algebraic Multigrid (PyAMG) or Jacobi fallback
        k_csr = k_ff.tocsr()
        precond = _build_pcg_preconditioner(k_csr)
        direct_factor: spla.SuperLU | None = None
        used_fallback = False
        for idx, rhs in enumerate(rhs_list):
            if float(np.linalg.norm(rhs)) == 0.0:
                solutions.append(np.zeros(n_free, dtype=np.float64))
                continue
            x0 = None if x0_list is None else x0_list[idx]
            iter_count = 0

            def _count_iter(_xk: NDArray[np.float64]) -> None:
                nonlocal iter_count
                iter_count += 1

            sol, info = spla.cg(
                k_csr,
                rhs,
                x0=x0,
                rtol=rtol,
                atol=0.0,
                maxiter=5000,
                M=precond,
                callback=_count_iter,
            )
            total_iters += iter_count
            if info != 0 or not bool(np.all(np.isfinite(sol))):
                used_fallback = True
                try:
                    if direct_factor is None:
                        direct_factor = spla.splu(k_ff.tocsc())
                    sol = np.asarray(direct_factor.solve(rhs), dtype=np.float64)
                    if not bool(np.all(np.isfinite(sol))):
                        raise UnderconstrainedModelError(
                            "Direct fallback produced non-finite displacements."
                        )
                except RuntimeError as exc:
                    raise UnderconstrainedModelError(
                        f"PCG failed (info={info}) and direct LU fallback failed: {exc}"
                    ) from exc
            solutions.append(np.asarray(sol, dtype=np.float64))
        if used_fallback:
            solver_used = "pcg_fallback_splu"

    worst_rel_res = 0.0
    for sol, rhs in zip(solutions, rhs_list, strict=True):
        rhs_norm = float(np.linalg.norm(rhs))
        if rhs_norm > 0.0:
            res_norm = float(np.linalg.norm(k_ff @ sol - rhs))
            worst_rel_res = max(worst_rel_res, res_norm / rhs_norm)

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    stats = LinearSolveStats(
        solver_used=solver_used,
        iterations=total_iters,
        relative_residual=worst_rel_res,
        condition_estimate=cond_est,
        solve_time_ms=round(elapsed_ms, 2),
    )
    return solutions, stats


def solve_reduced_systems(
    k_ff: sp.csc_matrix,
    rhs_list: list[NDArray[np.float64]],
    *,
    solver_kind: SolverKind,
    x0_list: list[NDArray[np.float64]] | None = None,
    rtol: float = 1e-9,
) -> list[NDArray[np.float64]]:
    """Solve K_ff * u_f = f_f across multiple load-case RHS vectors."""
    solutions, _ = solve_reduced_systems_with_stats(
        k_ff,
        rhs_list,
        solver_kind=solver_kind,
        x0_list=x0_list,
        rtol=rtol,
    )
    return solutions
