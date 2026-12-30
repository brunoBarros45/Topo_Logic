import { HeartPulse, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { apiClient } from "@/api/apiClient";
import type {
  FatigueLoadBlockRequest,
  FatigueResultSummaryResponse,
  MeanStressCorrection,
} from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface FatigueAnalysisCardProps {
  jobId: string;
  availableLoadCaseIds: string[];
}

export function FatigueAnalysisCard({
  jobId,
  availableLoadCaseIds,
}: FatigueAnalysisCardProps) {
  const defaultLc = availableLoadCaseIds[0] ?? "lc_1";
  const setViewportMode = useWorkspaceStore((s) => s.setViewportMode);
  const activeFatigueOverlay = usePostProcessStore((s) => s.activeFatigueOverlay);
  const setActiveFatigueOverlay = usePostProcessStore((s) => s.setActiveFatigueOverlay);

  const [blocks, setBlocks] = useState<FatigueLoadBlockRequest[]>([
    { load_case_id: defaultLc, cycles: 100000, load_ratio_r: 0.0, scale_factor: 1.0 },
  ]);
  const [correction, setCorrection] = useState<MeanStressCorrection>("goodman");
  const [surfaceFactor, setSurfaceFactor] = useState(0.9);
  const [fdmFactor, setFdmFactor] = useState(0.8);
  const [result, setResult] = useState<FatigueResultSummaryResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.runFatigueAnalysis(jobId, {
        blocks,
        mean_stress_correction: correction,
        surface_finish_factor: surfaceFactor,
        fdm_anisotropy_factor: fdmFactor,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error en cálculo de fatiga.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-2 text-[11px]" data-testid="fatigue-analysis-card">
      <div className="flex items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-1.5">
          <HeartPulse className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
          <span>Fatiga de Alto Ciclo (S-N)</span>
        </CardTitle>
        {activeFatigueOverlay && (
          <button
            type="button"
            onClick={() => setActiveFatigueOverlay(null)}
            className="text-[10px] text-amber-300 hover:underline cursor-pointer"
          >
            Quitar mapa
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <div>
          <Label className="text-[10px]">Corrección</Label>
          <select
            className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1 text-[10px]"
            value={correction}
            onChange={(e) => setCorrection(e.target.value as MeanStressCorrection)}
            aria-label="Corrección de tensión media"
          >
            <option value="goodman">Goodman</option>
            <option value="gerber">Gerber</option>
            <option value="soderberg">Soderberg</option>
            <option value="none">Sin corr.</option>
          </select>
        </div>
        <div>
          <Label className="text-[10px]">Superficie</Label>
          <Input
            type="number"
            min={0.1}
            max={1.0}
            step={0.05}
            value={surfaceFactor}
            onChange={(e) => setSurfaceFactor(Math.max(0.1, Math.min(1, Number(e.target.value) || 0.9)))}
            className="h-7 text-[10px]"
          />
        </div>
        <div>
          <Label className="text-[10px]">Aniso. FDM</Label>
          <Input
            type="number"
            min={0.1}
            max={1.0}
            step={0.05}
            value={fdmFactor}
            onChange={(e) => setFdmFactor(Math.max(0.1, Math.min(1, Number(e.target.value) || 0.8)))}
            className="h-7 text-[10px]"
          />
        </div>
      </div>

      <div className="space-y-1">
        {blocks.map((blk, idx) => (
          <div
            key={idx}
            className="grid grid-cols-[1fr_70px_54px_24px] items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1"
          >
            <select
              className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-[10px]"
              value={blk.load_case_id}
              onChange={(e) =>
                setBlocks((prev) =>
                  prev.map((b, i) => (i === idx ? { ...b, load_case_id: e.target.value } : b)),
                )
              }
            >
              {availableLoadCaseIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <Input
              type="number"
              min={10}
              step={1000}
              value={blk.cycles}
              onChange={(e) =>
                setBlocks((prev) =>
                  prev.map((b, i) =>
                    i === idx ? { ...b, cycles: Math.max(10, Number(e.target.value) || 1000) } : b,
                  ),
                )
              }
              className="h-6 px-1 text-[10px]"
              title="Ciclos"
            />
            <Input
              type="number"
              min={-2}
              max={0.99}
              step={0.1}
              value={blk.load_ratio_r}
              onChange={(e) =>
                setBlocks((prev) =>
                  prev.map((b, i) =>
                    i === idx ? { ...b, load_ratio_r: Math.min(0.99, Number(e.target.value)) } : b,
                  ),
                )
              }
              className="h-6 px-1 text-[10px]"
              title="Relación R (0=pulsante, -1=alternante)"
            />
            <button
              type="button"
              disabled={blocks.length <= 1}
              onClick={() => setBlocks((prev) => prev.filter((_, i) => i !== idx))}
              className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:text-red-400 disabled:opacity-30 cursor-pointer"
              aria-label="Eliminar bloque"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setBlocks((prev) => [
                ...prev,
                { load_case_id: defaultLc, cycles: 50000, load_ratio_r: -1.0, scale_factor: 1.0 },
              ])
            }
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>Bloque</span>
          </Button>
          <Button
            size="sm"
            className="flex-1"
            disabled={busy}
            onClick={() => void handleRun()}
            data-testid="run-fatigue-btn"
          >
            {busy ? "Calculando..." : "Calcular fatiga S-N"}
          </Button>
        </div>
      </div>

      {result && (
        <div className="space-y-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2">
          <div className="flex items-center justify-between gap-1 font-mono-tech">
            <Badge
              variant={
                result.max_miner_damage < 0.5
                  ? "success"
                  : result.max_miner_damage < 1.0
                    ? "warning"
                    : "destructive"
              }
            >
              {result.is_infinite_life
                ? "Vida infinita"
                : `D = ${result.max_miner_damage.toFixed(2)}`}
            </Badge>
            <span>log₁₀ N = {result.min_log10_life.toFixed(2)}</span>
            <span>nf = {result.min_safety_factor.toFixed(2)}</span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setActiveFatigueOverlay({
                  artifactKey: result.fields_artifact_key,
                  field: "fatigue_log10_life",
                  label: "Vida log₁₀(Nf)",
                });
                setViewportMode("results");
              }}
            >
              Mapa Vida log₁₀
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setActiveFatigueOverlay({
                  artifactKey: result.fields_artifact_key,
                  field: "fatigue_safety_factor",
                  label: "Factor fatiga nf",
                });
                setViewportMode("results");
              }}
            >
              Mapa Factor nf
            </Button>
          </div>
          <ul className="space-y-0.5 text-[9.5px] text-[var(--text-muted)]">
            {result.assumptions.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>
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
