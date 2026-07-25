import { memo } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { AnimatedCounter } from "../polish/AnimatedCounter";
import { cn } from "../../../lib/utils";

export const RoiMetricCard = memo(function RoiMetricCard({
  label,
  value,
  suffix = "",
  delta,
  positive,
  loading,
}: {
  label: string;
  value: number;
  suffix?: string;
  delta?: string;
  positive?: boolean;
  loading?: boolean;
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-br from-surface-elevated/95 to-surface-muted/30 p-5 shadow-card backdrop-blur-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-elevated">
      <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-primary/5 blur-2xl transition group-hover:bg-primary/10" />
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</p>
      {loading ? (
        <div className="mt-3 h-9 w-24 animate-pulse rounded-lg bg-surface-muted" />
      ) : (
        <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-heading">
          <AnimatedCounter value={value} formatter={(n) => `${n.toLocaleString()}${suffix}`} />
        </p>
      )}
      {delta && (
        <p className={cn("mt-2 inline-flex items-center gap-1 text-xs font-medium", positive ? "text-success" : "text-error")}>
          {positive ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {delta}
        </p>
      )}
    </div>
  );
});
