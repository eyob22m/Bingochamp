import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleDollarSign,
  DoorOpen,
  Gamepad2,
  Radio,
  Server,
  Settings2,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { formatEtb, formatRelative } from "../lib/utils";
import { Badge, Card, ErrorState, LoadingPage, PageHeader, SectionTitle, StatCard } from "../components/ui";
import { RequirePermission, usePermissions } from "../lib/permissions";

interface Overview {
  activeGames: number;
  onlineUsers: number;
  totalUsers: number;
  rakeToday: number;
  netRakeToday: number;
  depositsPending: number;
  depositsToday: number;
  withdrawalsPending: number;
  withdrawalsToday: number;
  activeRooms: number;
  alerts: { id: string; level: string; message: string; createdAt?: number }[];
  systemStatus: Record<string, string>;
}

interface JackpotLiveStatus {
  enabled: boolean;
  poolEtb: number;
  cycleGame: number;
  gamesPerCycle: number;
  contributionPercent: number;
}

const STATUS_LABELS: Record<string, string> = {
  api: "API server",
  websocket: "WebSocket",
  redis: "Redis cache",
  jobs: "Background jobs",
};

const ALERT_LINKS: Record<string, string> = {
  "dep-pending": "/analytics?tab=deposits",
  "wd-pending": "/analytics?tab=payouts",
  maintenance: "/settings",
};

