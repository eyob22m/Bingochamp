import type { Server } from "socket.io";
import { cpus, freemem, totalmem } from "os";
import { existsSync, statfsSync } from "fs";
import { performance } from "perf_hooks";
import type { BingoEngine } from "../BingoEngine.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { AdminStore } from "./AdminStore.js";
import type { JackpotStore } from "../jackpot/JackpotStore.js";
import { getRedisClient, getRedisOverviewStatus, refreshRedisHealth } from "../redis/index.js";
import { JACKPOT_ROOM_ID } from "../jackpot/types.js";
import type { OverviewMetrics, FinancialDashboardData, FinancialPeriod } from "./types.js";
import { getSettingsService } from "../settings/index.js";
import { countOnlinePlayers } from "./playerInsights.js";

function isOperationalRoom(room: { roomId: string; archived: boolean }): boolean {
  return room.roomId !== JACKPOT_ROOM_ID && !room.archived;
}

function mb(bytes: number): number {
  return Math.round(bytes / 1024 / 1024);
}

function pct(used: number, total: number): number {
  return total > 0 ? Number(((used / total) * 100).toFixed(1)) : 0;
}

function cpuSample(): { idle: number; total: number } {
  return cpus().reduce(
    (acc, cpu) => {
      const total = Object.values(cpu.times).reduce((sum, value) => sum + value, 0);
      return { idle: acc.idle + cpu.times.idle, total: acc.total + total };
    },
    { idle: 0, total: 0 }
  );
}

function readDisk(path: string) {
  const fsStats = statfsSync(path);
  const totalBytes = fsStats.blocks * fsStats.bsize;
  const freeBytes = fsStats.bavail * fsStats.bsize;
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  return {
    path,
    totalMb: mb(totalBytes),
    usedMb: mb(usedBytes),
    freeMb: mb(freeBytes),
    usedPct: pct(usedBytes, totalBytes),
    freePct: totalBytes > 0 ? Number(((freeBytes / totalBytes) * 100).toFixed(1)) : 0,
  };
}

async function readRedisCacheSize() {
  const client = getRedisClient() as unknown as {
    dbSize?: () => Promise<number>;
    info?: (section?: string) => Promise<string>;
  } | null;
  if (!client?.dbSize || !client.info) {
    return { keys: 0, sizeBytes: 0, sizeMb: 0 };
  }

  const [keys, info] = await Promise.all([client.dbSize(), client.info("memory")]);
  const usedMemory = Number(info.match(/^used_memory:(\d+)/m)?.[1] ?? 0);
  return { keys, sizeBytes: usedMemory, sizeMb: Number((usedMemory / 1024 / 1024).toFixed(2)) };
}

export class AdminService {
  private startedAt = Date.now();
  /** Raw socket connection count (tabs/reconnects) — for monitoring only. */
  private websocketConnections = 0;
  private lastCpuSample = cpuSample();
  private io: Server | null = null;
  private jackpotStore: JackpotStore | null = null;

  constructor(
    private engine: BingoEngine,
    private wallet: WalletStore,
    private adminStore: AdminStore
  ) {}

  setSocketServer(io: Server): void {
    this.io = io;
  }

  setJackpotStore(store: JackpotStore): void {
    this.jackpotStore = store;
  }

  trackConnection(delta: number): void {
    this.websocketConnections = Math.max(0, this.websocketConnections + delta);
  }

  /** Unique online players — shared by Overview, Users, and Finance dashboards. */
  getOnlineUsersCount(): number {
    if (this.io) return countOnlinePlayers(this.io);
    return Math.max(0, this.websocketConnections);
  }

