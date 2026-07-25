import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Database,
  Gamepad2,
  Gauge,
  HardDrive,
  Radio,
  RefreshCw,
  RotateCcw,
  Server,
  Settings2,
  Trash2,
  Wifi,
  Workflow,
} from "lucide-react";
import { api } from "../lib/api";
import { formatEtb, formatRelative, cn } from "../lib/utils";
import { RequirePermission, usePermissions } from "../lib/permissions";
import { useConfirm } from "../lib/confirm";
import { useToast } from "../lib/toast";
import { Badge, Button, Card, ErrorState, LoadingPage, PageHeader, StatCard } from "../components/ui";

interface MonitoringStats {
  liveWithPlayers: number;
  liveEmpty: number;
  waitingRooms: number;
  waitingWithPlayers: number;
  roomsWithPlayers: number;
  totalRooms: number;
}

interface MonitoringData {
  uptimeSeconds: number;
  websocketConnections: number;
  onlinePlayers?: number;
  socketRooms: number;
  stats?: MonitoringStats;
  activeGames: {
    roomId: string;
    roundNumber: number;
    players: number;
    calledNumbers: number;
    prizePool: number;
  }[];
  roomActivity: {
    roomId: string;
    phase: string;
    roundNumber: number;
    players: number;
    maxPlayers: number;
    calledNumbers: number;
    prizePool: number;
    countdownSeconds: number;
    paused: boolean;
  }[];
  redis: { status: string; message: string };
  api: { status: string; latencyMs: number };
  performance?: {
    cpuUsagePct?: number;
    heapUsedMb: number;
    heapTotalMb: number;
    rssMb: number;
    rssBudgetMb: number;
    systemMemMb: number;
    systemMemUsedMb?: number;
    systemMemFreeMb?: number;
    systemMemUsedPct?: number;
    disk?: {
      path: string;
      totalMb: number;
      usedMb: number;
      freeMb: number;
      usedPct: number;
      freePct: number;
    };
    databaseQueryMs?: number;
    cache?: {
      keys: number;
      sizeBytes: number;
      sizeMb: number;
    };
  };
  backgroundJobs: { name: string; status: string; count: number }[];
}

interface JackpotLiveStatus {
  enabled: boolean;
  poolEtb: number;
  cycleGame: number;
  gamesPerCycle: number;
  contributionPercent: number;
}

type RoomFilter = "active" | "live" | "all";

const VALID_ROOM_FILTERS = new Set<RoomFilter>(["active", "live", "all"]);

function isRoomFilter(value: string | null): value is RoomFilter {
  return value !== null && VALID_ROOM_FILTERS.has(value as RoomFilter);
}

