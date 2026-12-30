"""Use case for automated Coarse -> Medium -> Fine mesh convergence studies."""

from __future__ import annotations

from dataclasses import replace

from topo_logic.application.ports.persistence import (
    ArtifactStoragePort,
    GeometryRepositoryPort,
)
from topo_logic.application.ports.simulation import FemSolverPort
from topo_logic.application.use_cases.generate_mesh import GenerateMeshUseCase
from topo_logic.domain.exceptions import DomainValidationError, ResourceNotFoundError
from topo_logic.domain.geometry import (
    ElementType,
    LocalRefinementZone,
    MeshQuality,
    recommend_element_size,
)
from topo_logic.domain.results import ConvergenceLevelResult, MeshConvergenceReport
from topo_logic.domain.study import FemStudyConfig


class _NullCancelToken:
    """No-op cancellation token satisfying the CancellationToken protocol."""

    def cancel(self) -> None:
        return None

    def is_cancelled(self) -> bool:
        return False


def evaluate_convergence_report(
    *,
    geometry_id: str,
    element_type: ElementType,
    load_case_id: str,
    displacement_unit: str,
    stress_unit: str,
    levels: tuple[ConvergenceLevelResult, ...],
) -> MeshConvergenceReport:
    """Classify convergence stability and detect suspected stress singularities."""
    if not levels:
        raise DomainValidationError("Convergence report requires at least one level.")

    last = levels[-1]
    disp_converged = last.disp_rel_change_percent is not None and (
        last.disp_rel_change_percent <= 2.0
    )
    energy_converged = last.energy_rel_change_percent is not None and (
        last.energy_rel_change_percent <= 2.0
    )
    stress_converged = last.stress_rel_change_percent is not None and (
        last.stress_rel_change_percent <= 5.0
    )
    singularity_suspected = (
        len(levels) >= 3
        and (disp_converged or energy_converged)
        and last.stress_rel_change_percent is not None
        and last.stress_rel_change_percent > 10.0
        and levels[-1].max_von_mises > levels[-2].max_von_mises > levels[-3].max_von_mises
    )

    if singularity_suspected:
        message = (
            "Posible singularidad de tensiones: desplazamiento/energía convergieron, "
            "pero la tensión máxima sigue creciendo con cada refinamiento."
        )
    elif disp_converged and energy_converged and stress_converged:
        message = (
            "Malla convergida: desplazamiento, energía y tensión máxima varían dentro de "
            "la tolerancia entre los últimos dos niveles."
        )
    elif disp_converged or energy_converged:
        message = (
            "Desplazamiento/energía cercanos a convergencia; se recomienda refinar aún más "
            "si necesitás precisión local en tensiones."
        )
    else:
        message = (
            "El modelo aún no converge completamente. Probá añadir refinamiento local o "
            "subir un nivel de calidad de malla."
        )

    return MeshConvergenceReport(
        geometry_id=geometry_id,
        element_type=element_type,
        load_case_id=load_case_id,
        displacement_unit=displacement_unit,
        stress_unit=stress_unit,
        levels=levels,
        displacement_converged=disp_converged,
        energy_converged=energy_converged,
        stress_converged=stress_converged,
        singularity_suspected=singularity_suspected,
        summary_message=message,
    )


