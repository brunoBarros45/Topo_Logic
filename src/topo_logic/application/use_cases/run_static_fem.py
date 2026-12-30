"""Use case for executing multi-loadcase 3D linear static FEM studies."""

from __future__ import annotations

import json
from typing import Any

from topo_logic.application.ports.execution import CancellationToken, JobQueuePort
from topo_logic.application.ports.persistence import (
    ArtifactStoragePort,
    GeometryRepositoryPort,
    MeshRepositoryPort,
    ProjectRepositoryPort,
)
from topo_logic.application.ports.simulation import FemSolverPort
from topo_logic.application.use_cases.manage_jobs import JobService
from topo_logic.domain.exceptions import (
    DomainValidationError,
    InvalidJobTransitionError,
    JobCancelledError,
    ResourceNotFoundError,
)
from topo_logic.domain.jobs import JobRecord, JobStatus
from topo_logic.domain.results import (
    EquilibriumCheck,
    EquilibriumStatus,
    FemResultSummary,
    FieldStats,
    LoadCaseFemSummary,
    LoadCaseReactionsReport,
    PreFlightReport,
    ReactionSetSummary,
    SolverTelemetry,
    StaticEquilibriumReport,
    SupportReactionSummary,
)
from topo_logic.domain.study import FemStudyConfig, StudyType


