"""Formal Verification & Validation (V&V) analytical benchmark suite tests."""

from __future__ import annotations

from topo_logic.infrastructure.fem.vv_benchmarks import run_vv_benchmark_suite


def test_formal_vv_benchmark_suite_passes_all() -> None:
    """All formal analytical V&V benchmarks pass within documented tolerances."""
    report = run_vv_benchmark_suite()
    failed = [c for c in report.cases if not c.passed]
    assert report.all_passed, f"Failed V&V cases: {failed}"
    assert report.total_count >= 8
    badge_statuses = {b.status for b in report.badges}
    assert "verified" in badge_statuses
    assert "experimental" in badge_statuses
