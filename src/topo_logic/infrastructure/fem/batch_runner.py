"""Reproducible zero-AI batch execution runner for scripted engineering studies."""

from __future__ import annotations

from typing import Any

from topo_logic.infrastructure.fem.vv_benchmarks import run_vv_benchmark_suite


def execute_batch_spec(spec: dict[str, Any]) -> dict[str, Any]:
    """Execute a list of reproducible scripted tasks (vv / echo) from a JSON spec."""
    tasks = spec.get("tasks", [])
    results: list[dict[str, Any]] = []
    for idx, task in enumerate(tasks):
        kind = str(task.get("kind", "vv")).lower()
        name = str(task.get("name", f"task_{idx + 1}"))
        if kind == "vv":
            report = run_vv_benchmark_suite()
            results.append(
                {
                    "name": name,
                    "kind": "vv",
                    "status": "passed" if report.all_passed else "failed",
                    "summary": {
                        "passed_count": report.passed_count,
                        "total_count": report.total_count,
                    },
                    "report": report.to_dict(),
                }
            )
        else:
            results.append(
                {
                    "name": name,
                    "kind": kind,
                    "status": "skipped",
                    "summary": {"reason": f"Unsupported batch task kind '{kind}'."},
                }
            )

    all_ok = all(r["status"] != "failed" for r in results)
    return {
        "schema_version": "1.0",
        "all_ok": all_ok,
        "task_count": len(results),
        "results": results,
    }
