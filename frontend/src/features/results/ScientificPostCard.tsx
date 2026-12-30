import { Activity, FileText } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  useFemHistogramQuery,
  useFemPathPlotMutation,
  useGeometriesQuery,
} from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useT } from "@/i18n/useT";
import { usePostProcessStore } from "@/stores/postProcessStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export interface ScientificPostCardProps {
  jobId: string;
  loadCaseId: string;
}

export function ScientificPostCard({ jobId, loadCaseId }: ScientificPostCardProps) {
  const t = useT();
  const { activeProjectId, activeGeometryId } = useWorkspaceStore();
  const scalarField = usePostProcessStore((s) => s.scalarField);
  const measurePoints = usePostProcessStore((s) => s.measurePoints);

  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;

  const histQuery = useFemHistogramQuery(jobId, loadCaseId, scalarField, true);
  const pathMutation = useFemPathPlotMutation();

  const histData = (histQuery.data?.bins ?? []).map((b) => ({
    bin: b.bin_start.toPrecision(3),
    count: b.count,
  }));

  const handleComputePath = () => {
    let pointA: [number, number, number] = [0, 0, 0];
    let pointB: [number, number, number] = [1, 0, 0];
    if (measurePoints.length >= 2) {
      pointA = measurePoints[0].basePos;
      pointB = measurePoints[1].basePos;
    } else if (activeGeometry) {
      const lo = activeGeometry.diagnostics.bounds.min_corner;
      const hi = activeGeometry.diagnostics.bounds.max_corner;
      const c = activeGeometry.diagnostics.bounds.center;
      pointA = [lo[0], c[1], c[2]];
      pointB = [hi[0], c[1], c[2]];
    }
    void pathMutation.mutateAsync({
      jobId,
      loadCaseId,
      field: scalarField,
      point_a: pointA,
      point_b: pointB,
      n_samples: 36,
    });
  };

  return (
    <Card className="space-y-2 text-[11px]" data-testid="scientific-post-card">
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{t("scientificPostTitle")}</CardTitle>
        <a
          href={`/api/v1/jobs/${jobId}/report.html`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] hover:bg-slate-800"
        >
          <FileText className="h-3 w-3" aria-hidden="true" />
          <span>{t("htmlReportBtn")}</span>
        </a>
      </div>

      {histData.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] text-[var(--text-muted)]">
            Histograma: {scalarField} ({histQuery.data?.unit})
          </div>
          <div className="h-24 w-full">
            <ResponsiveContainer width="100%" height={90}>
              <BarChart data={histData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#253142" />
                <XAxis dataKey="bin" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 9 }} width={28} />
                <Tooltip />
                <Bar dataKey="count" fill="#22c55e" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full h-7 text-[11px]"
        onClick={handleComputePath}
        disabled={pathMutation.isPending}
        data-testid="path-plot-btn"
      >
        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{pathMutation.isPending ? "..." : t("pathPlotBtn")}</span>
      </Button>

      {pathMutation.data && (
        <div className="h-28 w-full">
          <ResponsiveContainer width="100%" height={105}>
            <LineChart data={pathMutation.data.points}>
              <CartesianGrid strokeDasharray="3 3" stroke="#253142" />
              <XAxis
                dataKey="distance"
                tick={{ fontSize: 9 }}
                tickFormatter={(v) => Number(v).toFixed(1)}
              />
              <YAxis tick={{ fontSize: 9 }} width={34} />
              <Tooltip />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#38bdf8"
                dot={false}
                strokeWidth={2}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
