export function MessagingDashboardSkeleton() {
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-[132px] animate-pulse rounded-2xl border border-border/50 bg-surface-muted/40"
          />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-80 animate-pulse rounded-2xl border border-border/50 bg-surface-muted/40 lg:col-span-2" />
        <div className="h-72 animate-pulse rounded-2xl border border-border/50 bg-surface-muted/40" />
        <div className="h-72 animate-pulse rounded-2xl border border-border/50 bg-surface-muted/40" />
      </div>
    </div>
  );
}
