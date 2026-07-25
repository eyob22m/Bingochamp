interface StatusBannerProps {
  title: string;
  description?: string;
  variant?: "info" | "warning" | "success" | "live";
  compact?: boolean;
}

export function StatusBanner({ title, description, variant = "info", compact }: StatusBannerProps) {
  const styles = {
    info: "border-white/10 bg-white/[0.05] text-heading backdrop-blur-md",
    warning: "border-accent/30 bg-accent/10 text-heading backdrop-blur-md shadow-glow-accent-sm",
    success: "border-primary/30 bg-primary/10 text-heading backdrop-blur-md shadow-glow-sm",
    live: "border-primary/35 bg-primary/10 text-heading backdrop-blur-md shadow-glow-sm neo-pill-live",
  };

  if (compact) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${styles[variant]}`}
      >
        {variant === "live" && (
          <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
        )}
        <span>{title}</span>
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border px-4 py-3 ${styles[variant]}`}>
      <div className="flex items-start gap-2.5">
        {variant === "live" && (
          <span className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-primary shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
        )}
        <div className="min-w-0">
          <p className="text-sm font-black">{title}</p>
          {description && (
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p>
          )}
        </div>
      </div>
    </div>
  );
}
