import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useChartTheme } from "../../../../lib/chartTheme";
import type { AbTest } from "../../../../lib/messaging/engagement/types";
import { pickWinnerByRule } from "../../../../lib/messaging/engagement/abTestStore";
import { Badge } from "../../../ui";
import { Trophy } from "lucide-react";
import { cn } from "../../../../lib/utils";

const METRIC_KEYS = [
  { key: "ctr" as const, label: "CTR %", format: (v: number) => `${v.toFixed(1)}%` },
  { key: "openRate" as const, label: "Open rate %", format: (v: number) => `${v.toFixed(1)}%` },
  { key: "deposits" as const, label: "Deposits", format: (v: number) => String(v) },
  { key: "gamesJoined" as const, label: "Games joined", format: (v: number) => String(v) },
  { key: "revenue" as const, label: "Revenue (ETB)", format: (v: number) => v.toLocaleString() },
];

export function AbTestComparisonChart({ test }: { test: AbTest }) {
  const chart = useChartTheme();
  const winnerId = pickWinnerByRule(test);

  const chartData = useMemo(() => {
    return METRIC_KEYS.map((m) => {
      const row: Record<string, string | number> = { metric: m.label };
      for (const v of test.variants) {
        row[v.name] = test.metrics[v.id]?.[m.key] ?? 0;
      }
      return row;
    });
  }, [test]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {test.variants.map((v) => {
          const isWinner = winnerId === v.id;
          return (
            <div
              key={v.id}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2",
                isWinner ? "border-warning/40 bg-warning/10" : "border-border bg-surface-muted/20"
              )}
            >
              <span className="font-semibold text-heading">{v.name}</span>
              {isWinner && (
                <Badge variant="warning">
                  <Trophy className="mr-1 inline h-3 w-3" />
                  Winner
                </Badge>
              )}
              <span className="text-xs text-muted">{v.weight}% split</span>
            </div>
          );
        })}
      </div>

      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
            <XAxis dataKey="metric" tick={{ fontSize: 10, fill: chart.tick }} />
            <YAxis tick={{ fontSize: 10, fill: chart.tick }} />
            <Tooltip contentStyle={{ backgroundColor: chart.tooltipBg, border: `1px solid ${chart.tooltipBorder}`, borderRadius: 12, fontSize: 12 }} />
            <Legend />
            <Bar dataKey={test.variants[0]?.name ?? "A"} fill={chart.primary} radius={[4, 4, 0, 0]} />
            <Bar dataKey={test.variants[1]?.name ?? "B"} fill={chart.secondary} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {test.variants.map((v) => {
          const m = test.metrics[v.id];
          if (!m) return null;
          return (
            <div key={v.id} className="rounded-xl border border-border/50 bg-surface-muted/15 p-3">
              <p className="mb-2 text-sm font-semibold">{v.name}</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {METRIC_KEYS.map((mk) => (
                  <div key={mk.key}>
                    <span className="text-muted">{mk.label}</span>
                    <p className="font-bold tabular-nums text-heading">{mk.format(m[mk.key])}</p>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