class RunMeshConvergenceUseCase:
    """Runs sequential FEM solves across mesh quality levels to audit convergence."""

    def __init__(
        self,
        *,
        generate_mesh: GenerateMeshUseCase,
        geometry_repo: GeometryRepositoryPort,
        artifact_storage: ArtifactStoragePort,
        fem_solver: FemSolverPort,
    ) -> None:
        self._generate_mesh = generate_mesh
        self._geometry_repo = geometry_repo
        self._storage = artifact_storage
        self._fem_solver = fem_solver

    def execute(
        self,
        *,
        project_id: str,
        study: FemStudyConfig,
        element_type: ElementType,
        qualities: tuple[MeshQuality, ...] = (
            MeshQuality.COARSE,
            MeshQuality.MEDIUM,
            MeshQuality.FINE,
        ),
        refinement_zones: tuple[LocalRefinementZone, ...] = (),
    ) -> MeshConvergenceReport:
        """Generate meshes for each requested quality and evaluate FEM convergence."""
        if len(qualities) < 2:
            raise DomainValidationError(
                "Mesh convergence study requires at least 2 quality levels.",
                details={"qualities": [q.value for q in qualities]},
            )

        geometry = self._geometry_repo.get(study.geometry_id)
        if geometry is None or geometry.project_id != project_id:
            raise ResourceNotFoundError(
                f"Geometry '{study.geometry_id}' was not found in project '{project_id}'.",
                details={"project_id": project_id, "geometry_id": study.geometry_id},
            )

        levels: list[ConvergenceLevelResult] = []
        load_case_id = study.load_cases[0].id
        disp_unit = "mm"
        stress_unit = "MPa"
        cancel_token = _NullCancelToken()

        for quality in qualities:
            h_target = recommend_element_size(geometry.diagnostics, element_type, quality)
            mesh_summary = self._generate_mesh.execute(
                project_id=project_id,
                geometry_id=study.geometry_id,
                element_type=element_type,
                quality=quality,
                refinement_zones=refinement_zones,
            )
            mesh_bytes = self._storage.read_bytes(mesh_summary.artifact_key)
            level_study = replace(study, element_type=element_type)
            summary, _fields = self._fem_solver.run_static_analysis(
                job_id=f"conv-{quality.value}",
                mesh_payload=mesh_bytes,
                study=level_study,
                cancellation_token=cancel_token,
            )
            if not summary.load_case_results:
                raise DomainValidationError("FEM solver returned no load case results.")

            lc = summary.load_case_results[0]
            load_case_id = lc.load_case_id
            disp_unit = lc.displacement_stats.unit
            stress_unit = lc.von_mises_stats.unit
            max_disp = float(lc.displacement_stats.max_value)
            max_vm = float(lc.von_mises_stats.max_value)
            strain_energy = 0.5 * float(lc.compliance)
            solve_time_ms = (
                float(summary.telemetry.solve_time_ms)
                if summary.telemetry is not None
                else 0.0
            )

            disp_rel: float | None = None
            stress_rel: float | None = None
            energy_rel: float | None = None
            if levels:
                prev = levels[-1]
                disp_denom = max(abs(prev.max_displacement), 1e-12)
                stress_denom = max(abs(prev.max_von_mises), 1e-12)
                energy_denom = max(abs(prev.strain_energy), 1e-12)
                disp_rel = round(
                    100.0 * abs(max_disp - prev.max_displacement) / disp_denom, 3
                )
                stress_rel = round(
                    100.0 * abs(max_vm - prev.max_von_mises) / stress_denom, 3
                )
                energy_rel = round(
                    100.0 * abs(strain_energy - prev.strain_energy) / energy_denom, 3
                )

            levels.append(
                ConvergenceLevelResult(
                    quality=quality,
                    mesh_id=mesh_summary.id,
                    element_type=element_type,
                    target_element_size=h_target,
                    node_count=mesh_summary.node_count,
                    element_count=mesh_summary.element_count,
                    dof_count=3 * mesh_summary.node_count,
                    max_displacement=max_disp,
                    max_von_mises=max_vm,
                    strain_energy=strain_energy,
                    disp_rel_change_percent=disp_rel,
                    stress_rel_change_percent=stress_rel,
                    energy_rel_change_percent=energy_rel,
                    solve_time_ms=solve_time_ms,
                )
            )

        return evaluate_convergence_report(
            geometry_id=study.geometry_id,
            element_type=element_type,
            load_case_id=load_case_id,
            displacement_unit=disp_unit,
            stress_unit=stress_unit,
            levels=tuple(levels),
        )
