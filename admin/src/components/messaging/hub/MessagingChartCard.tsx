import type { ReactNode } from "react";
import { cn } from "../../../lib/utils";

export function MessagingChartCard({
  title,
  subtitle,
  action,
  children,
  className,
  loading,
  empty,
  emptyMessage = "No data for this period",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  loading?: boolean;
  empty?: boolean;
  emptyMessage?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/75 shadow-card backdrop-blur-sm transition duration-300",
        className
      )}
    >
      <div className="flex flex-col gap-2 border-b border-border/50 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-base font-semibold tracking-tight text-heading">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-muted sm:text-sm">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="p-4 sm:p-5">
        {loading ? (
          <div className="flex h-64 flex-col justify-center gap-3">
            <div className="h-4 w-1/3 animate-pulse rounded bg-surface-muted" />
            <div className="h-48 animate-pulse rounded-xl bg-surface-muted/70" />
          </div>
        ) : empty ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-surface-muted/20 px-6 text-center">
            <p className="text-sm font-medium text-muted">{emptyMessage}</p>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
