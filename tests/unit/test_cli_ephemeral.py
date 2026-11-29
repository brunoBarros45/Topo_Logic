"""Unit tests for clean-slate runtime data clearing on CLI serve startup."""

from __future__ import annotations

from pathlib import Path

from topo_logic.infrastructure.config import AppSettings
from topo_logic.interfaces.cli.main import _build_parser, clear_runtime_data_dir


def test_clear_runtime_data_dir_removes_db_and_artifacts_keeps_other_files(tmp_path: Path) -> None:
    data_dir = tmp_path / "runtime"
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "topo_logic.db").write_bytes(b"sqlite")
    (data_dir / "topo_logic.db-wal").write_bytes(b"wal")
    (data_dir / "topo_logic.db-shm").write_bytes(b"shm")
    artifacts = data_dir / "artifacts" / "proj-1"
    artifacts.mkdir(parents=True, exist_ok=True)
    (artifacts / "result.vtp").write_bytes(b"vtk")
    keep_file = data_dir / "user_notes.txt"
    keep_file.write_text("keep me", encoding="utf-8")

    settings = AppSettings(data_dir=data_dir)
    clear_runtime_data_dir(settings)

    assert not (data_dir / "topo_logic.db").exists()
    assert not (data_dir / "topo_logic.db-wal").exists()
    assert not (data_dir / "topo_logic.db-shm").exists()
    assert not (data_dir / "artifacts").exists()
    assert keep_file.exists()


def test_clear_runtime_data_dir_is_safe_when_missing(tmp_path: Path) -> None:
    settings = AppSettings(data_dir=tmp_path / "nonexistent")
    clear_runtime_data_dir(settings)


def test_serve_parser_persist_data_flag_defaults_false() -> None:
    parser = _build_parser()
    args_default = parser.parse_args(["serve"])
    assert args_default.persist_data is False

    args_persist = parser.parse_args(["serve", "--persist-data"])
    assert args_persist.persist_data is True
