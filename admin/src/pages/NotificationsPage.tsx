import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, CreditCard, Radio, RefreshCw, ShieldAlert, Wallet } from "lucide-react";
import { api } from "../lib/api";
import { cn, formatRelative } from "../lib/utils";
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, StatCard } from "../components/ui";
import { RequirePermission } from "../lib/permissions";

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  level: string;
  createdAt: number;
  href?: string;
}

type Filter = "all" | "deposit" | "withdrawal" | "security" | "alert" | "game";

const FILTER_LABELS: Record<Filter, string> = {
  all: "All",
  deposit: "Deposits",
  withdrawal: "Withdrawals",
  security: "Security",
  alert: "System alerts",
  game: "Games",
};

const VALID_FILTERS = new Set<Filter>(Object.keys(FILTER_LABELS) as Filter[]);

function isFilter(value: string | null): value is Filter {
  return value !== null && VALID_FILTERS.has(value as Filter);
}

function levelVariant(l: string) {
  return l === "danger" ? "danger" : l === "warning" ? "warning" : l === "info" ? "info" : "default";
}

function matchesFilter(item: Notification, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "alert") return item.type === "alert";
  return item.type === filter;
}

export function NotificationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filterParam = searchParams.get("filter");
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>(() => (isFilter(filterParam) ? filterParam : "all"));
  const [query, setQuery] = useState("");
  const requestRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const setFilterAndUrl = useCallback(
    (next: Filter) => {
      setFilter(next);
      setSearchParams(next === "all" ? {} : { filter: next }, { replace: true });
    },
    [setSearchParams]
  );

  useEffect(() => {
    if (isFilter(filterParam) && filterParam !== filter) setFilter(filterParam);
    if (!filterParam && filter !== "all") setFilter("all");
  }, [filterParam, filter]);

  const load = useCallback(() => {
    const requestId = ++requestRef.current;
    if (!hasLoadedRef.current) setLoading(true);
    setError(null);
    void api
      .notifications()
      .then((data) => {
        if (requestId !== requestRef.current) return;
        hasLoadedRef.current = true;
        setItems(data as Notification[]);
        setError(null);
        setLastUpdated(Date.now());
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load");
      })
      .finally(() => {
        if (requestId !== requestRef.current) return;
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const stats = useMemo(
    () => ({
      deposits: items.filter((n) => n.type === "deposit").length,
      withdrawals: items.filter((n) => n.type === "withdrawal").length,
      security: items.filter((n) => n.type === "security").length,
      alerts: items.filter((n) => n.type === "alert").length,
      actionable: items.filter((n) => n.level !== "info").length,
    }),
    [items]
  );

  const filterCounts = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(FILTER_LABELS) as Filter[]).map((f) => [
          f,
          f === "all" ? items.length : items.filter((n) => matchesFilter(n, f)).length,
        ])
      ) as Record<Filter, number>,
    [items]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((n) => {
      if (!matchesFilter(n, filter)) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        n.type.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  if (loading && !hasLoadedRef.current) {
    return (
      <RequirePermission permission="*.read">
        <PageHeader title="Notifications" description="Pending approvals, alerts, and security events" />
        <Card>
          <div className="flex justify-center py-12">
            <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary/30 border-t-primary" />
          </div>
        </Card>
      </RequirePermission>
    );
  }

  if (error && !hasLoadedRef.current) {
    return (
      <RequirePermission permission="*.read">
        <PageHeader title="Notifications" description="Pending approvals, alerts, and security events" />
        <ErrorState message={error} onRetry={load} />
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="*.read">
      <PageHeader
        title="Notifications"
        description="Pending approvals, alerts, and security events"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {lastUpdated && (
              <span className="hidden text-xs text-muted sm:inline">
                Updated {formatRelative(lastUpdated)}
              </span>
            )}
            <span className="admin-pill admin-pill-active gap-1.5">
              <Radio className="h-3 w-3 animate-pulse" />
              30s refresh
            </span>
            <Button variant="secondary" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
          </div>
        }
      />

      {error && (
        <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
          Refresh error: {error}
        </p>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Actionable"
          value={String(stats.actionable)}
          delta={`${items.length} total notifications`}
          tone={stats.actionable > 0 ? "warning" : "success"}
          onClick={() => setFilterAndUrl("all")}
        />
        <StatCard
          label="Pending deposits"
          value={String(stats.deposits)}
          tone={stats.deposits > 0 ? "warning" : "default"}
          icon={<CreditCard className="h-4 w-4" />}
          onClick={() => setFilterAndUrl("deposit")}
        />
        <StatCard
          label="Pending withdrawals"
          value={String(stats.withdrawals)}
          tone={stats.withdrawals > 0 ? "warning" : "default"}
          icon={<Wallet className="h-4 w-4" />}
          onClick={() => setFilterAndUrl("withdrawal")}
        />
        <StatCard
          label="Security events"
          value={String(stats.security)}
          tone={stats.security > 0 ? "danger" : "default"}
          icon={<ShieldAlert className="h-4 w-4" />}
          onClick={() => setFilterAndUrl("security")}
        />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(FILTER_LABELS) as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilterAndUrl(f)}
            className={cn(
              "admin-pill gap-1.5 px-4 py-2",
              filter === f ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"
            )}
          >
            {f === "alert" && <AlertTriangle className="h-3.5 w-3.5" />}
            {FILTER_LABELS[f]}
            <span className="tabular-nums text-subtle">({filterCounts[f]})</span>
          </button>
        ))}
      </div>

      <Card>
        <div className="mb-4">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notifications…"
            className="sm:max-w-sm"
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={items.length === 0 ? "No notifications" : "No matching notifications"}
            description={
              items.length === 0
                ? "You're all caught up."
                : "Try another filter or search term."
            }
          />
        ) : (
          <div className="space-y-2">
            {filtered.map((n) => {
              const inner = (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-fg">{n.title}</p>
                      <Badge variant={levelVariant(n.level)}>{n.type}</Badge>
                      {n.level !== "info" && (
                        <Badge variant={levelVariant(n.level)}>{n.level}</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted">{n.message}</p>
                    <p className="mt-1 text-xs text-subtle">{formatRelative(n.createdAt)}</p>
                  </div>
                  {n.href && (
                    <span className="shrink-0 text-sm font-semibold text-secondary">View →</span>
                  )}
                </>
              );

              if (n.href) {
                return (
                  <Link
                    key={n.id}
                    to={n.href}
                    className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted/30 px-4 py-3 transition hover:border-secondary/30 hover:bg-surface-muted/60"
                  >
                    {inner}
                  </Link>
                );
              }

              return (
                <div
                  key={n.id}
                  className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted/30 px-4 py-3"
                >
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </RequirePermission>
  );
}
