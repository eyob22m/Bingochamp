import { Link } from "react-router-dom";
import { forwardRef, memo } from "react";
import { cn } from "../lib/utils";

export function Card({
  className,
  id,
  children,
  title,
  subtitle,
  action,
}: {
  className?: string;
  id?: string;
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div id={id} className={cn("admin-card", className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            {title && <h3 className="text-base font-semibold tracking-tight text-heading sm:text-lg">{title}</h3>}
            {subtitle && <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">{subtitle}</p>}
          </div>
          {action && (
            <div className="flex min-w-0 shrink-0 flex-wrap gap-2 [&>div]:flex-wrap [&>div]:gap-2 [&>div]:max-w-full">
              {action}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  delta,
  icon,
  tone = "default",
  to,
  onClick,
}: {
  label: string;
  value: string;
  delta?: string;
  icon?: React.ReactNode;
  tone?: "default" | "success" | "warning" | "danger";
  to?: string;
  onClick?: () => void;
}) {
  const tones = {
    default: "from-surface-muted to-surface-elevated border-border",
    success: "from-success/[0.08] to-surface-elevated border-success/25",
    warning: "from-warning/[0.08] to-surface-elevated border-warning/25",
    danger: "from-error/[0.08] to-surface-elevated border-error/25",
  };
  const iconTones = {
    default: "bg-surface-muted text-muted",
    success: "bg-success/10 text-success",
    warning: "bg-warning/10 text-warning",
    danger: "bg-error/10 text-error",
  };
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted sm:text-[11px]">{label}</p>
        {icon && (
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-9 sm:w-9", iconTones[tone])}>
            {icon}
          </span>
        )}
      </div>
      <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-heading sm:mt-3 sm:text-3xl">{value}</p>
      {delta && <p className="mt-1.5 text-xs font-medium leading-relaxed text-muted">{delta}</p>}
    </>
  );

  const className = cn(
    "admin-card-hover relative overflow-hidden bg-gradient-to-br p-4 sm:p-5",
    tones[tone],
    (to || onClick) && "block transition hover:ring-2 hover:ring-primary/30",
    onClick && "cursor-pointer text-left"
  );

  if (to) {
    return (
      <Link to={to} className={className}>
        {body}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {body}
      </button>
    );
  }

  return <div className={className}>{body}</div>;
}

export function Badge({
  children,
  variant = "default",
}: {
  children: React.ReactNode;
  variant?: "default" | "success" | "warning" | "danger" | "info";
}) {
  const variants = {
    default: "border-border bg-surface-muted text-muted",
    success: "border-success/25 bg-success/10 text-success",
    warning: "border-warning/25 bg-warning/10 text-warning",
    danger: "border-error/25 bg-error/10 text-error",
    info: "border-secondary/25 bg-secondary/10 text-secondary",
  };
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold", variants[variant])}>
      {children}
    </span>
  );
}

export const Button = memo(
  forwardRef<
    HTMLButtonElement,
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: "primary" | "secondary" | "highlight" | "danger" | "ghost";
      size?: "sm" | "md";
      loading?: boolean;
    }
  >(function Button({ children, variant = "primary", size = "md", loading, className, ...props }, ref) {
  const variants = {
    primary: "bg-primary text-primary-fg shadow-soft hover:bg-primary-hover active:bg-primary-hover",
    secondary:
      "border border-border bg-surface-elevated text-fg shadow-soft hover:border-secondary/40 hover:bg-secondary/5",
    highlight: "bg-accent text-accent-fg shadow-soft hover:bg-accent-hover",
    danger: "bg-error text-white shadow-soft hover:bg-error/90",
    ghost: "text-muted hover:bg-surface-muted hover:text-fg",
  };
  const sizes = {
    sm: "min-h-touch px-4 py-2.5 text-sm rounded-xl",
    md: "min-h-touch px-5 py-3 text-sm rounded-xl",
  };
  return (
    <button
      ref={ref}
      className={cn(
        "admin-btn inline-flex select-none items-center justify-center gap-2 font-semibold disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        sizes[size],
        className
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
  })
);

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("admin-input", className)} {...props} />;
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn("admin-input", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn("admin-input min-h-[100px] resize-y", className)}
      {...props}
    />
  );
}

export function Label({ children, className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn("mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-muted", className)} {...props}>
      {children}
    </label>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
  compact,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  compact?: boolean;
}) {
  const sizes = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-5xl" };
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-black/40 backdrop-blur-sm dark:bg-black/60"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal
        className={cn(
          "relative flex w-full max-h-[92dvh] flex-col animate-slide-up rounded-t-3xl border border-border bg-surface-elevated shadow-elevated sm:rounded-2xl",
          size === "xl" ? "sm:max-h-[min(92vh,900px)]" : "sm:max-h-[min(90vh,680px)]",
          compact ? "p-4" : "p-5 sm:p-6",
          sizes[size]
        )}
      >
        <h2 className={cn("shrink-0 font-semibold tracking-tight text-heading", compact ? "text-base" : "text-lg")}>
          {title}
        </h2>
        <div
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain text-fg",
            compact
              ? "mt-3 max-h-[50dvh] sm:max-h-[52vh]"
              : size === "xl"
                ? "mt-4 max-h-[70dvh] sm:max-h-[72vh]"
                : "mt-4 max-h-[58dvh] sm:max-h-[60vh]"
          )}
        >
          {children}
        </div>
        {footer && (
          <div className={cn("shrink-0 border-t border-border pt-3", compact ? "mt-3" : "mt-4 pt-4")}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="admin-table-wrap overflow-x-auto">
      <table className="admin-table">{children}</table>
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-muted/40 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-muted text-2xl shadow-soft">
        📭
      </div>
      <p className="font-semibold text-heading">{title}</p>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex animate-slide-up flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-heading sm:text-2xl lg:text-3xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{description}</p>}
      </div>
      {action && (
        <div className="flex w-full min-w-0 shrink-0 flex-wrap gap-2 sm:w-auto [&>div]:flex-wrap [&>div]:gap-2 [&>div]:max-w-full">
          {action}
        </div>
      )}
    </div>
  );
}

export function LoadingPage() {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4">
      <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-primary/30 border-t-primary" />
      <p className="text-sm text-muted">Loading…</p>
    </div>
  );
}

/** Non-blocking table placeholder while list data loads. */
export function TableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="admin-table-wrap overflow-hidden rounded-xl border border-border">
      <div className="grid gap-0">
        <div
          className="grid gap-3 border-b border-border bg-surface-muted/50 px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }, (_, i) => (
            <div key={i} className="h-3 animate-pulse rounded bg-surface-muted" />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div
            key={r}
            className="grid gap-3 border-b border-border/60 px-4 py-3 last:border-0"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }, (_, c) => (
              <div
                key={c}
                className="h-3.5 animate-pulse rounded bg-surface-muted/80"
                style={{ animationDelay: `${(r * cols + c) * 40}ms` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="admin-card flex flex-col items-center py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-error/10 text-error">
        !
      </div>
      <p className="text-lg font-semibold text-heading">Something went wrong</p>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      {onRetry && (
        <Button className="mt-5" variant="secondary" onClick={onRetry}>Try again</Button>
      )}
    </div>
  );
}

export function Divider() {
  return <hr className="my-6 border-border" />;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted">{children}</h4>
  );
}
