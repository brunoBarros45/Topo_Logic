import { CheckCircle2, Eye, RotateCcw } from "lucide-react";

import {
  useFemSummaryQuery,
  useJobsQuery,
  useTopOptSummaryQuery,
} from "@/api/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { FatigueAnalysisCard } from "@/features/results/FatigueAnalysisCard";
import { ReactionsTableCard } from "@/features/results/ReactionsTableCard";
import { ScientificPostCard } from "@/features/results/ScientificPostCard";
import { useT } from "@/i18n/useT";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function JobsResultsPanel() {
  const t = useT();
  const { activeProjectId, activeJobId, setActiveJobId, setViewportMode } =
    useWorkspaceStore();
  const setProbeReading = usePostProcessStore((s) => s.setProbeReading);

  const jobsQuery = useJobsQuery(activeProjectId);
  const activeJob = (jobsQuery.data ?? []).find((j) => j.id === activeJobId) ?? null;

  const isCompleted = activeJob?.status === "completed";
  const femQuery = useFemSummaryQuery(
    activeJobId,
    Boolean(isCompleted && activeJob?.study_type === "static_fem"),
  );
  const topoptQuery = useTopOptSummaryQuery(
    activeJobId,
    Boolean(isCompleted && activeJob?.study_type === "topology_optimization"),
  );

  const badgeVar =
    activeJob?.status === "completed"
      ? "success"
      : activeJob?.status === "failed"
        ? "destructive"
        : activeJob?.status === "cancelled"
          ? "warning"
          : "info";

  return (
    <div className="space-y-3">
      <Card className="space-y-2">
        <CardTitle>{t("tabResults")}</CardTitle>
        {!activeJob ? (
          <p className="text-[11px] text-[var(--text-muted)]">{t("noActiveResults")}</p>
        ) : (
          <div className="rounded border border-[var(--accent-primary)] bg-sky-500/10 p-2 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech font-medium truncate">
                {activeJob.study_type === "static_fem" ? "FEM" : "TopOpt"} ·{" "}
                {activeJob.id.slice(0, 8)}
              </span>
              <Badge variant={badgeVar}>{activeJob.status}</Badge>
            </div>
            {activeJob.message && (
              <p className="text-[var(--text-muted)] truncate">{activeJob.message}</p>
            )}
            <div className="flex items-center justify-end gap-1.5">
              {isCompleted && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setViewportMode("results")}
                >
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  <span>Ver 3D</span>
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setActiveJobId(null);
                  setProbeReading(null);
                  setViewportMode("setup");
                }}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>{t("resetShortBtn")}</span>
              </Button>
            </div>
          </div>
        )}
      </Card>

      {femQuery.data && (
        <Card className="space-y-2 text-[11px]">
          <CardTitle>FEM Summary</CardTitle>
          {femQuery.data.telemetry && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 font-mono-tech text-[10px] space-y-0.5">
              <div className="flex items-center justify-between font-sans font-semibold text-[var(--text-muted)]">
                <span>{t("solverTelemetryTitle")}</span>
                <HelpTip topic={t("solverTelemetryTitle")} text={t("helpSolverTelemetry")} />
              </div>
              <div>
                {femQuery.data.telemetry.solver_used} · {femQuery.data.telemetry.element_type}
                {femQuery.data.telemetry.element_type === "H8"
                  ? ` (${femQuery.data.telemetry.h8_formulation})`
                  : ""}
              </div>
              <div>
                DOFs: {femQuery.data.telemetry.free_dofs.toLocaleString()} · Iters:{" "}
                {femQuery.data.telemetry.iterations} ·{" "}
                {femQuery.data.telemetry.solve_time_ms.toFixed(1)} ms
              </div>
              <div>
                Res: {femQuery.data.telemetry.relative_residual.toExponential(2)} · κ≈
                {femQuery.data.telemetry.condition_estimate.toExponential(1)}
              </div>
            </div>
          )}
          {femQuery.data.load_case_results.map((lc) => (
            <div
              key={lc.load_case_id}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 space-y-1 font-mono-tech"
            >
              <div className="flex items-center justify-between font-sans font-semibold">
                <span>{lc.load_case_id}</span>
                {lc.equilibrium.is_balanced && (
                  <div className="flex items-center gap-1">
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {t("equilibriumBalanced")}
                    </Badge>
                    <HelpTip topic={t("equilibriumBalanced")} text={t("helpEquilibrium")} />
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-1">
                <span>
                  σ_vM max: {lc.von_mises_stats.max_value.toFixed(2)} {lc.von_mises_stats.unit}
                </span>
                <HelpTip topic="σ_vM max" text={t("helpMaxStress")} />
              </div>
              <div className="flex items-center justify-between gap-1">
                <span>
                  |u| max: {lc.displacement_stats.max_value.toFixed(4)} {lc.displacement_stats.unit}
                </span>
                <HelpTip topic="|u| max" text={t("helpMaxDeform")} />
              </div>
              <div className="flex items-center justify-between gap-1">
                <span>Min Safety Factor: {lc.min_safety_factor.toFixed(2)}</span>
                <HelpTip topic="Safety Factor" text={t("helpSafetyFactor")} />
              </div>
              {lc.reactions && activeJobId && (
                <ReactionsTableCard jobId={activeJobId} reactions={lc.reactions} />
              )}
            </div>
          ))}
          {activeJobId && femQuery.data.load_case_results[0] && (
            <>
              <ScientificPostCard
                jobId={activeJobId}
                loadCaseId={femQuery.data.load_case_results[0].load_case_id}
              />
              <FatigueAnalysisCard
                jobId={activeJobId}
                availableLoadCaseIds={femQuery.data.load_case_results.map((lc) => lc.load_case_id)}
              />
            </>
          )}
        </Card>
      )}

      {topoptQuery.data && (
        <Card className="space-y-1.5 text-[11px] font-mono-tech">
          <div className="flex items-center justify-between">
            <CardTitle>TopOpt Summary</CardTitle>
            <Badge
              variant={
                topoptQuery.data.revalidation_status === "verified"
                  ? "success"
                  : topoptQuery.data.revalidation_status === "failed"
                    ? "destructive"
                    : "warning"
              }
            >
              {topoptQuery.data.revalidation_status ?? "pending"}
            </Badge>
          </div>
          <div>Iterations: {topoptQuery.data.iterations_completed}</div>
          <div>Final Compliance: {topoptQuery.data.final_compliance.toFixed(3)}</div>
          <div>
            Final Volume: {(topoptQuery.data.final_volume_fraction * 100).toFixed(1)}%
          </div>
          {topoptQuery.data.pnorm_stress_value != null && (
            <div>P-norm stress: {topoptQuery.data.pnorm_stress_value.toFixed(2)}</div>
          )}
          {topoptQuery.data.true_peak_von_mises != null && (
            <div>True peak vM: {topoptQuery.data.true_peak_von_mises.toFixed(2)}</div>
          )}
          {topoptQuery.data.weight_savings && (
            <div className="text-emerald-400">
              Saved: {topoptQuery.data.weight_savings.mass_saved_g.toFixed(2)} g (
              {topoptQuery.data.weight_savings.mass_reduction_percent.toFixed(1)}%)
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
