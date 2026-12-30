import { AlertTriangle, CheckCircle2 } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { MeshConvergenceReportResponse } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { HelpTip } from "@/components/ui/help-tip";
import { useT } from "@/i18n/useT";

export interface MeshConvergencePanelProps {
  report: MeshConvergenceReportResponse;
}

export function MeshConvergencePanel({ report }: MeshConvergencePanelProps) {
  const t = useT();

  const chartData = report.levels
    .filter(
      (lvl) =>
        lvl.disp_rel_change_percent !== null ||
        lvl.energy_rel_change_percent !== null ||
        lvl.stress_rel_change_percent !== null,
    )
    .map((lvl) => ({
      dofs: lvl.dof_count,
      quality: lvl.quality,
      dispErr: lvl.disp_rel_change_percent ?? 0,
      energyErr: lvl.energy_rel_change_percent ?? 0,
      stressErr: lvl.stress_rel_change_percent ?? 0,
    }));

  return (
    <div
      data-testid="mesh-convergence-panel"
      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 space-y-2 text-[11px]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 font-semibold">
          <span>{t("convergenceTitle")}</span>
          <HelpTip topic={t("convergenceTitle")} text={t("helpConvergence")} />
        </div>
        <Badge variant="info">{report.element_type}</Badge>
      </div>

      <div className="flex flex-wrap gap-1">
        <Badge variant={report.displacement_converged ? "success" : "warning"}>
          {report.displacement_converged ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : null}
          <span>u_max</span>
        </Badge>
        <Badge variant={report.energy_converged ? "success" : "warning"}>
          {report.energy_converged ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : null}
          <span>Energía</span>
        </Badge>
        <Badge variant={report.stress_converged ? "success" : "warning"}>
          {report.stress_converged ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : null}
          <span>σ_VM</span>
        </Badge>
      </div>

      {report.singularity_suspected && (
        <div
          role="alert"
          data-testid="convergence-singularity-alert"
          className="flex items-start gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 p-2 text-[10px] text-amber-200"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{t("convergenceSingularity")}</span>
        </div>
      )}

      <p className="text-[10px] text-[var(--text-muted)]">{report.summary_message}</p>

      <div className="overflow-x-auto">
        <table className="w-full text-[10px] font-mono-tech border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <th className="py-1 text-left">Nivel</th>
              <th className="py-1 text-right">GDL</th>
              <th className="py-1 text-right">h</th>
              <th className="py-1 text-right">Δu%</th>
              <th className="py-1 text-right">Δσ%</th>
              <th className="py-1 text-right">ΔE%</th>
            </tr>
          </thead>
          <tbody>
            {report.levels.map((lvl) => (
              <tr
                key={lvl.mesh_id}
                className="border-b border-[var(--border-subtle)]/50"
              >
                <td className="py-1 font-sans capitalize">{lvl.quality}</td>
                <td className="py-1 text-right">{lvl.dof_count}</td>
                <td className="py-1 text-right">{lvl.target_element_size.toPrecision(3)}</td>
                <td className="py-1 text-right">
                  {lvl.disp_rel_change_percent !== null
                    ? `${lvl.disp_rel_change_percent.toFixed(2)}%`
                    : "—"}
                </td>
                <td className="py-1 text-right">
                  {lvl.stress_rel_change_percent !== null
                    ? `${lvl.stress_rel_change_percent.toFixed(2)}%`
                    : "—"}
                </td>
                <td className="py-1 text-right">
                  {lvl.energy_rel_change_percent !== null
                    ? `${lvl.energy_rel_change_percent.toFixed(2)}%`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {chartData.length > 0 && (
        <div className="h-32 w-full">
          <ResponsiveContainer width="100%" height={120}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#253142" />
              <XAxis dataKey="dofs" tick={{ fontSize: 9 }} />
              <YAxis tick={{ fontSize: 9 }} width={34} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 9 }} />
              <Line
                type="monotone"
                dataKey="dispErr"
                name="Δu%"
                stroke="#38bdf8"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="energyErr"
                name="ΔE%"
                stroke="#22c55e"
                strokeWidth={1.5}
              />
              <Line
                type="monotone"
                dataKey="stressErr"
                name="Δσ%"
                stroke="#f59e0b"
                strokeWidth={1.5}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
