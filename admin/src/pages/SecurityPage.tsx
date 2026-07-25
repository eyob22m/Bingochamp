import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ClipboardList,
  History,
  LayoutDashboard,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldOff,
  UserX,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { formatDate, formatRelative, cn } from "../lib/utils";
import { RequirePermission } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LoadingPage,
  PageHeader,
  StatCard,
} from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";

type Tab = "overview" | "login" | "fraud" | "suspicious" | "rate-limits" | "suspensions" | "audit";

interface SecurityEvent {
  id: string;
  type: string;
  severity: string;
  message: string;
  playerId?: string;
  adminId?: string;
  ip?: string;
  createdAt: number;
}

interface SuspendedUser {
  playerId: string;
  reason: string;
  suspendedBy: string;
  suspendedAt: number;
}

interface AuditLog {
  id: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  ip?: string;
  createdAt: number;
}

interface SecurityData {
  loginHistory: SecurityEvent[];
  fraudAlerts: SecurityEvent[];
  suspiciousActivity: SecurityEvent[];
  rateLimitEvents: SecurityEvent[];
  events: SecurityEvent[];
  auditLogs: AuditLog[];
  suspended: SuspendedUser[];
}

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  login: "Login history",
  fraud: "Fraud alerts",
  suspicious: "Suspicious activity",
  "rate-limits": "Rate limits",
  suspensions: "Suspensions",
  audit: "Audit log",
};

const VALID_TABS = new Set<Tab>(Object.keys(TAB_LABELS) as Tab[]);

function isTab(value: string | null): value is Tab {
  return value !== null && VALID_TABS.has(value as Tab);
}

function severityVariant(s: string) {
  return s === "high" ? "danger" : s === "medium" ? "warning" : "default";
}

function eventTypeBadge(type: string) {
  const map: Record<string, "success" | "warning" | "danger" | "info" | "default"> = {
    login: "success",
    failed_login: "warning",
    fraud_alert: "danger",
    rate_limit: "danger",
    suspension: "danger",
  };
  return map[type] ?? "default";
}