class RunStaticFemUseCase:
    """Schedules and executes multi-loadcase 3D linear static FEM simulations."""

    def __init__(
        self,
        *,
        project_repo: ProjectRepositoryPort,
        geometry_repo: GeometryRepositoryPort,
        mesh_repo: MeshRepositoryPort,
        artifact_storage: ArtifactStoragePort,
        job_service: JobService,
        job_queue: JobQueuePort,
        fem_solver: FemSolverPort,
    ) -> None:
        self._project_repo = project_repo
        self._geometry_repo = geometry_repo
        self._mesh_repo = mesh_repo
        self._storage = artifact_storage
        self._job_service = job_service
        self._job_queue = job_queue
        self._fem_solver = fem_solver

    def run_preflight(
        self,
        *,
        project_id: str,
        mesh_id: str,
        study: FemStudyConfig,
    ) -> PreFlightReport:
        """Run synchronous pre-flight diagnostics without enqueueing a solver job."""
        if self._project_repo.get(project_id) is None:
            raise ResourceNotFoundError(
                f"Project '{project_id}' was not found.",
                details={"project_id": project_id},
            )
        geometry = self._geometry_repo.get(study.geometry_id)
        if geometry is None or geometry.project_id != project_id:
            raise ResourceNotFoundError(
                f"Geometry '{study.geometry_id}' was not found in project '{project_id}'.",
                details={"project_id": project_id, "geometry_id": study.geometry_id},
            )
        mesh = self._mesh_repo.get(mesh_id)
        if mesh is None or mesh.project_id != project_id:
            raise ResourceNotFoundError(
                f"Volume mesh '{mesh_id}' was not found in project '{project_id}'.",
                details={"project_id": project_id, "mesh_id": mesh_id},
            )
        if mesh.geometry_id != study.geometry_id:
            raise DomainValidationError(
                f"Volume mesh '{mesh_id}' belongs to geometry '{mesh.geometry_id}', "
                f"not '{study.geometry_id}'."
            )
        mesh_bytes = self._storage.read_bytes(mesh.artifact_key)
        return self._fem_solver.run_preflight(mesh_payload=mesh_bytes, study=study)

    def submit(
        self,
        *,
        project_id: str,
        mesh_id: str,
        study: FemStudyConfig,
    ) -> JobRecord:
        """Validate study inputs, enqueue background FEM solve, and return JobRecord."""
        if self._project_repo.get(project_id) is None:
            raise ResourceNotFoundError(
                f"Project '{project_id}' was not found.",
                details={"project_id": project_id},
            )

        geometry = self._geometry_repo.get(study.geometry_id)
        if geometry is None or geometry.project_id != project_id:
            raise ResourceNotFoundError(
                f"Geometry '{study.geometry_id}' was not found in project '{project_id}'.",
                details={"project_id": project_id, "geometry_id": study.geometry_id},
            )

        mesh = self._mesh_repo.get(mesh_id)
        if mesh is None or mesh.project_id != project_id:
            raise ResourceNotFoundError(
                f"Volume mesh '{mesh_id}' was not found in project '{project_id}'.",
                details={"project_id": project_id, "mesh_id": mesh_id},
            )

        if mesh.geometry_id != study.geometry_id:
            raise DomainValidationError(
                f"Volume mesh '{mesh_id}' belongs to geometry '{mesh.geometry_id}', "
                f"not '{study.geometry_id}'."
            )

        if mesh.element_type is not study.element_type:
            raise DomainValidationError(
                f"Mesh '{mesh_id}' uses element type '{mesh.element_type.value}', "
                f"which does not match study element type '{study.element_type.value}'."
            )

        job = self._job_service.create_job(
            project_id=project_id,
            study_type=StudyType.STATIC_FEM,
            initial_message="Static FEM study queued.",
        )

        def _worker(token: CancellationToken) -> None:
            self._run_worker(
                job_id=job.id,
                project_id=project_id,
                mesh_id=mesh.id,
                mesh_artifact_key=mesh.artifact_key,
                study=study,
                token=token,
            )

        self._job_queue.submit(job.id, _worker)
        return job

    def execute_sync(
        self,
        *,
        job_id: str,
        mesh_bytes: bytes,
        study: FemStudyConfig,
        cancellation_token: CancellationToken,
    ) -> tuple[FemResultSummary, bytes]:
        """Execute a static FEM analysis directly in-process (benchmarks/CLI)."""
        return self._fem_solver.run_static_analysis(
            job_id=job_id,
            mesh_payload=mesh_bytes,
            study=study,
            cancellation_token=cancellation_token,
        )

    def get_fem_summary(self, job_id: str) -> FemResultSummary:
        """Load the persisted FemResultSummary for a completed static FEM job."""
        job = self._job_service.get_job(job_id)
        if job.study_type is not StudyType.STATIC_FEM:
            raise DomainValidationError(
                f"Job '{job_id}' is of study_type '{job.study_type.value}', not static_fem."
            )
        if job.status is not JobStatus.COMPLETED or job.result_artifact_key is None:
            raise DomainValidationError(
                f"FEM summary is unavailable while job '{job_id}' has status '{job.status.value}'.",
                details={"job_id": job_id, "status": job.status.value},
            )
        raw = self._storage.read_bytes(job.result_artifact_key)
        return _deserialize_fem_summary(raw)

    def read_fields_bundle(self, job_id: str) -> tuple[FemResultSummary, bytes]:
        """Load the summary and compressed binary Float32 fields archive for a completed job."""
        summary = self.get_fem_summary(job_id)
        return summary, self._storage.read_bytes(summary.fields_artifact_key)

    def read_mesh_and_fields(self, job_id: str) -> tuple[FemResultSummary, bytes, bytes]:
        """Load summary, volume mesh payload, and packed Float32 fields for a completed job."""
        summary, fields_bytes = self.read_fields_bundle(job_id)
        if summary.mesh_id is None:
            raise DomainValidationError(
                f"FEM job '{job_id}' does not have an associated volume mesh reference."
            )
        mesh = self._mesh_repo.get(summary.mesh_id)
        if mesh is None:
            raise ResourceNotFoundError(
                f"Volume mesh '{summary.mesh_id}' for job '{job_id}' was not found.",
                details={"job_id": job_id, "mesh_id": summary.mesh_id},
            )
        return summary, self._storage.read_bytes(mesh.artifact_key), fields_bytes

    def _run_worker(
        self,
        *,
        job_id: str,
        project_id: str,
        mesh_id: str,
        mesh_artifact_key: str,
        study: FemStudyConfig,
        token: CancellationToken,
    ) -> None:
        try:
            if token.is_cancelled():
                raise JobCancelledError("FEM job cancelled before execution started.")

            self._job_service.transition_job(
                job_id,
                JobStatus.SOLVING,
                progress=0.15,
                message=f"Assembling and solving {len(study.load_cases)} load case(s)...",
            )

            def _report_progress(p: float, msg: str) -> None:
                self._job_service.update_progress(job_id, progress=p, message=msg)

            mesh_bytes = self._storage.read_bytes(mesh_artifact_key)
            raw_summary, fields_bytes = self._fem_solver.run_static_analysis(
                job_id=job_id,
                mesh_payload=mesh_bytes,
                study=study,
                cancellation_token=token,
                on_progress=_report_progress,
            )

            if token.is_cancelled():
                raise JobCancelledError("FEM job cancelled after solve.")

            self._job_service.update_progress(
                job_id, progress=0.94, message="Saving FEM result artifacts..."
            )

            fields_key = f"projects/{project_id}/jobs/{job_id}/fem_fields.npz"
            stored_fields_key = self._storage.save_bytes(fields_key, fields_bytes)

            summary = FemResultSummary(
                job_id=raw_summary.job_id,
                load_case_results=raw_summary.load_case_results,
                fields_artifact_key=stored_fields_key,
                mesh_id=mesh_id,
                telemetry=raw_summary.telemetry,
            )
            summary_key = f"projects/{project_id}/jobs/{job_id}/fem_summary.json"
            stored_summary_key = self._storage.save_bytes(
                summary_key, _serialize_fem_summary(summary)
            )

            self._job_service.transition_job(
                job_id,
                JobStatus.COMPLETED,
                progress=1.0,
                message="Linear static FEM analysis completed.",
                result_artifact_key=stored_summary_key,
            )
        except JobCancelledError:
            current = self._job_service.get_job(job_id)
            if not current.is_terminal:
                self._job_service.transition_job(
                    job_id,
                    JobStatus.CANCELLED,
                    message="FEM job cancelled.",
                )
        except InvalidJobTransitionError:
            # Already cancelled concurrently by the API caller
            return
        except Exception as exc:
            current = self._job_service.get_job(job_id)
            if not current.is_terminal:
                self._job_service.transition_job(
                    job_id,
                    JobStatus.FAILED,
                    message="Linear static FEM analysis failed.",
                    error_message=str(exc),
                )


