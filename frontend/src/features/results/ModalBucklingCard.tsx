import { Activity, Layers, Play } from "lucide-react";
import { useState } from "react";

import { apiClient } from "@/api/apiClient";
import type {
  BucklingResultSummaryResponse,
  FemStudyCreateRequest,
  ModalResultSummaryResponse,
} from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface ModalBucklingCardProps {
  buildRequest: () => FemStudyCreateRequest | null;
}

export function ModalBucklingCard({ buildRequest }: ModalBucklingCardProps) {
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const setViewportMode = useWorkspaceStore((s) => s.setViewportMode);
  const activeModeOverlay = usePostProcessStore((s) => s.activeModeOverlay);
  const setActiveModeOverlay = usePostProcessStore((s) => s.setActiveModeOverlay);

  const [tab, setTab] = useState<"modal" | "buckling">("modal");
  const [modalRes, setModalRes] = useState<ModalResultSummaryResponse | null>(null);
  const [bucklingRes, setBucklingRes] = useState<BucklingResultSummaryResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runModal = async () => {
    const base = buildRequest();
    if (!activeProjectId || !base) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.runModalAnalysis(activeProjectId, {
        ...base,
        num_modes: 6,
        mass_formulation: "lumped",
      });
      setModalRes(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error en análisis modal.");
    } finally {
      setBusy(false);
    }
  };

  const runBuckling = async () => {
    const base = buildRequest();
    if (!activeProjectId || !base) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.runBucklingAnalysis(activeProjectId, {
        ...base,
        num_modes: 4,
      });
      setBucklingRes(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error en análisis de pandeo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-2 text-[11px]" data-testid="modal-buckling-card">
      <div className="flex items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-1.5">
          <Activity className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          <span>Modal y Pandeo Lineal</span>
        </CardTitle>
        {activeModeOverlay && (
          <button
            type="button"
            onClick={() => setActiveModeOverlay(null)}
            className="text-[10px] text-amber-300 hover:underline cursor-pointer"
          >
            Quitar modo
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1">
        <Button
          size="sm"
          variant={tab === "modal" ? "default" : "secondary"}
          onClick={() => setTab("modal")}
          data-testid="tab-modal"
        >
          Modal (Hz)
        </Button>
        <Button
          size="sm"
          variant={tab === "buckling" ? "default" : "secondary"}
          onClick={() => setTab("buckling")}
          data-testid="tab-buckling"
        >
          Pandeo (λ)
        </Button>
      </div>

      {tab === "modal" ? (
        <div className="space-y-2">
          <Button
            size="sm"
            className="w-full"
            disabled={!activeProjectId || busy}
            onClick={() => void runModal()}
            data-testid="run-modal-btn"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Calculando modos..." : "Calcular frecuencias naturales"}</span>
          </Button>
          {modalRes && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-mono-tech">
                <span>{modalRes.num_modes} modos</span>
                <span>{modalRes.solve_time_ms.toFixed(1)} ms</span>
              </div>
              <div className="max-h-44 overflow-auto rounded border border-[var(--border-subtle)]">
                <table className="w-full text-left font-mono-tech text-[10px]">
                  <thead className="bg-[var(--bg-app)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-1.5 py-1">#</th>
                      <th className="px-1.5 py-1">Hz</th>
                      <th className="px-1.5 py-1">Part. X/Y/Z</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modalRes.modes.map((m) => {
                      const active =
                        activeModeOverlay?.artifactKey === modalRes.mode_fields_key &&
                        activeModeOverlay.modeIndex === m.mode_index;
                      return (
                        <tr
                          key={m.mode_index}
                          onClick={() => {
                            setActiveModeOverlay({
                              artifactKey: modalRes.mode_fields_key,
                              modeIndex: m.mode_index,
                              label: `Modo ${m.mode_index}: ${m.frequency_hz.toFixed(2)} Hz`,
                              isBuckling: false,
                            });
                            setViewportMode("results");
                          }}
                          className={`cursor-pointer border-t border-[var(--border-subtle)] transition-colors ${
                            active
                              ? "bg-sky-500/20 text-sky-200"
                              : "hover:bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <td className="px-1.5 py-1">{m.mode_index}</td>
                          <td className="px-1.5 py-1 font-semibold">
                            {m.frequency_hz.toFixed(2)}
                          </td>
                          <td className="px-1.5 py-1 text-[var(--text-muted)]">
                            {(m.participation_x * 100).toFixed(0)}/
                            {(m.participation_y * 100).toFixed(0)}/
                            {(m.participation_z * 100).toFixed(0)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <Button
            size="sm"
            className="w-full"
            disabled={!activeProjectId || busy}
            onClick={() => void runBuckling()}
            data-testid="run-buckling-btn"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Calculando pandeo..." : "Calcular pandeo de Euler"}</span>
          </Button>
          {bucklingRes && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span>Factor crítico λcr:</span>
                {bucklingRes.critical_load_factor !== null ? (
                  <Badge
                    variant={
                      bucklingRes.critical_load_factor > 1.5
                        ? "success"
                        : bucklingRes.critical_load_factor > 1.0
                          ? "warning"
                          : "destructive"
                    }
                  >
                    λ = {bucklingRes.critical_load_factor.toFixed(2)}
                  </Badge>
                ) : (
                  <span className="text-[var(--text-muted)]">—</span>
                )}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                λ &lt; 1 indica pandeo bajo la carga actual (pandeo lineal elástico).
              </div>
              <div className="max-h-36 overflow-auto rounded border border-[var(--border-subtle)]">
                <table className="w-full text-left font-mono-tech text-[10px]">
                  <thead className="bg-[var(--bg-app)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-1.5 py-1">#</th>
                      <th className="px-1.5 py-1">λ</th>
                      <th className="px-1.5 py-1">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bucklingRes.modes.map((m) => {
                      const active =
                        activeModeOverlay?.artifactKey === bucklingRes.mode_fields_key &&
                        activeModeOverlay.modeIndex === m.mode_index;
                      return (
                        <tr
                          key={m.mode_index}
                          onClick={() => {
                            setActiveModeOverlay({
                              artifactKey: bucklingRes.mode_fields_key,
                              modeIndex: m.mode_index,
                              label: `Pandeo ${m.mode_index}: λ = ${m.load_factor.toFixed(2)}`,
                              isBuckling: true,
                            });
                            setViewportMode("results");
                          }}
                          className={`cursor-pointer border-t border-[var(--border-subtle)] transition-colors ${
                            active
                              ? "bg-amber-500/20 text-amber-200"
                              : "hover:bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <td className="px-1.5 py-1">{m.mode_index}</td>
                          <td className="px-1.5 py-1 font-semibold">
                            {m.load_factor.toFixed(3)}
                          </td>
                          <td className="px-1.5 py-1 text-[var(--text-muted)]">
                            {m.is_positive_load ? "Compresión" : "Inversa"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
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