export function SecurityPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const [data, setData] = useState<SecurityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>(() => (isTab(tabParam) ? tabParam : "overview"));
  const requestRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const setTabAndUrl = useCallback(
    (next: Tab) => {
      setTab(next);
      setSearchParams(next === "overview" ? {} : { tab: next }, { replace: true });
    },
    [setSearchParams]
  );

  useEffect(() => {
    if (isTab(tabParam) && tabParam !== tab) setTab(tabParam);
    if (!tabParam && tab !== "overview") setTab("overview");
  }, [tabParam, tab]);

  const load = useCallback(() => {
    const requestId = ++requestRef.current;
    if (!hasLoadedRef.current) setLoading(true);
    setError(null);
    void api
      .security()
      .then((d) => {
        if (requestId !== requestRef.current) return;
        hasLoadedRef.current = true;
        setData(d as unknown as SecurityData);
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
      failedLogins: data?.loginHistory.filter((e) => e.type === "failed_login").length ?? 0,
      logins: data?.loginHistory.length ?? 0,
      fraud: data?.fraudAlerts.length ?? 0,
      suspicious: data?.suspiciousActivity.length ?? 0,
      rateLimits: data?.rateLimitEvents.length ?? 0,
      suspended: data?.suspended.length ?? 0,
      audit: data?.auditLogs.length ?? 0,
    }),
    [data]
  );

  const tabCounts: Record<Tab, number> = useMemo(
    () => ({
      overview: 0,
      login: stats.logins,
      fraud: stats.fraud,
      suspicious: stats.suspicious,
      "rate-limits": stats.rateLimits,
      suspensions: stats.suspended,
      audit: stats.audit,
    }),
    [stats]
  );

  const eventColumns: Column<SecurityEvent>[] = [
    {
      key: "type",
      header: "Type",
      sortable: true,
      sortValue: (r) => r.type,
      render: (r) => <Badge variant={eventTypeBadge(r.type)}>{r.type.replace(/_/g, " ")}</Badge>,
    },
    {
      key: "severity",
      header: "Severity",
      sortable: true,
      sortValue: (r) => r.severity,
      render: (r) => <Badge variant={severityVariant(r.severity)}>{r.severity}</Badge>,
    },
    {
      key: "message",
      header: "Details",
      render: (r) => (
        <div>
          <p className="max-w-md text-sm text-fg">{r.message}</p>
          {r.playerId && (
            <Link to={`/users?q=${encodeURIComponent(r.playerId)}`} className="mt-0.5 inline-block font-mono text-[10px] text-secondary hover:underline">
              {r.playerId}
            </Link>
          )}
          {r.ip && <p className="mt-0.5 font-mono text-[10px] text-muted">IP {r.ip}</p>}
        </div>
      ),
    },
    {
      key: "when",
      header: "When",
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => (
        <div>
          <p className="text-xs">{formatRelative(r.createdAt)}</p>
          <p className="text-[10px] text-muted">{formatDate(r.createdAt)}</p>
        </div>
      ),
    },
  ];

  const auditColumns: Column<AuditLog>[] = [
    { key: "admin", header: "Administrator", sortable: true, sortValue: (r) => r.adminEmail, render: (r) => r.adminEmail },
    { key: "action", header: "Action", sortable: true, sortValue: (r) => r.action, render: (r) => <Badge variant="info">{r.action.replace(/_/g, " ")}</Badge> },
    { key: "target", header: "Target", render: (r) => <span className="font-mono text-xs">{r.targetType}/{r.targetId}</span> },
    { key: "ip", header: "IP", render: (r) => <span className="font-mono text-[10px] text-muted">{r.ip ?? "—"}</span> },
    { key: "when", header: "When", sortable: true, sortValue: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
  ];

  const suspensionColumns: Column<SuspendedUser>[] = [
    {
      key: "player",
      header: "Player",
      sortable: true,
      sortValue: (r) => r.playerId,
      render: (r) => (
        <Link to={`/users?q=${encodeURIComponent(r.playerId)}`} className="font-mono text-xs text-secondary hover:underline">
          {r.playerId}
        </Link>
      ),
    },
    { key: "reason", header: "Reason", render: (r) => r.reason },
    { key: "by", header: "Suspended by", render: (r) => <span className="font-mono text-[10px]">{r.suspendedBy}</span> },
    { key: "when", header: "When", sortable: true, sortValue: (r) => r.suspendedAt, render: (r) => formatDate(r.suspendedAt) },
  ];

  if (loading && !hasLoadedRef.current) return <LoadingPage />;
  if (error && !data) {
    return (
      <RequirePermission permission="*.read">
        <PageHeader title="Security Center" description="Login history, fraud alerts, suspicious activity, rate limits, suspensions, and audit logs" />
        <ErrorState message={error} onRetry={load} />
      </RequirePermission>
    );
  }
  if (!data) return <LoadingPage />;

  return (
    <RequirePermission permission="*.read">
      <PageHeader
        title="Security Center"
        description="Login history, fraud alerts, suspicious activity, rate limits, suspensions, and audit logs"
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
          label="Failed logins"
          value={String(stats.failedLogins)}
          delta={`${stats.logins} total login events`}
          tone={stats.failedLogins > 0 ? "warning" : "default"}
          onClick={() => setTabAndUrl("login")}
        />
        <StatCard
          label="Fraud alerts"
          value={String(stats.fraud)}
          tone={stats.fraud > 0 ? "danger" : "default"}
          icon={<ShieldAlert className="h-4 w-4" />}
          onClick={() => setTabAndUrl("fraud")}
        />
        <StatCard
          label="Rate-limit events"
          value={String(stats.rateLimits)}
          tone={stats.rateLimits > 0 ? "danger" : "default"}
          icon={<Zap className="h-4 w-4" />}
          onClick={() => setTabAndUrl("rate-limits")}
        />
        <StatCard
          label="Suspended accounts"
          value={String(stats.suspended)}
          tone={stats.suspended > 0 ? "warning" : "success"}
          icon={<UserX className="h-4 w-4" />}
          onClick={() => setTabAndUrl("suspensions")}
        />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTabAndUrl(t)}
            className={`admin-pill gap-1.5 px-4 py-2 ${tab === t ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
          >
            {t === "overview" && <LayoutDashboard className="h-3.5 w-3.5" />}
            {t === "login" && <History className="h-3.5 w-3.5" />}
            {t === "fraud" && <ShieldAlert className="h-3.5 w-3.5" />}
            {t === "suspicious" && <AlertTriangle className="h-3.5 w-3.5" />}
            {t === "rate-limits" && <Zap className="h-3.5 w-3.5" />}
            {t === "suspensions" && <ShieldOff className="h-3.5 w-3.5" />}
            {t === "audit" && <ClipboardList className="h-3.5 w-3.5" />}
            {TAB_LABELS[t]}
            {t !== "overview" && tabCounts[t] > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                  t === "fraud" || t === "rate-limits"
                    ? "bg-error/20 text-error"
                    : t === "suspensions"
                      ? "bg-warning/20 text-warning"
                      : "bg-surface-muted text-muted"
                )}
              >
                {tabCounts[t]}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Recent suspicious activity" subtitle="Failed logins and high-severity events">
            <DataTable
              data={data.suspiciousActivity.slice(0, 8)}
              columns={eventColumns}
              pageSize={8}
              hideToolbar
              emptyTitle="No suspicious activity"
            />
            <ButtonLink onClick={() => setTabAndUrl("suspicious")} label="View all suspicious activity →" />
          </Card>
          <Card title="Account suspensions" subtitle="Players blocked from the platform">
            <DataTable
              data={data.suspended}
              columns={suspensionColumns}
              pageSize={8}
              hideToolbar
              emptyTitle="No suspended accounts"
            />
            <div className="mt-4 flex flex-wrap gap-4">
              <ButtonLink onClick={() => setTabAndUrl("suspensions")} label="All suspensions →" />
              <Link to="/users" className="text-sm font-semibold text-secondary hover:underline">
                Manage in User Management →
              </Link>
            </div>
          </Card>
          <Card title="Latest admin actions" subtitle="Administrator audit trail" className="lg:col-span-2">
            <DataTable
              data={data.auditLogs.slice(0, 10)}
              columns={auditColumns}
              pageSize={10}
              hideToolbar
              emptyTitle="No audit entries"
            />
            <div className="mt-4 flex flex-wrap gap-4">
              <ButtonLink onClick={() => setTabAndUrl("audit")} label="Full audit log →" />
              <Link to="/admins?tab=activity" className="text-sm font-semibold text-secondary hover:underline">
                Activity logs →
              </Link>
            </div>
          </Card>
        </div>
      )}

      {tab === "login" && (
        <Card title="Login history" subtitle="Successful and failed administrator sign-ins">
          <DataTable
            data={data.loginHistory}
            columns={eventColumns}
            pageSize={15}
            searchFn={(r, q) =>
              r.message.toLowerCase().includes(q) ||
              r.type.includes(q) ||
              (r.ip?.includes(q) ?? false)
            }
            searchPlaceholder="Search login history…"
            emptyTitle="No login events recorded"
          />
        </Card>
      )}

      {tab === "fraud" && (
        <Card title="Fraud alerts" subtitle="Large balance adjustments and flagged financial activity">
          <DataTable
            data={data.fraudAlerts}
            columns={eventColumns}
            pageSize={15}
            searchFn={(r, q) =>
              r.message.toLowerCase().includes(q) ||
              (r.playerId?.toLowerCase().includes(q) ?? false)
            }
            searchPlaceholder="Search fraud alerts…"
            emptyTitle="No fraud alerts"
            emptyDescription="Alerts appear for large manual balance adjustments (≥ 1000 ETB)"
          />
        </Card>
      )}

      {tab === "suspicious" && (
        <Card title="Suspicious activity" subtitle="Failed logins and high-severity security events">
          <DataTable
            data={data.suspiciousActivity}
            columns={eventColumns}
            pageSize={15}
            searchFn={(r, q) =>
              r.message.toLowerCase().includes(q) ||
              r.type.includes(q) ||
              (r.ip?.includes(q) ?? false)
            }
            searchPlaceholder="Search events…"
            emptyTitle="No suspicious activity"
          />
        </Card>
      )}

      {tab === "rate-limits" && (
        <Card title="Rate-limit events" subtitle="Triggered after 5 failed logins from the same IP in 15 minutes">
          <DataTable
            data={data.rateLimitEvents}
            columns={eventColumns}
            pageSize={15}
            searchFn={(r, q) =>
              r.message.toLowerCase().includes(q) ||
              (r.ip?.includes(q) ?? false)
            }
            searchPlaceholder="Search rate-limit events…"
            emptyTitle="No rate-limit events"
            emptyDescription="Rate limits trigger on repeated failed admin login attempts"
          />
        </Card>
      )}

      {tab === "suspensions" && (
        <Card title="Account suspensions" subtitle="Players blocked from games and wallet access">
          <DataTable
            data={data.suspended}
            columns={suspensionColumns}
            pageSize={15}
            searchFn={(r, q) => r.playerId.includes(q) || r.reason.toLowerCase().includes(q)}
            searchPlaceholder="Search suspensions…"
            emptyTitle="No suspended accounts"
          />
          <Link to="/users" className="mt-4 inline-flex text-sm font-semibold text-secondary hover:underline">
            Suspend or reactivate players →
          </Link>
        </Card>
      )}

      {tab === "audit" && (
        <Card title="Administrator audit log" subtitle="All privileged actions performed by admins">
          <DataTable
            data={data.auditLogs}
            columns={auditColumns}
            pageSize={15}
            searchFn={(r, q) => r.adminEmail.includes(q) || r.action.includes(q) || r.targetId.includes(q)}
            searchPlaceholder="Search audit log…"
            emptyTitle="No audit entries"
          />
        </Card>
      )}
    </RequirePermission>
  );
}

function ButtonLink({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="mt-4 text-sm font-semibold text-secondary hover:underline">
      {label}
    </button>
  );
}