export function OverviewPage() {
  const { can } = usePermissions();
  const canWrite = can("games.*");
  const [data, setData] = useState<Overview | null>(null);
  const [jackpot, setJackpot] = useState<JackpotLiveStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  const load = useCallback(() => {
    void Promise.all([
      api.overview(),
      fetch("/api/jackpot/status")
        .then((r) => (r.ok ? (r.json() as Promise<JackpotLiveStatus>) : null))
        .catch(() => null),
    ])
      .then(([overview, jp]) => {
        setData(overview as unknown as Overview);
        setJackpot(jp);
        setError(null);
        setLastUpdated(Date.now());
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed");
      });
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [load]);

  if (!data && error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <LoadingPage />;

  const alertTone = (level: string) =>
    level === "danger" ? "danger" : level === "warning" ? "warning" : "info";

  return (
    <RequirePermission permission="*.read">
      <div className="admin-page">
        <PageHeader
          title="Overview"
          description="Live platform metrics, financial performance, and system health"
          action={
            <div className="flex items-center gap-2">
              {lastUpdated && (
                <span className="hidden text-xs text-muted sm:inline">
                  Updated {formatRelative(lastUpdated)}
                </span>
              )}
              <span className="admin-pill admin-pill-active gap-1.5">
                <Radio className="h-3 w-3 animate-pulse" />
                Live
              </span>
            </div>
          }
        />

        {error && (
          <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
            Refresh error: {error}
          </p>
        )}

        <SectionTitle>Platform activity</SectionTitle>
        <div className="mb-8 admin-stat-grid">
          <StatCard
            label="Active games"
            value={String(data.activeGames)}
            delta="Live rounds with players"
            icon={<Gamepad2 className="h-4 w-4" />}
            tone={data.activeGames > 0 ? "success" : "default"}
            to="/games"
          />
          <StatCard
            label="Online users"
            value={String(data.onlineUsers)}
            delta={`${data.totalUsers} registered total`}
            icon={<Users className="h-4 w-4" />}
            to="/users"
          />
          <StatCard
            label="Active rooms"
            value={String(data.activeRooms)}
            delta="Rooms with players"
            icon={<DoorOpen className="h-4 w-4" />}
            to="/rooms"
          />
          <StatCard
            label="Total players"
            value={String(data.totalUsers)}
            delta="All-time registrations"
            icon={<Users className="h-4 w-4" />}
            to="/users"
          />
        </div>

        <Card
          title="Rolling jackpot"
          subtitle="Platform-wide prize pool from lobby entry fees"
          className="mb-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm text-muted">
              {jackpot ? (
                <p>
                  Pool{" "}
                  <strong className="text-accent">{formatEtb(jackpot.poolEtb)}</strong>
                  {" · "}
                  Game {jackpot.cycleGame}/{jackpot.gamesPerCycle}
                  {" · "}
                  {Math.round(jackpot.contributionPercent * 100)}% contribution
                  {!jackpot.enabled && (
                    <>
                      {" · "}
                      <Badge variant="warning">disabled</Badge>
                    </>
                  )}
                  {jackpot.poolEtb === 0 && jackpot.cycleGame > 0 && (
                    <span className="mt-1 block text-xs">
                      Pool fills when paid lobby games complete.
                    </span>
                  )}
                </p>
              ) : (
                <p>Top 3 on the last-10-game leaderboard split the pool every 10 games.</p>
              )}
            </div>
            {canWrite && (
              <Link
                to="/games"
                className="inline-flex min-h-touch items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-fg shadow-soft transition hover:border-secondary/40 hover:bg-secondary/5"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Configure
              </Link>
            )}
          </div>
        </Card>

        <SectionTitle>Today&apos;s finance</SectionTitle>
        <div className="mb-8 admin-stat-grid">
          <StatCard
            label="Rake revenue"
            value={formatEtb(data.rakeToday)}
            delta="Platform rake collected today"
            icon={<TrendingUp className="h-4 w-4" />}
            tone="warning"
            to="/analytics?tab=finance"
          />
          <StatCard
            label="Net rake"
            value={formatEtb(data.netRakeToday)}
            delta="After bonuses & refunds"
            icon={<CircleDollarSign className="h-4 w-4" />}
            tone="success"
            to="/analytics?tab=finance"
          />
          <StatCard
            label="Deposits"
            value={formatEtb(data.depositsToday)}
            delta={`${data.depositsPending} pending approval`}
            icon={<ArrowDownToLine className="h-4 w-4" />}
            tone="success"
            to="/analytics?tab=deposits"
          />
          <StatCard
            label="Withdrawals"
            value={formatEtb(data.withdrawalsToday)}
            delta={`${data.withdrawalsPending} pending payout`}
            icon={<ArrowUpFromLine className="h-4 w-4" />}
            tone={data.withdrawalsPending > 0 ? "danger" : "default"}
            to="/analytics?tab=payouts"
          />
        </div>

        <div className="admin-two-col">
          <Card title="Live system status" subtitle="Infrastructure health — refreshes every 10s">
            <div className="space-y-2">
              {Object.entries(data.systemStatus).map(([key, status]) => (
                <div key={key} className="admin-list-item">
                  <span className="flex items-center gap-2 text-sm font-medium text-fg">
                    {key === "api" || key === "jobs" ? (
                      <Server className="h-4 w-4 text-subtle" />
                    ) : (
                      <Activity className="h-4 w-4 text-subtle" />
                    )}
                    {STATUS_LABELS[key] ?? key}
                  </span>
                  <Badge
                    variant={
                      status === "healthy"
                        ? "success"
                        : status === "not_configured"
                          ? "default"
                          : "warning"
                    }
                  >
                    {status.replace(/_/g, " ")}
                  </Badge>
                </div>
              ))}
            </div>
            <Link
              to="/monitoring"
              className="mt-4 inline-flex text-sm font-semibold text-secondary hover:underline"
            >
              Open live monitor →
            </Link>
          </Card>

          <Card title="Alerts" subtitle="Items requiring attention">
            {data.alerts.length === 0 ? (
              <div className="flex flex-col items-center py-10 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Wallet className="h-5 w-5" />
                </div>
                <p className="font-semibold text-fg">All clear</p>
                <p className="mt-1 text-sm text-muted">No pending alerts right now</p>
              </div>
            ) : (
              <div className="space-y-2">
                {data.alerts.map((a) => {
                  const href = ALERT_LINKS[a.id];
                  const inner = (
                    <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted/40 px-4 py-3 transition hover:bg-surface-muted/70">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <Badge variant={alertTone(a.level)}>{a.level}</Badge>
                        </div>
                        <p className="text-sm text-fg">{a.message}</p>
                      </div>
                    </div>
                  );
                  return href ? (
                    <Link key={a.id} to={href} className="block">
                      {inner}
                    </Link>
                  ) : (
                    <div key={a.id}>{inner}</div>
                  );
                })}
              </div>
            )}
            {data.alerts.length > 0 && (
              <Link
                to="/notifications"
                className="mt-4 inline-flex text-sm font-semibold text-secondary hover:underline"
              >
                View all notifications →
              </Link>
            )}
          </Card>
        </div>
      </div>
    </RequirePermission>
  );
}
