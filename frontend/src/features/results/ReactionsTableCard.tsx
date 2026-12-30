import { AlertTriangle, CheckCircle2, Download, ShieldAlert } from "lucide-react";

import type { LoadCaseReactionsResponse } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/useT";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface ReactionsTableCardProps {
  jobId: string;
  reactions: LoadCaseReactionsResponse;
}

export function ReactionsTableCard({ jobId, reactions }: ReactionsTableCardProps) {
  const t = useT();
  const setHighlightedRegionId = useStudyBuilderStore((s) => s.setHighlightedRegionId);
  const setViewportMode = useWorkspaceStore((s) => s.setViewportMode);
  const {
    showReactions,
    reactionScale,
    selectedReactionRegionId,
    setShowReactions,
    setReactionScale,
    setSelectedReactionRegionId,
  } = usePostProcessStore();

  const eq = reactions.equilibrium;
  const badgeVariant =
    eq.status === "passed"
      ? "success"
      : eq.status === "warning"
        ? "warning"
        : "destructive";
  const StatusIcon =
    eq.status === "passed"
      ? CheckCircle2
      : eq.status === "warning"
        ? AlertTriangle
        : ShieldAlert;

  const statusLabel =
    eq.status === "passed"
      ? t("eqPassed")
      : eq.status === "warning"
        ? t("eqWarning")
        : t("eqFailed");

  const handleDownloadCsv = () => {
    const a = document.createElement("a");
    a.href = `/api/v1/jobs/${jobId}/reactions.csv?load_case_id=${encodeURIComponent(
      reactions.load_case_id,
    )}`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Card className="space-y-2 text-[11px]" data-testid="reactions-table-card">
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{t("reactionsTitle")}</CardTitle>
        <Badge variant={badgeVariant} data-testid="equilibrium-status-badge">
          <StatusIcon className="h-3 w-3" aria-hidden="true" />
          <span>{statusLabel}</span>
        </Badge>
      </div>

      <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 font-mono-tech text-[10px] space-y-0.5">
        <div>
          ΔF/F = {eq.relative_force_error.toExponential(2)} · ΔM/M ={" "}
          {eq.relative_moment_error.toExponential(2)}
        </div>
        {eq.diagnostics.map((msg, idx) => (
          <div key={idx} className="font-sans text-[var(--text-muted)]">
            {msg}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="font-medium">{t("showReactionsLabel")}</span>
        <Switch
          checked={showReactions}
          onCheckedChange={setShowReactions}
          aria-label={t("showReactionsLabel")}
        />
      </div>

      {showReactions && (
        <div className="space-y-1 text-[10px]">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">{t("reactionScaleLabel")}</span>
            <span className="font-mono-tech">{reactionScale.toFixed(1)}×</span>
          </div>
          <Slider
            min={0.2}
            max={3.0}
            step={0.2}
            value={[reactionScale]}
            onValueChange={([v]) => setReactionScale(v)}
            aria-label={t("reactionScaleLabel")}
          />
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full font-mono-tech text-[9.5px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <th className="py-1 text-left">Apoyo</th>
              <th className="py-1 text-right">Rx</th>
              <th className="py-1 text-right">Ry</th>
              <th className="py-1 text-right">Rz</th>
              <th className="py-1 text-right">|R|</th>
            </tr>
          </thead>
          <tbody>
            {reactions.supports.map((s) => (
              <tr
                key={s.region_id}
                onClick={() => {
                  setSelectedReactionRegionId(s.region_id);
                  setHighlightedRegionId(s.region_id);
                  setViewportMode("setup");
                }}
                className={`border-b border-[var(--border-subtle)]/50 cursor-pointer hover:bg-sky-500/10 ${
                  selectedReactionRegionId === s.region_id ? "bg-emerald-500/15" : ""
                }`}
              >
                <td className="py-1 font-sans truncate max-w-[90px]" title={s.support_name}>
                  {s.support_name}
                </td>
                <td className="py-1 text-right">{s.force_global[0].toFixed(1)}</td>
                <td className="py-1 text-right">{s.force_global[1].toFixed(1)}</td>
                <td className="py-1 text-right">{s.force_global[2].toFixed(1)}</td>
                <td className="py-1 text-right font-semibold">
                  {s.force_magnitude.toFixed(1)}
                </td>
              </tr>
            ))}
            <tr className="font-semibold text-emerald-300 border-t border-[var(--border-subtle)]">
              <td className="py-1 font-sans">Total ({reactions.force_unit})</td>
              <td className="py-1 text-right">{reactions.total_reaction_force[0].toFixed(1)}</td>
              <td className="py-1 text-right">{reactions.total_reaction_force[1].toFixed(1)}</td>
              <td className="py-1 text-right">{reactions.total_reaction_force[2].toFixed(1)}</td>
              <td className="py-1 text-right">{reactions.total_force_magnitude.toFixed(1)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {reactions.support_sets.length > 0 && (
        <div className="text-[10px] text-[var(--text-muted)] space-y-0.5">
          {reactions.support_sets.map((st) => (
            <div key={st.set_name} className="flex justify-between font-mono-tech">
              <span className="font-sans">
                {st.set_name} ({st.support_count})
              </span>
              <span>
                |R|={st.force_magnitude.toFixed(1)} {reactions.force_unit} · |M|=
                {st.moment_magnitude.toFixed(1)} {reactions.moment_unit}
              </span>
            </div>
          ))}
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full h-7 text-[11px]"
        onClick={handleDownloadCsv}
        data-testid="download-reactions-csv-btn"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{t("reactionsCsvBtn")}</span>
      </Button>
    </Card>
  );
}