  getOverview(): OverviewMetrics {
    const rooms = this.engine.listRooms().filter(isOperationalRoom);
    const activeGames = rooms.filter(
      (r) => r.snapshot.phase === "live" && r.snapshot.playerCount > 0
    ).length;
    const rakePercent = this.adminStore.getSettings().defaultRoomConfig.rakePercent;
    const finance = this.wallet.getFinanceSummary(rakePercent);
    const pendingDeposits = this.wallet.listDeposits("pending").length;
    const pendingWithdrawals = this.wallet.listOpenWithdrawals().length;
    const alerts: OverviewMetrics["alerts"] = [];

    if (pendingDeposits > 0) {
      alerts.push({
        id: "dep-pending",
        level: "warning",
        message: `${pendingDeposits} deposit(s) awaiting approval`,
        createdAt: Date.now(),
      });
    }
    if (pendingWithdrawals > 0) {
      alerts.push({
        id: "wd-pending",
        level: "warning",
        message: `${pendingWithdrawals} withdrawal(s) awaiting payout`,
        createdAt: Date.now(),
      });
    }
    if (this.adminStore.getSettings().maintenanceMode) {
      alerts.push({
        id: "maintenance",
        level: "info",
        message: "Maintenance mode is ON",
        createdAt: Date.now(),
      });
    }

    return {
      activeGames,
      onlineUsers: this.getOnlineUsersCount(),
      totalUsers: this.wallet.listPlayers().length,
      rakeToday: finance.rakeToday,
      netRakeToday: finance.netRakeToday,
      depositsPending: pendingDeposits,
      depositsToday: finance.depositsToday,
      withdrawalsPending: pendingWithdrawals,
      withdrawalsToday: finance.withdrawalsToday,
      activeRooms: rooms.filter((r) => r.snapshot.playerCount > 0).length,
      alerts,
      systemStatus: {
        api: "healthy",
        websocket: this.websocketConnections >= 0 ? "healthy" : "down",
        redis: getRedisOverviewStatus(),
        jobs: "healthy",
      },
    };
  }

