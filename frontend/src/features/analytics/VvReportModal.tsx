import { CheckCircle2, ShieldCheck, X } from "lucide-react";
import { useState } from "react";

import { apiClient } from "@/api/apiClient";
import type { VvReportResponse } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function VvReportModal() {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<VvReportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runReport = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.fetchVvBenchmarks();
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al ejecutar suite V&V.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          if (!report && !busy) void runReport();
        }}
        data-testid="open-vv-modal-btn"
      >
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
        <span>V&amp;V</span>
      </Button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Suite de Verificación y Validación (V&V)"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 text-xs shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold">
                  Verificación y Validación (V&amp;V) y Madurez de Módulos
                </h2>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void runReport()}
                data-testid="run-vv-suite-btn"
              >
                {busy ? "Ejecutando benchmarks..." : "Re-ejecutar suite V&V"}
              </Button>
              {report && (
                <Badge variant={report.all_passed ? "success" : "destructive"}>
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {report.passed_count}/{report.total_count} aprobados
                  </span>
                </Badge>
              )}
            </div>

            {error && (
              <div className="rounded border border-red-500/40 bg-red-500/10 p-2 text-red-300">
                {error}
              </div>
            )}

            {report && (
              <>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {report.badges.map((b) => (
                    <div
                      key={b.module_id}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 space-y-1"
                    >
                      <div className="font-medium leading-tight">{b.name}</div>
                      <Badge variant={b.status === "verified" ? "success" : "warning"}>
                        {b.status === "verified" ? "Verified" : "Experimental"}
                      </Badge>
                      <div className="text-[10px] text-[var(--text-muted)]">{b.evidence}</div>
                    </div>
                  ))}
                </div>

                <div className="overflow-auto rounded border border-[var(--border-subtle)]">
                  <table className="w-full text-left font-mono-tech text-[10.5px]">
                    <thead className="bg-[var(--bg-app)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-2 py-1.5">Benchmark</th>
                        <th className="px-2 py-1.5">Cat.</th>
                        <th className="px-2 py-1.5">Analítico</th>
                        <th className="px-2 py-1.5">Numérico</th>
                        <th className="px-2 py-1.5">Error %</th>
                        <th className="px-2 py-1.5">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.cases.map((c) => (
                        <tr key={c.id} className="border-t border-[var(--border-subtle)]">
                          <td className="px-2 py-1 font-sans">{c.name}</td>
                          <td className="px-2 py-1 text-[var(--text-muted)]">{c.category}</td>
                          <td className="px-2 py-1">
                            {c.analytical_value.toExponential(3)} {c.unit}
                          </td>
                          <td className="px-2 py-1">{c.numerical_value.toExponential(3)}</td>
                          <td className="px-2 py-1">
                            {c.relative_error_pct.toFixed(3)}% (≤{c.tolerance_pct}%)
                          </td>
                          <td className="px-2 py-1">
                            <Badge variant={c.passed ? "success" : "destructive"}>
                              {c.passed ? "PASS" : "FAIL"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
