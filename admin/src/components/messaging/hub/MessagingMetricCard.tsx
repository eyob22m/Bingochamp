import type { LucideIcon } from "lucide-react";
import { cn } from "../../../lib/utils";

type MetricTone = "default" | "primary" | "success" | "warning" | "danger" | "muted";

const toneStyles: Record<MetricTone, { icon: string; ring: string; value: string }> = {
  default: {
    icon: "bg-surface-muted text-muted",
    ring: "from-surface-muted/80 to-transparent",
    value: "text-heading",
  },
  primary: {
    icon: "bg-primary/15 text-primary",
    ring: "from-primary/20 to-transparent",
    value: "text-heading",
  },
  success: {
    icon: "bg-success/15 text-success",
    ring: "from-success/20 to-transparent",
    value: "text-heading",
  },
  warning: {
    icon: "bg-warning/15 text-warning",
    ring: "from-warning/20 to-transparent",
    value: "text-heading",
  },
  danger: {
    icon: "bg-error/15 text-error",
    ring: "from-error/20 to-transparent",
    value: "text-heading",
  },
  muted: {
    icon: "bg-surface-muted text-subtle",
    ring: "from-surface-muted/60 to-transparent",
    value: "text-muted",
  },
};

export function MessagingMetricCard({
  label,
  value,
  delta,
  hint,
  icon: Icon,
  tone = "default",
  loading,
  className,
}: {
  label: string;
  value: string;
  delta?: string;
  hint?: string;
  icon: LucideIcon;
  tone?: MetricTone;
  loading?: boolean;
  className?: string;
}) {
  const styles = toneStyles[tone];

  if (loading) {
    return (
      <div
        className={cn(
          "relative overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 p-5 shadow-card backdrop-blur-sm",
          className
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="h-10 w-10 animate-pulse rounded-xl bg-surface-muted" />
          <div className="h-4 w-16 animate-pulse rounded bg-surface-muted" />
        </div>
        <div className="mt-4 h-8 w-24 animate-pulse rounded-lg bg-surface-muted" />
        <div className="mt-2 h-3 w-32 animate-pulse rounded bg-surface-muted/80" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 p-5 shadow-card backdrop-blur-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-elevated",
        className
      )}
    >
      <div
        className={cn(
          "pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br opacity-60 blur-2xl transition group-hover:opacity-80",
          styles.ring
        )}
      />
      <div className="relative flex items-start justify-between gap-3">
        <span className={cn("flex h-11 w-11 items-center justify-center rounded-xl", styles.icon)}>
          <Icon className="h-5 w-5" />
        </span>
        {delta && (
          <span className="rounded-full border border-border/80 bg-surface-muted/50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
            {delta}
          </span>
        )}
      </div>
      <p className={cn("relative mt-4 text-3xl font-bold tabular-nums tracking-tight", styles.value)}>
        {value}
      </p>
      <p className="relative mt-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted">{label}</p>
      {hint && <p className="relative mt-2 text-xs leading-relaxed text-subtle">{hint}</p>}
    </div>
  );
}