  async getLiveMonitoring(io: Server) {
    const requestStarted = performance.now();
    const rooms = this.engine.listRooms().filter(isOperationalRoom);
    const mem = process.memoryUsage();
    const heapUsedMb = Math.round(mem.heapUsed / 1024 / 1024);
    const heapTotalMb = Math.round(mem.heapTotal / 1024 / 1024);
    const rssMb = Math.round(mem.rss / 1024 / 1024);
    const systemMemBytes = totalmem();
    const freeMemBytes = freemem();
    const systemMemMb = mb(systemMemBytes);
    const systemMemFreeMb = mb(freeMemBytes);
    const systemMemUsedMb = Math.max(0, systemMemMb - systemMemFreeMb);
    const envBudget = Number(process.env.MEMORY_BUDGET_MB);
    const rssBudgetMb = Number.isFinite(envBudget) && envBudget > 0
      ? envBudget
      : Math.min(1536, Math.max(384, Math.round(systemMemMb * 0.35)));
    const nextCpuSample = cpuSample();
    const cpuTotalDelta = Math.max(1, nextCpuSample.total - this.lastCpuSample.total);
    const cpuIdleDelta = Math.max(0, nextCpuSample.idle - this.lastCpuSample.idle);
    this.lastCpuSample = nextCpuSample;
    const cpuUsagePct = Number((((cpuTotalDelta - cpuIdleDelta) / cpuTotalDelta) * 100).toFixed(1));
    const disk = readDisk(existsSync("/app/data") ? "/app/data" : process.cwd());
    const dbStarted = performance.now();
    getSettingsService().changelogCount();
    const databaseQueryMs = Number((performance.now() - dbStarted).toFixed(2));
    const redisHealth = await refreshRedisHealth();
    const cache = await readRedisCacheSize();
    const activeRooms = rooms;
    const liveWithPlayers = activeRooms.filter(
      (r) => r.snapshot.phase === "live" && r.snapshot.playerCount > 0
    );
    const liveEmpty = activeRooms.filter(
      (r) => r.snapshot.phase === "live" && r.snapshot.playerCount === 0
    );
    const waitingRooms = activeRooms.filter((r) => r.snapshot.phase === "waiting");
    const waitingWithPlayers = waitingRooms.filter((r) => r.snapshot.playerCount > 0);
    const sortedRooms = [...activeRooms].sort(
      (a, b) => b.snapshot.playerCount - a.snapshot.playerCount
    );

    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      websocketConnections: this.websocketConnections,
      onlinePlayers: this.getOnlineUsersCount(),
      socketRooms: io.sockets.adapter.rooms.size,
      stats: {
        liveWithPlayers: liveWithPlayers.length,
        liveEmpty: liveEmpty.length,
        waitingRooms: waitingRooms.length,
        waitingWithPlayers: waitingWithPlayers.length,
        roomsWithPlayers: activeRooms.filter((r) => r.snapshot.playerCount > 0).length,
        totalRooms: activeRooms.length,
      },
      activeGames: liveWithPlayers.map((r) => ({
        roomId: r.roomId,
        roundNumber: r.snapshot.roundNumber,
        players: r.snapshot.playerCount,
        calledNumbers: r.snapshot.calledNumbers.length,
        prizePool: r.snapshot.prizePool,
      })),
      roomActivity: sortedRooms.map((r) => ({
        roomId: r.roomId,
        phase: r.snapshot.phase,
        roundNumber: r.snapshot.roundNumber,
        players: r.snapshot.playerCount,
        maxPlayers: r.config.maxPlayers,
        calledNumbers: r.snapshot.calledNumbers.length,
        prizePool: r.snapshot.prizePool,
        countdownSeconds: r.snapshot.countdownSeconds,
        paused: r.paused,
      })),
      redis: redisHealth,
      api: { status: "healthy" as const, latencyMs: Number((performance.now() - requestStarted).toFixed(2)) },
      performance: {
        cpuUsagePct,
        heapUsedMb,
        heapTotalMb,
        rssMb,
        rssBudgetMb,
        systemMemMb,
        systemMemUsedMb,
        systemMemFreeMb,
        systemMemUsedPct: pct(systemMemUsedMb, systemMemMb),
        disk,
        databaseQueryMs,
        cache,
      },
      backgroundJobs: [
        { name: "Room tick loops", status: "running", count: activeRooms.length },
        { name: "Deposit review queue", status: "idle", count: this.wallet.listDeposits("pending").length },
        { name: "Withdrawal payout queue", status: "idle", count: this.wallet.listOpenWithdrawals().length },
      ],
    };
  }

  getAnalytics(days = 30) {
    const game = this.engine.getWinnerAnalytics(days);
    const wallet = this.wallet.getAnalytics(days);
    return {
      ...wallet,
      gamePopularity: game.gamePopularity,
      dailyGamePayouts: game.dailyGamePayouts,
      totalPrizePayouts: game.totalPayouts,
      totalGameRounds: game.totalRounds,
    };
  }

  getFinancialDashboard(
    params: { days?: number; from?: number; to?: number; period?: FinancialPeriod } = {}
  ): FinancialDashboardData & {
    onlinePlayers: number;
    gamesRunning: number;
    gamesCompleted: number;
    jackpotPoolEtb: number;
  } {
    const rakePercent = this.adminStore.getSettings().defaultRoomConfig.rakePercent;
    const days = params.days ?? 30;
    const finance = this.wallet.getFinancialDashboard({
      days: params.from || params.to ? undefined : days,
      from: params.from,
      to: params.to,
      period: params.period ?? "day",
      defaultRakePercent: rakePercent,
    });

    const rooms = this.engine.listRooms().filter(isOperationalRoom);
    const gamesRunning = rooms.filter(
      (r) => r.snapshot.phase === "live" && r.snapshot.playerCount > 0
    ).length;
    const gameStats = this.engine.getWinnerAnalytics(finance.period.days);

    return {
      ...finance,
      totalPrizePool: this.jackpotStore?.getPoolEtb() ?? finance.totalPrizePool,
      jackpotPoolEtb: this.jackpotStore?.getPoolEtb() ?? 0,
      onlinePlayers: this.getOnlineUsersCount(),
      gamesRunning,
      gamesCompleted: gameStats.totalRounds,
    };
  }

  exportFinancialDashboard(
    params: { days?: number; from?: number; to?: number; period?: FinancialPeriod } = {}
  ): FinancialDashboardData & {
    onlinePlayers: number;
    gamesRunning: number;
    gamesCompleted: number;
    jackpotPoolEtb: number;
  } {
    return this.getFinancialDashboard(params);
  }

  getNotifications() {
    const overview = this.getOverview();
    const notif = this.adminStore.getSettings().notifications;
    const items: {
      id: string;
      type: string;
      title: string;
      message: string;
      level: string;
      createdAt: number;
      href?: string;
    }[] = [];

    for (const alert of overview.alerts) {
      if (alert.id === "maintenance" && !notif.maintenanceAlerts) continue;
      if (alert.id === "dep-pending" && !notif.depositAlerts) continue;
      if (alert.id === "wd-pending" && !notif.withdrawalAlerts) continue;
      items.push({
        id: alert.id,
        type: "alert",
        title: "System alert",
        message: alert.message,
        level: alert.level,
        createdAt: alert.createdAt,
        href: alert.id === "dep-pending"
          ? "/analytics?tab=deposits"
          : alert.id === "wd-pending"
            ? "/analytics?tab=payouts"
            : "/settings",
      });
    }

    if (notif.depositAlerts) {
      for (const dep of this.wallet.listDeposits("pending").slice(0, 20)) {
        const level = dep.amount >= notif.largeTransactionThreshold ? "danger" : "warning";
        items.push({
          id: `dep-${dep.id}`,
          type: "deposit",
          title: dep.amount >= notif.largeTransactionThreshold ? "Large deposit pending" : "Deposit pending",
          message: `${dep.playerName} — ${dep.amount} ETB via ${dep.method}`,
          level,
          createdAt: dep.createdAt,
          href: "/analytics?tab=deposits",
        });
      }
    }

    if (notif.withdrawalAlerts) {
      for (const wd of this.wallet.listOpenWithdrawals().slice(0, 20)) {
        const level = wd.amount >= notif.largeTransactionThreshold ? "danger" : "warning";
        items.push({
          id: `wd-${wd.id}`,
          type: "withdrawal",
          title: wd.amount >= notif.largeTransactionThreshold ? "Large withdrawal pending" : "Withdrawal pending",
          message: `${wd.playerId} — ${wd.amount} ETB via ${wd.method}`,
          level,
          createdAt: wd.createdAt,
          href: "/analytics?tab=payouts",
        });
      }
    }

    if (notif.securityAlerts || notif.fraudAlerts) {
      for (const evt of this.adminStore.getSecurityEvents(10).filter((e) => e.severity !== "low")) {
        if (evt.type === "fraud_alert" && !notif.fraudAlerts) continue;
        items.push({
          id: evt.id,
          type: "security",
          title: evt.type === "fraud_alert" ? "Fraud alert" : "Security event",
          message: evt.message,
          level: evt.severity === "high" ? "danger" : "warning",
          createdAt: evt.createdAt,
          href:
            evt.type === "fraud_alert"
              ? "/security?tab=fraud"
              : evt.type === "failed_login" || evt.type === "rate_limit"
                ? "/security?tab=login"
                : "/security",
        });
      }
    }

    if (notif.gameAlerts) {
      const liveGames = this.engine
        .listRooms()
        .filter(
          (r) =>
            isOperationalRoom(r) && r.snapshot.phase === "live" && r.snapshot.playerCount > 0
        );
      if (liveGames.length > 0) {
        items.push({
          id: "live-games",
          type: "game",
          title: "Live games running",
          message: `${liveGames.length} game(s) currently in progress`,
          level: "info",
          createdAt: Date.now(),
          href: "/monitoring",
        });
      }
    }

    return items.sort((a, b) => b.createdAt - a.createdAt);
  }

  getGameHistory(params: { q?: string; limit?: number; offset?: number }) {
    let winners = this.engine.getAllWinners(500).filter((w) => w.roomId !== JACKPOT_ROOM_ID);
    if (params.q) {
      const q = params.q.toLowerCase();
      winners = winners.filter(
        (w) =>
          (w.winnerName ?? "").toLowerCase().includes(q) ||
          (w.winnerId ?? "").toLowerCase().includes(q)
      );
    }
    const total = winners.length;
    const offset = params.offset ?? 0;
    const limit = params.limit ?? 25;
    return { total, items: winners.slice(offset, offset + limit) };
  }

  getPrizeHistory(params: { q?: string; limit?: number; offset?: number }) {
    let items = this.wallet.listPlatformPrizePayouts(1000);
    if (params.q) {
      const q = params.q.toLowerCase();
      items = items.filter(
        (p) =>
          p.playerId.toLowerCase().includes(q) ||
          (p.note ?? "").toLowerCase().includes(q) ||
          (p.roomId ?? "").toLowerCase().includes(q)
      );
    }
    const total = items.length;
    const offset = params.offset ?? 0;
    const limit = params.limit ?? 25;
    return { total, items: items.slice(offset, offset + limit) };
  }
}