def _serialize_fem_summary(summary: FemResultSummary) -> bytes:
    telemetry_payload: dict[str, Any] | None = None
    if summary.telemetry is not None:
        t = summary.telemetry
        telemetry_payload = {
            "solver_used": t.solver_used,
            "element_type": t.element_type,
            "h8_formulation": t.h8_formulation,
            "total_dofs": t.total_dofs,
            "free_dofs": t.free_dofs,
            "iterations": t.iterations,
            "relative_residual": t.relative_residual,
            "condition_estimate": t.condition_estimate,
            "solve_time_ms": t.solve_time_ms,
            "engine_version": t.engine_version,
        }
    payload: dict[str, Any] = {
        "job_id": summary.job_id,
        "fields_artifact_key": summary.fields_artifact_key,
        "mesh_id": summary.mesh_id,
        "telemetry": telemetry_payload,
        "load_case_results": [
            {
                "load_case_id": lc.load_case_id,
                "compliance": lc.compliance,
                "min_safety_factor": lc.min_safety_factor,
                "displacement_stats": {
                    "min_value": lc.displacement_stats.min_value,
                    "max_value": lc.displacement_stats.max_value,
                    "mean_value": lc.displacement_stats.mean_value,
                    "unit": lc.displacement_stats.unit,
                },
                "von_mises_stats": {
                    "min_value": lc.von_mises_stats.min_value,
                    "max_value": lc.von_mises_stats.max_value,
                    "mean_value": lc.von_mises_stats.mean_value,
                    "unit": lc.von_mises_stats.unit,
                },
                "equilibrium": {
                    "force_residual_norm": lc.equilibrium.force_residual_norm,
                    "applied_force_norm": lc.equilibrium.applied_force_norm,
                    "relative_force_error": lc.equilibrium.relative_force_error,
                    "moment_residual_norm": lc.equilibrium.moment_residual_norm,
                    "is_balanced": lc.equilibrium.is_balanced,
                },
                "reactions": _serialize_reactions(lc.reactions),
            }
            for lc in summary.load_case_results
        ],
    }
    return json.dumps(payload).encode("utf-8")


