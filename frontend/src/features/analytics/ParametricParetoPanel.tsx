import { BarChart3, Play } from "lucide-react";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { apiClient } from "@/api/apiClient";
import type {
  FemStudyCreateRequest,
  ParametricSweepReportResponse,
} from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface ParametricParetoPanelProps {
  buildRequest: () => FemStudyCreateRequest | null;
}

export function ParametricParetoPanel({ buildRequest }: ParametricParetoPanelProps) {
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const [report, setReport] = useState<ParametricSweepReportResponse | null>(null);
  const [compareMaterials, setCompareMaterials] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async () => {
    const base = buildRequest();
    if (!activeProjectId || !base) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.runParametricSweep(activeProjectId, {
        ...base,
        infill_values: [0.35, 0.65, 1.0],
        load_scales: [0.8, 1.0, 1.25],
        load_angles_deg: [0.0],
        material_names: compareMaterials ? ["petg_generic", "aluminum_6061_t6"] : [],
        output_metric: "max_von_mises",
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error en barrido paramétrico.");
    } finally {
      setBusy(false);
    }
  };

  const tornadoData = (report?.tornado_items ?? []).map((t) => ({
    name: t.parameter,
    swing_pct: Number(t.swing_pct.toFixed(1)),
  }));

  const scatterData = (report?.samples ?? []).map((s) => ({
    label: s.label,
    mass_g: Number(s.mass_g.toFixed(2)),
    max_vm: Number(s.max_von_mises.toFixed(2)),
    pareto: s.is_pareto_optimal,
  }));

  return (
    <Card className="space-y-2 text-[11px]" data-testid="parametric-pareto-panel">
      <div className="flex items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>Sensibilidad y Pareto</span>
        </CardTitle>
        {report && (
          <Badge variant="success">{report.pareto_front_ids.length} Pareto</Badge>
        )}
      </div>

      <label className="flex items-center justify-between gap-2 text-[10px] cursor-pointer">
        <span>Incluir comparativa PETG / Aluminio 6061</span>
        <input
          type="checkbox"
          checked={compareMaterials}
          onChange={(e) => setCompareMaterials(e.target.checked)}
        />
      </label>

      <Button
        size="sm"
        className="w-full"
        disabled={!activeProjectId || busy}
        onClick={() => void handleRun()}
        data-testid="run-parametric-sweep-btn"
      >
        <Play className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{busy ? "Evaluando diseños..." : "Ejecutar barrido y Pareto"}</span>
      </Button>

      {report && (
        <div className="space-y-2.5">
          <div className="text-[10px] text-[var(--text-muted)] font-mono-tech">
            {report.samples.length} variantes · {report.solve_time_ms.toFixed(0)} ms
          </div>

          <div>
            <div className="mb-1 text-[10px] font-medium">
              Diagrama Tornado (sensibilidad % sobre σ máx.)
            </div>
            <div className="h-32 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={tornadoData} layout="vertical" margin={{ left: 8, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                  <XAxis type="number" tick={{ fontSize: 9 }} />
                  <YAxis type="category" dataKey="name" width={92} tick={{ fontSize: 9 }} />
                  <Tooltip />
                  <Bar dataKey="swing_pct" fill="#38bdf8" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div>
            <div className="mb-1 text-[10px] font-medium">
              Frontera de Pareto (Masa g vs. σ máx. {report.stress_unit})
            </div>
            <div className="h-36 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ left: 0, right: 8, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                  <XAxis type="number" dataKey="mass_g" name="Masa (g)" tick={{ fontSize: 9 }} />
                  <YAxis type="number" dataKey="max_vm" name="σ máx" tick={{ fontSize: 9 }} />
                  <Tooltip cursor={{ strokeDasharray: "3 3" }} />
                  <Scatter data={scatterData} name="Variantes">
                    {scatterData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.pareto ? "#34d399" : "#64748b"} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded border border-red-500/40 bg-red-500/10 p-1.5 text-[10px] text-red-300"
        >
          {error}
        </div>
      )}
    </Card>
  );
}
