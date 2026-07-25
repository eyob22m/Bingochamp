import type { BingoEngine } from "../BingoEngine.js";
import type { TelegramMessageLogEntry } from "../notifications/TelegramMessageLogStore.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { WalletTransaction } from "../wallet/types.js";

const ATTRIBUTION_MS = 72 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const TREND_DAYS = 14;

const ENGAGEMENT_TX_TYPES = new Set<WalletTransaction["type"]>([
  "deposit",
  "game_loss",
  "game_win",
  "jackpot_entry",
  "jackpot_prize",
]);

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(key: string): string {
  return new Date(`${key}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function depositTimestamp(dep: { createdAt: number; reviewedAt?: number }): number {
  return dep.reviewedAt ?? dep.createdAt;
}

function hasEngagementInWindow(txs: WalletTransaction[], from: number, to: number): boolean {
  return txs.some(
    (tx) => tx.createdAt >= from && tx.createdAt <= to && ENGAGEMENT_TX_TYPES.has(tx.type)
  );
}

function countGamesInWindow(txs: WalletTransaction[], from: number, to: number): number {
  return txs.filter(
    (tx) =>
      tx.createdAt >= from &&
      tx.createdAt <= to &&
      (tx.type === "game_loss" || tx.type === "jackpot_entry")
  ).length;
}

export interface MessagingAnalyticsResult {
  messagesSent: number;
  delivered: number;
  failed: number;
  deliveryRate: number;
  last24h: number;
  openRate: number;
  clickRate: number;
  gamesJoined: number;
  depositsAfterMessage: number;
  revenueGenerated: number;
  ctrTrend: { label: string; key: string; value: number }[];
}

let analyticsCache: { at: number; data: MessagingAnalyticsResult } | null = null;
const ANALYTICS_CACHE_MS = 30_000;

export function computeMessagingAnalytics(
  entries: TelegramMessageLogEntry[],
  wallet: WalletStore,
  engine: BingoEngine,
  options?: { bypassCache?: boolean }
): MessagingAnalyticsResult {
  const now = Date.now();
  if (!options?.bypassCache && analyticsCache && now - analyticsCache.at < ANALYTICS_CACHE_MS) {
    return analyticsCache.data;
  }

  const dayAgo = now - DAY_MS;
  let delivered = 0;
  let failed = 0;
  let last24h = 0;

  for (const entry of entries) {
    if (entry.status === "sent") delivered += 1;
    else failed += 1;
    if (entry.sentAt >= dayAgo) last24h += 1;
  }

  const messagesSent = entries.length;
  const deliveryRate = messagesSent > 0 ? round1((delivered / messagesSent) * 100) : 100;

  const depositsByPlayer = new Map<string, { amount: number; at: number }[]>();
  for (const dep of wallet.listDeposits("approved")) {
    const list = depositsByPlayer.get(dep.playerId) ?? [];
    list.push({ amount: dep.amount, at: depositTimestamp(dep) });
    depositsByPlayer.set(dep.playerId, list);
  }

  const txByPlayer = wallet.getTransactionsByPlayer();
  const winnersByPlayer = new Map<string, { endedAt: number }[]>();
  for (const win of engine.getAllWinners(5000)) {
    const list = winnersByPlayer.get(win.winnerId) ?? [];
    list.push({ endedAt: win.endedAt });
    winnersByPlayer.set(win.winnerId, list);
  }

  let depositsAfterMessage = 0;
  let revenueGenerated = 0;
  let gamesJoined = 0;
  let opened = 0;
  let clicked = 0;

  const dailyClicks = new Map<string, { delivered: number; clicks: number }>();
  for (let i = TREND_DAYS - 1; i >= 0; i -= 1) {
    dailyClicks.set(dayKey(now - i * DAY_MS), { delivered: 0, clicks: 0 });
  }

  for (const msg of entries) {
    if (msg.status !== "sent") continue;

    const windowEnd = msg.sentAt + ATTRIBUTION_MS;
    const txs = txByPlayer.get(msg.playerId) ?? [];
    const day = dayKey(msg.sentAt);
    const bucket = dailyClicks.get(day);
    if (bucket) bucket.delivered += 1;

    if (hasEngagementInWindow(txs, msg.sentAt, windowEnd)) {
      opened += 1;
    }

    const playerDeposits = depositsByPlayer.get(msg.playerId) ?? [];
    for (const dep of playerDeposits) {
      if (dep.at >= msg.sentAt && dep.at <= windowEnd) {
        depositsAfterMessage += 1;
        revenueGenerated += dep.amount;
        clicked += 1;
        if (bucket) bucket.clicks += 1;
        break;
      }
    }

    const games = countGamesInWindow(txs, msg.sentAt, windowEnd);
    if (games > 0) {
      gamesJoined += games;
      continue;
    }

    const wins = winnersByPlayer.get(msg.playerId) ?? [];
    for (const win of wins) {
      if (win.endedAt >= msg.sentAt && win.endedAt <= windowEnd) {
        gamesJoined += 1;
        break;
      }
    }
  }

  const openRate = delivered > 0 ? round1((opened / delivered) * 100) : 0;
  const clickRate = delivered > 0 ? round1((clicked / delivered) * 100) : 0;

  const ctrTrend = [...dailyClicks.entries()].map(([key, v]) => ({
    key,
    label: dayLabel(key),
    value: v.delivered > 0 ? round1((v.clicks / v.delivered) * 100) : 0,
  }));

  const data: MessagingAnalyticsResult = {
    messagesSent,
    delivered,
    failed,
    deliveryRate,
    last24h,
    openRate,
    clickRate,
    gamesJoined,
    depositsAfterMessage,
    revenueGenerated: Math.round(revenueGenerated),
    ctrTrend,
  };

  analyticsCache = { at: now, data };
  return data;
}

export function invalidateMessagingAnalyticsCache(): void {
  analyticsCache = null;
}