def _serialize_reactions(rxn: LoadCaseReactionsReport | None) -> dict[str, Any] | None:
    if rxn is None:
        return None
    eq = rxn.equilibrium
    return {
        "load_case_id": rxn.load_case_id,
        "force_unit": rxn.force_unit,
        "moment_unit": rxn.moment_unit,
        "total_reaction_force": list(rxn.total_reaction_force),
        "total_reaction_moment": list(rxn.total_reaction_moment),
        "total_force_magnitude": rxn.total_force_magnitude,
        "total_moment_magnitude": rxn.total_moment_magnitude,
        "supports": [
            {
                "region_id": s.region_id,
                "support_name": s.support_name,
                "support_set_name": s.support_set_name,
                "support_type": s.support_type,
                "node_count": s.node_count,
                "centroid": list(s.centroid),
                "force_global": list(s.force_global),
                "moment_global": list(s.moment_global),
                "moment_about_centroid": list(s.moment_about_centroid),
                "force_magnitude": s.force_magnitude,
                "moment_magnitude": s.moment_magnitude,
                "force_local": list(s.force_local) if s.force_local is not None else None,
                "moment_local": list(s.moment_local) if s.moment_local is not None else None,
            }
            for s in rxn.supports
        ],
        "support_sets": [
            {
                "set_name": st.set_name,
                "support_count": st.support_count,
                "centroid": list(st.centroid),
                "force_global": list(st.force_global),
                "moment_global": list(st.moment_global),
                "force_magnitude": st.force_magnitude,
                "moment_magnitude": st.moment_magnitude,
            }
            for st in rxn.support_sets
        ],
        "equilibrium": {
            "reference_origin": list(eq.reference_origin),
            "external_force_sum": list(eq.external_force_sum),
            "reaction_force_sum": list(eq.reaction_force_sum),
            "force_residual": list(eq.force_residual),
            "force_residual_norm": eq.force_residual_norm,
            "relative_force_error": eq.relative_force_error,
            "external_moment_sum": list(eq.external_moment_sum),
            "reaction_moment_sum": list(eq.reaction_moment_sum),
            "moment_residual": list(eq.moment_residual),
            "moment_residual_norm": eq.moment_residual_norm,
            "relative_moment_error": eq.relative_moment_error,
            "force_tolerance": eq.force_tolerance,
            "moment_tolerance": eq.moment_tolerance,
            "status": eq.status.value,
            "diagnostics": list(eq.diagnostics),
        },
    }


def _to_vec3(raw: Any) -> tuple[float, float, float]:
    return (float(raw[0]), float(raw[1]), float(raw[2]))


def _deserialize_reactions(raw: Any) -> LoadCaseReactionsReport | None:
    if not isinstance(raw, dict):
        return None
    eq = raw["equilibrium"]
    return LoadCaseReactionsReport(
        load_case_id=str(raw["load_case_id"]),
        force_unit=str(raw["force_unit"]),
        moment_unit=str(raw["moment_unit"]),
        total_reaction_force=_to_vec3(raw["total_reaction_force"]),
        total_reaction_moment=_to_vec3(raw["total_reaction_moment"]),
        total_force_magnitude=float(raw["total_force_magnitude"]),
        total_moment_magnitude=float(raw["total_moment_magnitude"]),
        supports=tuple(
            SupportReactionSummary(
                region_id=str(s["region_id"]),
                support_name=str(s["support_name"]),
                support_set_name=(
                    str(s["support_set_name"]) if s.get("support_set_name") is not None else None
                ),
                support_type=str(s["support_type"]),
                node_count=int(s["node_count"]),
                centroid=_to_vec3(s["centroid"]),
                force_global=_to_vec3(s["force_global"]),
                moment_global=_to_vec3(s["moment_global"]),
                moment_about_centroid=_to_vec3(s["moment_about_centroid"]),
                force_magnitude=float(s["force_magnitude"]),
                moment_magnitude=float(s["moment_magnitude"]),
                force_local=_to_vec3(s["force_local"]) if s.get("force_local") else None,
                moment_local=_to_vec3(s["moment_local"]) if s.get("moment_local") else None,
            )
            for s in raw.get("supports", [])
        ),
        support_sets=tuple(
            ReactionSetSummary(
                set_name=str(st["set_name"]),
                support_count=int(st["support_count"]),
                centroid=_to_vec3(st["centroid"]),
                force_global=_to_vec3(st["force_global"]),
                moment_global=_to_vec3(st["moment_global"]),
                force_magnitude=float(st["force_magnitude"]),
                moment_magnitude=float(st["moment_magnitude"]),
            )
            for st in raw.get("support_sets", [])
        ),
        equilibrium=StaticEquilibriumReport(
            reference_origin=_to_vec3(eq["reference_origin"]),
            external_force_sum=_to_vec3(eq["external_force_sum"]),
            reaction_force_sum=_to_vec3(eq["reaction_force_sum"]),
            force_residual=_to_vec3(eq["force_residual"]),
            force_residual_norm=float(eq["force_residual_norm"]),
            relative_force_error=float(eq["relative_force_error"]),
            external_moment_sum=_to_vec3(eq["external_moment_sum"]),
            reaction_moment_sum=_to_vec3(eq["reaction_moment_sum"]),
            moment_residual=_to_vec3(eq["moment_residual"]),
            moment_residual_norm=float(eq["moment_residual_norm"]),
            relative_moment_error=float(eq["relative_moment_error"]),
            force_tolerance=float(eq["force_tolerance"]),
            moment_tolerance=float(eq["moment_tolerance"]),
            status=EquilibriumStatus(str(eq["status"])),
            diagnostics=tuple(str(d) for d in eq.get("diagnostics", [])),
        ),
    )


