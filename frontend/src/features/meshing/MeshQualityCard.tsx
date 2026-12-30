import { Eye } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useMeshQualityQuery } from "@/api/queries";
import type { MeshQualityMetricKey } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { NativeSelect } from "@/components/ui/select";
import { useT } from "@/i18n/useT";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface MeshQualityCardProps {
  meshId: string;
  compact?: boolean;
}

export function MeshQualityCard({ meshId, compact = false }: MeshQualityCardProps) {
  const t = useT();
  const meshQualityMapActive = useWorkspaceStore((s) => s.meshQualityMapActive);
  const meshQualityMetric = useWorkspaceStore((s) => s.meshQualityMetric);
  const setMeshQualityMapActive = useWorkspaceStore((s) => s.setMeshQualityMapActive);
  const setMeshQualityMetric = useWorkspaceStore((s) => s.setMeshQualityMetric);

  const qualityQuery = useMeshQualityQuery(meshId);
  const report = qualityQuery.data;

  const metricSummary = report
    ? report[meshQualityMetric]
    : null;

  const chartData = (metricSummary?.histogram ?? []).map((bin) => ({
    range: `${bin.bin_start.toFixed(2)}`,
    count: bin.count,
  }));

  const sjMin = report?.scaled_jacobian.min_value ?? null;
  const arMax = report?.aspect_ratio.max_value ?? null;
  const poorPct = report?.poor_element_percent ?? 0;

  return (
    <div
      data-testid="mesh-quality-card"
      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 space-y-2 text-[11px]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 font-medium">
          <span>{t("meshQualityTitle")}</span>
          <HelpTip topic={t("meshQualityTitle")} text={t("helpMeshQualityMap")} />
        </div>
        {report && (
          <Badge variant={poorPct > 5 ? "warning" : "success"}>
            {t("meshQualityPoorLabel")}: {poorPct.toFixed(1)}%
          </Badge>
        )}
      </div>

      {report && (
        <div className="grid grid-cols-3 gap-1 font-mono-tech text-[10px] text-[var(--text-muted)]">
          <span>J_min: {sjMin?.toFixed(3)}</span>
          <span>AR_max: {arMax?.toFixed(2)}</span>
          <span>n: {report.element_count}</span>
        </div>
      )}

      {!compact && report && (
        <div className="space-y-1.5">
          <NativeSelect
            value={meshQualityMetric}
            onChange={(e) =>
              setMeshQualityMetric(e.target.value as MeshQualityMetricKey)
            }
            aria-label={t("meshQualityTitle")}
          >
            <option value="scaled_jacobian">{t("metricScaledJacobian")}</option>
            <option value="aspect_ratio">{t("metricAspectRatio")}</option>
            <option value="element_size">{t("metricElementSize")}</option>
          </NativeSelect>
          <div className="h-24 w-full">
            <ResponsiveContainer width="100%" height={90}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#253142" />
                <XAxis dataKey="range" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 9 }} width={28} />
                <Tooltip />
                <Bar dataKey="count" fill="#38bdf8" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <Button
        type="button"
        variant={meshQualityMapActive ? "default" : "outline"}
        size="sm"
        className="w-full h-7 text-[11px]"
        onClick={() => setMeshQualityMapActive(!meshQualityMapActive)}
        data-testid="mesh-quality-map-btn"
      >
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        <span>
          {meshQualityMapActive ? t("meshQualityMapClose") : t("meshQualityMapBtn")}
        </span>
      </Button>
    </div>
  );
}