function formatUptime(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function phaseVariant(phase: string) {
  return phase === "live" ? "success" : phase === "waiting" ? "info" : phase === "locked" ? "warning" : "default";
}

function infraVariant(status: string) {
  return status === "healthy" ? "success" : status === "not_configured" ? "default" : "warning";
}

function memoryStatus(pct: number): { label: string; bar: string } {
  if (pct >= 90) return { label: "High", bar: "bg-error" };
  if (pct >= 70) return { label: "Elevated", bar: "bg-warning" };
  return { label: "Healthy", bar: "bg-primary" };
}

type StatusTone = "success" | "warning" | "danger" | "default";

function percentTone(value: number, warningAt: number, dangerAt: number): StatusTone {
  if (value >= dangerAt) return "danger";
  if (value >= warningAt) return "warning";
  return "success";
}

function diskTone(freePct: number): StatusTone {
  if (freePct < 10) return "danger";
  if (freePct < 20) return "warning";
  return "success";
}

function statusDot(tone: StatusTone) {
  return cn(
    "h-2.5 w-2.5 rounded-full",
    tone === "success" && "bg-success shadow-[0_0_0_4px_rgba(34,197,94,0.12)]",
    tone === "warning" && "bg-warning shadow-[0_0_0_4px_rgba(245,158,11,0.12)]",
    tone === "danger" && "bg-error shadow-[0_0_0_4px_rgba(239,68,68,0.12)]",
    tone === "default" && "bg-muted"
  );
}

function MetricTile({
  label,
  value,
  detail,
  icon,
  tone = "success",
}: {
  label: string;
  value: string;
  detail?: string;
  icon: React.ReactNode;
  tone?: StatusTone;
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface-muted/30 p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-elevated text-muted">
          {icon}
        </span>
        <span className={statusDot(tone)} aria-hidden />
      </div>
      <p className="mt-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-heading">{value}</p>
      {detail && <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>}
    </div>
  );
}

function MemoryBar({
  label,
  used,
  total,
  hint,
  healthyBelowMb,
}: {
  label: string;
  used: number;
  total: number;
  hint?: string;
  healthyBelowMb?: number;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const status = healthyBelowMb !== undefined && used < healthyBelowMb
    ? { label: "Healthy", bar: "bg-primary" }
    : memoryStatus(pct);
  const badgeVariant =
    status.label === "Healthy" ? "success" : status.label === "High" ? "danger" : "warning";
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
        <span className="text-muted">{label}</span>
        <span className="flex items-center gap-2">
          <Badge variant={badgeVariant}>{status.label}</Badge>
          <span className="font-medium tabular-nums text-fg">
            {used} / {total} MB ({pct}%)
          </span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
        <div
          className={`h-full rounded-full transition-all duration-500 ${status.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {hint && <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}

function deriveStats(data: MonitoringData): MonitoringStats {
  if (data.stats) return data.stats;
  const liveWithPlayers = data.roomActivity.filter((r) => r.phase === "live" && r.players > 0).length;
  const waitingRooms = data.roomActivity.filter((r) => r.phase === "waiting").length;
  const waitingWithPlayers = data.roomActivity.filter((r) => r.phase === "waiting" && r.players > 0).length;
  const roomsWithPlayers = data.roomActivity.filter((r) => r.players > 0).length;
  const liveEmpty = data.roomActivity.filter((r) => r.phase === "live" && r.players === 0).length;
  return {
    liveWithPlayers,
    liveEmpty,
    waitingRooms,
    waitingWithPlayers,
    roomsWithPlayers,
    totalRooms: data.roomActivity.length,
  };
}

export function MonitoringPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canWrite = can("games.*");
  const canManageServer = can("*");
  const [searchParams, setSearchParams] = useSearchParams();
  const filterParam = searchParams.get("filter");
  const [data, setData] = useState<MonitoringData | null>(null);
  const [jackpot, setJackpot] = useState<JackpotLiveStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [roomFilter, setRoomFilter] = useState<RoomFilter>(() =>
    isRoomFilter(filterParam) ? filterParam : "active"
  );
  const [acting, setActing] = useState<string | null>(null);
  const requestRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const setRoomFilterAndUrl = useCallback(
    (next: RoomFilter) => {
      setRoomFilter(next);
      setSearchParams(next === "active" ? {} : { filter: next }, { replace: true });
      document.getElementById("room-activity")?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [setSearchParams]
  );

  useEffect(() => {
    if (isRoomFilter(filterParam) && filterParam !== roomFilter) setRoomFilter(filterParam);
    if (!filterParam && roomFilter !== "active") setRoomFilter("active");
  }, [filterParam, roomFilter]);

  const load = useCallback(() => {
    const requestId = ++requestRef.current;
    if (!hasLoadedRef.current) setLoading(true);
    setError(null);
    void Promise.all([
      api.monitoring(),
      fetch("/api/jackpot/status")
        .then((r) => (r.ok ? (r.json() as Promise<JackpotLiveStatus>) : null))
        .catch(() => null),
    ])
      .then(([monitoring, jp]) => {
        if (requestId !== requestRef.current) return;
        hasLoadedRef.current = true;
        setData(monitoring as unknown as MonitoringData);
        setJackpot(jp);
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

  const runServerAction = useCallback(
    async (
      action: "clear-cache" | "clean-temp" | "clear-logs" | "restart-server",
      title: string,
      message: string
    ) => {
      const ok = await confirm({
        title,
        message,
        confirmLabel: action === "restart-server" ? "Restart" : "Run",
        variant: action === "restart-server" ? "danger" : "primary",
      });
      if (!ok) return;

      setActing(action);
      try {
        const result = await api.monitoringAction(action);
        push(action === "restart-server" ? "info" : "success", result.message);
        if (action !== "restart-server") load();
      } catch (err) {
        push("error", err instanceof Error ? err.message : "Action failed");
      } finally {
        setActing(null);
      }
    },
    [confirm, load, push]
  );

  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [load]);

  const stats = useMemo(() => (data ? deriveStats(data) : null), [data]);

  const filteredRooms = useMemo(() => {
    if (!data) return [];
    if (roomFilter === "live") return data.roomActivity.filter((r) => r.phase === "live");
    if (roomFilter === "active") return data.roomActivity.filter((r) => r.players > 0);
    return data.roomActivity;
  }, [data, roomFilter]);

  if (loading && !hasLoadedRef.current) return <LoadingPage />;
  if (error && !data) {
    return (
      <RequirePermission permission="monitor.read">
        <PageHeader
          title="Live Monitoring"
          description="Real-time game activity, connections, infrastructure health, and system performance"
        />
        <ErrorState message={error} onRetry={load} />
      </RequirePermission>
    );
  }
  if (!data || !stats) return <LoadingPage />;

  const perf = data.performance ?? {
    cpuUsagePct: 0,
    heapUsedMb: 0,
    heapTotalMb: 0,
    rssMb: 0,
    rssBudgetMb: 1333,
    systemMemMb: 4096,
    systemMemUsedMb: 0,
    systemMemFreeMb: 0,
    systemMemUsedPct: 0,
    databaseQueryMs: 0,
    cache: { keys: 0, sizeBytes: 0, sizeMb: 0 },
  };
  const rssBudgetMb = perf.rssBudgetMb ?? Math.min(1536, Math.max(384, Math.round((perf.systemMemMb ?? 4096) * 0.35)));
  const systemMemMb = perf.systemMemMb ?? 4096;
  const rssPct = rssBudgetMb > 0 ? Math.round((perf.rssMb / rssBudgetMb) * 100) : 0;
  const heapPct = perf.heapTotalMb > 0 ? Math.round((perf.heapUsedMb / perf.heapTotalMb) * 100) : 0;
  const cpuUsagePct = perf.cpuUsagePct ?? 0;
  const systemMemUsedMb = perf.systemMemUsedMb ?? Math.max(0, systemMemMb - (perf.systemMemFreeMb ?? 0));
  const systemMemUsedPct = perf.systemMemUsedPct ?? 0;
  const disk = perf.disk ?? {
    path: "server",
    totalMb: 0,
    usedMb: 0,
    freeMb: 0,
    usedPct: 0,
    freePct: 100,
  };
  const cache = perf.cache ?? { keys: 0, sizeBytes: 0, sizeMb: 0 };
  const cpuTone = percentTone(cpuUsagePct, 80, 95);
  const memoryTone = percentTone(systemMemUsedPct, 80, 92);
  const diskStatusTone = diskTone(disk.freePct);
  const apiTone = data.api.latencyMs >= 1000 ? "danger" : data.api.latencyMs >= 300 ? "warning" : "success";
  const dbTone = (perf.databaseQueryMs ?? 0) >= 250 ? "danger" : (perf.databaseQueryMs ?? 0) >= 80 ? "warning" : "success";

  const pendingDeposits = data.backgroundJobs.find((j) => j.name.includes("Deposit"))?.count ?? 0;
  const pendingWithdrawals = data.backgroundJobs.find((j) => j.name.includes("Withdrawal"))?.count ?? 0;
  const alerts = [
    ...(cpuUsagePct > 80 ? [`CPU usage is high at ${cpuUsagePct}%.`] : []),
    ...(disk.freePct < 20 ? [`Disk free space is low at ${disk.freePct}%.`] : []),
  ];

  const liveDelta = [
    `${stats.waitingWithPlayers} player${stats.waitingWithPlayers === 1 ? "" : "s"} in lobby`,
    `${stats.waitingRooms} waiting room${stats.waitingRooms === 1 ? "" : "s"}`,
    ...(stats.liveEmpty > 0
      ? [`${stats.liveEmpty} empty live cycle${stats.liveEmpty === 1 ? "" : "s"}`]
      : []),
  ].join(" · ");

  return (
    <RequirePermission permission="monitor.read">
      <PageHeader
        title="Live Monitoring"
        description="Real-time game activity, connections, infrastructure health, and system performance"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {lastUpdated && (
              <span className="hidden text-xs text-muted sm:inline">
                Updated {formatRelative(lastUpdated)}
              </span>
            )}
            <span className="admin-pill admin-pill-active gap-1.5">
              <Radio className="h-3 w-3 animate-pulse" />
              10s refresh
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
          label="Online players"
          value={String(data.onlinePlayers ?? data.websocketConnections)}
          delta={`${data.websocketConnections} socket connections`}
          icon={<Wifi className="h-4 w-4" />}
          tone={(data.onlinePlayers ?? data.websocketConnections) === 0 ? "default" : "success"}
          onClick={() => document.getElementById("infra-health")?.scrollIntoView({ behavior: "smooth" })}
        />
        <StatCard
          label="Live with players"
          value={String(stats.liveWithPlayers)}
          delta={liveDelta}
          icon={<Gamepad2 className="h-4 w-4" />}
          tone={stats.liveWithPlayers > 0 ? "success" : "default"}
          to="/games"
        />
        <StatCard
          label="Rooms with players"
          value={String(stats.roomsWithPlayers)}
          delta={`${stats.totalRooms} operational rooms`}
          icon={<Activity className="h-4 w-4" />}
          tone={stats.roomsWithPlayers > 0 ? "success" : "default"}
          onClick={() => setRoomFilterAndUrl("active")}
        />
        <StatCard
          label="Server uptime"
          value={formatUptime(data.uptimeSeconds)}
          delta={`RSS ${perf.rssMb} MB · ${rssPct}% of budget`}
          icon={<Server className="h-4 w-4" />}
        />
      </div>

      <Card
        title="Server performance dashboard"
        subtitle="Live OS, API, database, disk, and cache metrics — refreshes every 10 seconds"
        className="mb-6"
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!canManageServer}
              loading={acting === "clear-cache"}
              onClick={() =>
                runServerAction("clear-cache", "Clear cache?", "This flushes the active Redis cache for the backend.")
              }
            >
              <Trash2 className="h-4 w-4" />
              Clear Cache
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canManageServer}
              loading={acting === "clean-temp"}
              onClick={() =>
                runServerAction(
                  "clean-temp",
                  "Clean temp files?",
                  "This removes temp and uploaded files older than 24 hours from allowed backend storage folders."
                )
              }
            >
              <Trash2 className="h-4 w-4" />
              Clean Temp Files
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canManageServer}
              loading={acting === "clear-logs"}
              onClick={() =>
                runServerAction("clear-logs", "Clear old logs?", "This deletes backend log files older than 30 days.")
              }
            >
              <Trash2 className="h-4 w-4" />
              Clear Logs
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!canManageServer}
              loading={acting === "restart-server"}
              onClick={() =>
                runServerAction(
                  "restart-server",
                  "Restart server?",
                  "This asks the backend to exit gracefully. Docker will restart it automatically."
                )
              }
            >
              <RotateCcw className="h-4 w-4" />
              Restart Server
            </Button>
          </div>
        }
      >
        {alerts.length > 0 && (
          <div className="mb-4 space-y-2">
            {alerts.map((alert) => (
              <p
                key={alert}
                className="flex items-center gap-2 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg"
              >
                <AlertTriangle className="h-4 w-4 text-warning" />
                {alert}
              </p>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricTile
            label="CPU usage"
            value={`${cpuUsagePct}%`}
            detail="System CPU since last refresh"
            icon={<Cpu className="h-4 w-4" />}
            tone={cpuTone}
          />
          <MetricTile
            label="Memory usage"
            value={`${systemMemUsedMb} / ${systemMemMb} MB`}
            detail={`${systemMemUsedPct}% used · ${perf.systemMemFreeMb ?? 0} MB free`}
            icon={<Server className="h-4 w-4" />}
            tone={memoryTone}
          />
          <MetricTile
            label="Disk space"
            value={`${disk.usedMb} / ${disk.totalMb} MB`}
            detail={`${disk.freeMb} MB free · ${disk.freePct}% available on ${disk.path}`}
            icon={<HardDrive className="h-4 w-4" />}
            tone={diskStatusTone}
          />
          <MetricTile
            label="Active connections"
            value={String(data.websocketConnections)}
            detail={`${data.socketRooms} Socket.IO rooms`}
            icon={<Wifi className="h-4 w-4" />}
            tone={data.websocketConnections > 0 ? "success" : "default"}
          />
          <MetricTile
            label="API response avg"
            value={`${data.api.latencyMs}ms`}
            detail={data.api.status}
            icon={<Gauge className="h-4 w-4" />}
            tone={apiTone}
          />
          <MetricTile
            label="DB query avg"
            value={`${perf.databaseQueryMs ?? 0}ms`}
            detail="Settings DB read"
            icon={<Database className="h-4 w-4" />}
            tone={dbTone}
          />
          <MetricTile
            label="Cache size"
            value={`${cache.sizeMb} MB`}
            detail={`${cache.keys} Redis key${cache.keys === 1 ? "" : "s"}`}
            icon={<Database className="h-4 w-4" />}
            tone={infraVariant(data.redis.status) === "warning" ? "warning" : "success"}
          />
          <MetricTile
            label="Uptime"
            value={formatUptime(data.uptimeSeconds)}
            detail="Backend process"
            icon={<Clock className="h-4 w-4" />}
            tone="success"
          />
        </div>
        {!canManageServer && (
          <p className="mt-3 text-xs text-muted">Server actions require super admin access.</p>
        )}
      </Card>

      <Card
        title="Rolling jackpot"
        subtitle="Platform-wide pool status"
        className="mb-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-muted">
            {jackpot ? (
              <p>
                Pool <strong className="text-accent">{formatEtb(jackpot.poolEtb)}</strong>
                {" · "}
                Game {jackpot.cycleGame}/{jackpot.gamesPerCycle}
                {" · "}
                {Math.round(jackpot.contributionPercent * 100)}% contribution
                {jackpot.poolEtb <= 0 && (
                  <span className="mt-1 block text-xs text-warning">
                    Pool grows when paid lobby games complete.
                  </span>
                )}
              </p>
            ) : (
              <p>Jackpot status unavailable</p>
            )}
          </div>
          {canWrite && (
            <Link
              to="/settings?tab=jackpot"
              className="inline-flex min-h-touch items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-fg shadow-soft transition hover:border-secondary/40 hover:bg-secondary/5"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Configure
            </Link>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          id="room-activity"
          title="Real-time game activity"
          subtitle="Operational lobby rooms — refreshes every 5 seconds"
        >
          <div className="mb-4 flex flex-wrap gap-2">
            {(
              [
                ["active", "With players"],
                ["live", "Live only"],
                ["all", "All rooms"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={roomFilter === key}
                onClick={() => setRoomFilterAndUrl(key)}
                className={cn(
                  "admin-pill px-3 py-1.5 text-xs",
                  roomFilter === key ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"
                )}
              >
                {label}
                {key === "active" && stats.roomsWithPlayers > 0 && (
                  <span className="rounded-full bg-success/20 px-1.5 text-[10px] font-bold tabular-nums text-success">
                    {stats.roomsWithPlayers}
                  </span>
                )}
                {key === "live" && stats.liveWithPlayers > 0 && (
                  <span className="rounded-full bg-success/20 px-1.5 text-[10px] font-bold tabular-nums text-success">
                    {stats.liveWithPlayers}
                  </span>
                )}
                {key === "all" && stats.totalRooms > 0 && (
                  <span className="rounded-full bg-surface-muted px-1.5 text-[10px] font-bold tabular-nums text-muted">
                    {stats.totalRooms}
                  </span>
                )}
              </button>
            ))}
          </div>

          {filteredRooms.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">
              {roomFilter === "active"
                ? "No rooms with players right now"
                : roomFilter === "live"
                  ? "No live rounds in progress"
                  : "No operational rooms"}
            </p>
          ) : (
            <div className="space-y-2">
              {filteredRooms.map((r) => (
                <Link
                  key={r.roomId}
                  to={`/games?room=${encodeURIComponent(r.roomId)}`}
                  className="admin-list-item flex-col items-stretch gap-2 transition hover:border-primary/30 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-fg">{r.roomId}</p>
                      <Badge variant={phaseVariant(r.phase)}>{r.phase}</Badge>
                      {r.paused && <Badge variant="warning">paused</Badge>}
                      {r.players === 0 && r.phase !== "ended" && (
                        <Badge variant="default">empty cycle</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      Round #{r.roundNumber} · {r.players}/{r.maxPlayers} players
                      {r.countdownSeconds > 0 && ` · ${r.countdownSeconds}s timer`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-sm">
                    {r.phase === "live" && (
                      <Badge variant="success">{r.calledNumbers}/75 balls</Badge>
                    )}
                    <span className="font-semibold text-accent">{formatEtb(r.prizePool)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
          <Link to="/games" className="mt-4 inline-flex text-sm font-semibold text-secondary hover:underline">
            Open game management →
          </Link>
        </Card>

        <Card id="infra-health" title="Infrastructure health" subtitle="API, cache, and connection layer">
          <div className="space-y-2">
            <div className="admin-list-item">
              <span className="flex items-center gap-2 text-sm text-fg">
                <Server className="h-4 w-4 text-subtle" />
                API server
              </span>
              <div className="flex items-center gap-2">
                <Badge variant={infraVariant(data.api.status)}>{data.api.status}</Badge>
                <span className="text-xs text-muted">{data.api.latencyMs}ms</span>
              </div>
            </div>
            <div className="admin-list-item">
              <span className="flex items-center gap-2 text-sm text-fg">
                <Wifi className="h-4 w-4 text-subtle" />
                WebSocket layer
              </span>
              <Badge variant={data.websocketConnections > 0 ? "success" : "default"}>
                {data.websocketConnections} connected
              </Badge>
            </div>
            <div className="admin-list-item">
              <span className="flex items-center gap-2 text-sm text-fg">
                <Database className="h-4 w-4 text-subtle" />
                Redis cache
              </span>
              <Badge variant={infraVariant(data.redis.status)}>
                {data.redis.status.replace(/_/g, " ")}
              </Badge>
            </div>
            <p className="rounded-xl border border-border bg-surface-muted/40 px-3 py-2 text-xs text-muted">
              {data.redis.message}
            </p>
          </div>
        </Card>

        <Card title="System performance" subtitle={`Node.js backend · ${systemMemMb} MB server RAM`}>
          <div className="space-y-4">
            <MemoryBar
              label="Heap memory (V8)"
              used={perf.heapUsedMb}
              total={perf.heapTotalMb}
              healthyBelowMb={128}
              hint="V8 grows the heap as needed. High % on a small heap is normal when absolute use is low."
            />
            <MemoryBar
              label="RSS (process total)"
              used={perf.rssMb}
              total={rssBudgetMb}
              hint={`Budget is ~35% of server RAM (${rssBudgetMb} MB). RSS includes heap, native code, and buffers.`}
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="admin-inset-panel p-3 text-center">
                <p className="text-xs text-muted">Heap used</p>
                <p className="mt-1 text-lg font-bold text-fg">{perf.heapUsedMb} MB</p>
                <p className="mt-0.5 text-[10px] text-muted">{heapPct}% of heap</p>
              </div>
              <div className="admin-inset-panel p-3 text-center">
                <p className="text-xs text-muted">Heap total</p>
                <p className="mt-1 text-lg font-bold text-fg">{perf.heapTotalMb} MB</p>
              </div>
              <div className="admin-inset-panel p-3 text-center">
                <p className="text-xs text-muted">RSS</p>
                <p className="mt-1 text-lg font-bold text-fg">{perf.rssMb} MB</p>
                <p className="mt-0.5 text-[10px] text-muted">{rssPct}% of budget</p>
              </div>
              <div className="admin-inset-panel p-3 text-center">
                <p className="text-xs text-muted">Server RAM</p>
                <p className="mt-1 text-lg font-bold text-fg">{systemMemMb} MB</p>
              </div>
            </div>
          </div>
        </Card>

        <Card title="Background jobs" subtitle="Queues and tick loops">
          {data.backgroundJobs.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No background jobs reported</p>
          ) : (
            <div className="space-y-2">
              {data.backgroundJobs.map((j) => (
                <div key={j.name} className="admin-list-item border border-border bg-surface-elevated">
                  <span className="flex items-center gap-2 text-sm font-medium text-fg">
                    <Workflow className="h-4 w-4 text-subtle" />
                    {j.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge variant={j.status === "running" ? "success" : j.count > 0 ? "warning" : "default"}>
                      {j.status}
                    </Badge>
                    <span className="text-xs tabular-nums text-muted">{j.count} item(s)</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            {pendingDeposits > 0 && (
              <Link to="/analytics?tab=deposits" className="text-sm font-semibold text-secondary hover:underline">
                Review deposits ({pendingDeposits}) →
              </Link>
            )}
            {pendingWithdrawals > 0 && (
              <Link to="/analytics?tab=payouts" className="text-sm font-semibold text-secondary hover:underline">
                Review withdrawals ({pendingWithdrawals}) →
              </Link>
            )}
          </div>
        </Card>

        {stats.liveWithPlayers > 0 && (
          <Card title="Live draw progress" subtitle="Games currently calling numbers" className="lg:col-span-2">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.activeGames.map((g) => {
                const pct = Math.round((g.calledNumbers / 75) * 100);
                return (
                  <Link
                    key={g.roomId}
                    to={`/games?room=${encodeURIComponent(g.roomId)}`}
                    className="rounded-xl border border-border bg-surface-muted/30 p-4 transition hover:border-primary/30"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-fg">{g.roomId}</p>
                      <Activity className="h-4 w-4 animate-pulse text-primary" />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Round #{g.roundNumber} · {g.players} players
                    </p>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      {g.calledNumbers}/75 balls · {formatEtb(g.prizePool)} pool
                    </p>
                  </Link>
                );
              })}
            </div>
          </Card>
        )}
      </div>
    </RequirePermission>
  );
}
