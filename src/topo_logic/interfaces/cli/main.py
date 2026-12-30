"""CLI entrypoint (`topo-logic info`, `topo-logic serve`)."""

from __future__ import annotations

import argparse
import json
import shutil
from collections.abc import Sequence
from pathlib import Path

import uvicorn

from topo_logic import __version__
from topo_logic.infrastructure.config import AppSettings
from topo_logic.infrastructure.mesh import (
    CompositeGeometryImporter,
    GmshStepImporter,
    TrimeshSurfaceImporter,
)
from topo_logic.interfaces.api.app import create_app


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="topo-logic",
        description="Topo_Logic — Open-source 3D FEM & Topology Optimization CLI",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("info", help="Show version, active adapters, and supported formats.")

    serve_parser = subparsers.add_parser("serve", help="Start the Topo_Logic FastAPI server.")
    serve_parser.add_argument("--host", default=None, help="Bind host (default: 127.0.0.1).")
    serve_parser.add_argument("--port", type=int, default=None, help="Bind port (default: 8000).")
    serve_parser.add_argument(
        "--data-dir",
        type=Path,
        default=None,
        help="Local runtime data directory for SQLite DB and artifacts.",
    )
    serve_parser.add_argument(
        "--persist-data",
        action="store_true",
        default=False,
        help="Keep previous SQLite DB and artifacts on startup instead of starting clean.",
    )

    vv_parser = subparsers.add_parser(
        "vv", help="Run formal Verification & Validation analytical benchmark suite."
    )
    vv_parser.add_argument(
        "--json", action="store_true", default=False, help="Emit JSON V&V report."
    )

    batch_parser = subparsers.add_parser(
        "batch", help="Execute a reproducible JSON batch study specification."
    )
    batch_parser.add_argument("spec_path", type=Path, help="Path to JSON batch spec.")
    batch_parser.add_argument(
        "--output", type=Path, default=None, help="Optional path to write JSON report."
    )
    return parser


def clear_runtime_data_dir(settings: AppSettings) -> None:
    """Remove persisted SQLite database files and artifacts so each serve starts clean."""
    for db_file in (
        settings.db_path,
        settings.data_dir / "topo_logic.db-wal",
        settings.data_dir / "topo_logic.db-shm",
    ):
        db_file.unlink(missing_ok=True)
    if settings.artifacts_dir.exists():
        shutil.rmtree(settings.artifacts_dir, ignore_errors=True)


def _cmd_info(settings: AppSettings) -> int:
    importer = CompositeGeometryImporter([TrimeshSurfaceImporter(), GmshStepImporter()])
    formats = ", ".join(fmt.value.upper() for fmt in sorted(importer.supported_formats()))
    print(f"Topo_Logic {__version__}")
    print("Execution Mode : local_first (SQLite + LocalFS + Local Workers)")
    print(f"Data Directory : {settings.data_dir}")
    print(f"Formats        : {formats}")
    print(f"Default Server : http://{settings.host}:{settings.port}")
    return 0


def _cmd_serve(settings: AppSettings, persist_data: bool = False) -> int:
    if not persist_data:
        clear_runtime_data_dir(settings)
    app = create_app(settings)
    uvicorn.run(app, host=settings.host, port=settings.port)
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    settings = AppSettings()

    if args.command == "info":
        return _cmd_info(settings)

    if args.command == "serve":
        overrides: dict[str, object] = {}
        if args.host is not None:
            overrides["host"] = args.host
        if args.port is not None:
            overrides["port"] = args.port
        if args.data_dir is not None:
            overrides["data_dir"] = args.data_dir
        updated_settings = settings.model_copy(update=overrides) if overrides else settings
        return _cmd_serve(updated_settings, persist_data=bool(args.persist_data))

    if args.command == "vv":
        from topo_logic.infrastructure.fem.vv_benchmarks import run_vv_benchmark_suite

        report = run_vv_benchmark_suite()
        if args.json:
            print(json.dumps(report.to_dict(), indent=2))
        else:
            print(
                f"Topo_Logic V&V Suite: {report.passed_count}/{report.total_count} passed"
            )
            for c in report.cases:
                mark = "PASS" if c.passed else "FAIL"
                print(
                    f"  [{mark}] {c.id}: err={c.relative_error_pct:.3f}% "
                    f"(tol={c.tolerance_pct:.2f}%)"
                )
        return 0 if report.all_passed else 1

    if args.command == "batch":
        from topo_logic.infrastructure.fem.batch_runner import execute_batch_spec

        spec_data = json.loads(args.spec_path.read_text(encoding="utf-8"))
        out = execute_batch_spec(spec_data)
        rendered = json.dumps(out, indent=2)
        if args.output is not None:
            args.output.write_text(rendered, encoding="utf-8")
        else:
            print(rendered)
        return 0 if out["all_ok"] else 1

    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