def _deserialize_fem_summary(raw: bytes) -> FemResultSummary:
    data: dict[str, Any] = json.loads(raw.decode("utf-8"))
    load_cases: list[LoadCaseFemSummary] = []
    for item in data["load_case_results"]:
        disp = item["displacement_stats"]
        vm = item["von_mises_stats"]
        eq = item["equilibrium"]
        load_cases.append(
            LoadCaseFemSummary(
                load_case_id=str(item["load_case_id"]),
                compliance=float(item["compliance"]),
                displacement_stats=FieldStats(
                    min_value=float(disp["min_value"]),
                    max_value=float(disp["max_value"]),
                    mean_value=float(disp["mean_value"]),
                    unit=str(disp["unit"]),
                ),
                von_mises_stats=FieldStats(
                    min_value=float(vm["min_value"]),
                    max_value=float(vm["max_value"]),
                    mean_value=float(vm["mean_value"]),
                    unit=str(vm["unit"]),
                ),
                min_safety_factor=float(item["min_safety_factor"]),
                equilibrium=EquilibriumCheck(
                    force_residual_norm=float(eq["force_residual_norm"]),
                    applied_force_norm=float(eq["applied_force_norm"]),
                    relative_force_error=float(eq["relative_force_error"]),
                    moment_residual_norm=float(eq["moment_residual_norm"]),
                    is_balanced=bool(eq["is_balanced"]),
                ),
                reactions=_deserialize_reactions(item.get("reactions")),
            )
        )
    mesh_id_raw = data.get("mesh_id")
    tel_raw = data.get("telemetry")
    telemetry: SolverTelemetry | None = None
    if isinstance(tel_raw, dict):
        telemetry = SolverTelemetry(
            solver_used=str(tel_raw["solver_used"]),
            element_type=str(tel_raw["element_type"]),
            h8_formulation=str(tel_raw["h8_formulation"]),
            total_dofs=int(tel_raw["total_dofs"]),
            free_dofs=int(tel_raw["free_dofs"]),
            iterations=int(tel_raw["iterations"]),
            relative_residual=float(tel_raw["relative_residual"]),
            condition_estimate=float(tel_raw["condition_estimate"]),
            solve_time_ms=float(tel_raw["solve_time_ms"]),
            engine_version=str(tel_raw["engine_version"]),
        )
    return FemResultSummary(
        job_id=str(data["job_id"]),
        load_case_results=tuple(load_cases),
        fields_artifact_key=str(data["fields_artifact_key"]),
        mesh_id=str(mesh_id_raw) if mesh_id_raw is not None else None,
        telemetry=telemetry,
    )
