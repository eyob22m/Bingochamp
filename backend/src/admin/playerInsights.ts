import type { Server } from "socket.io";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import type { ReferralStore } from "../referrals/ReferralStore.js";

export interface AdminPlayerRow {
  playerId: string;
  displayName: string;
  username: string | null;
  phone: string | null;
  registered: boolean;
  registeredAt: number | null;
  balance: number;
  withdrawableBalance: number;
  bonusBalance: number;
  transactionCount: number;
  lastActivity: number;
  suspended: boolean;
  isOnline: boolean;
  totalDeposited: number;
  totalWithdrawn: number;
  pendingDeposits: number;
  gameWins: number;
  referralInvites: number;
  telegramUserId: number | null;
}

/** Identity + wallet balances only — cheap enough to build for every player. */
export type AdminPlayerLightRow = Omit<
  AdminPlayerRow,
  "totalDeposited" | "totalWithdrawn" | "pendingDeposits" | "gameWins" | "referralInvites"
>;

export function getOnlinePlayerIds(io: Server): Set<string> {
  const ids = new Set<string>();
  for (const socket of io.sockets.sockets.values()) {
    const playerId = (socket.data as { playerId?: string }).playerId;
    if (playerId) ids.add(playerId);
  }
  return ids;
}

/** Unique connected players — single source for Overview, Users, Analytics. */
export function countOnlinePlayers(io: Server): number {
  return getOnlinePlayerIds(io).size;
}

function parseTelegramUserId(playerId: string): number | null {
  if (!playerId.startsWith("tg_")) return null;
  const id = Number(playerId.slice(3));
  return Number.isFinite(id) ? id : null;
}

function displayNameFor(
  playerId: string,
  profile: ReturnType<PlayerRegistry["get"]> | undefined
): string {
  if (!profile) return playerId;
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
  return name || playerId;
}

/** Fast path: no per-player transaction scans. */
export function buildAdminPlayerLightRows(
  wallet: WalletStore,
  playerRegistry: PlayerRegistry,
  onlineIds: Set<string>,
  suspendedIds: Set<string>
): AdminPlayerLightRow[] {
  const registryByPlayer = new Map(playerRegistry.list().map((p) => [p.playerId, p]));
  const walletPlayers = wallet.listPlayers();
  const seen = new Set<string>();
  const rows: AdminPlayerLightRow[] = [];

  for (const p of walletPlayers) {
    seen.add(p.playerId);
    const profile = registryByPlayer.get(p.playerId);
    rows.push({
      playerId: p.playerId,
      displayName: displayNameFor(p.playerId, profile),
      username: profile?.username ?? null,
      phone: profile?.phone ?? null,
      registered: playerRegistry.isRegistered(p.playerId),
      registeredAt: profile?.registeredAt ?? null,
      balance: p.balance,
      withdrawableBalance: p.withdrawableBalance,
      bonusBalance: p.bonusBalance,
      transactionCount: p.transactionCount,
      lastActivity: Math.max(p.lastActivity, profile?.registeredAt ?? 0),
      suspended: suspendedIds.has(p.playerId),
      isOnline: onlineIds.has(p.playerId),
      telegramUserId: parseTelegramUserId(p.playerId),
    });
  }

  for (const reg of playerRegistry.list()) {
    if (seen.has(reg.playerId)) continue;
    seen.add(reg.playerId);
    rows.push({
      playerId: reg.playerId,
      displayName: displayNameFor(reg.playerId, reg),
      username: reg.username ?? null,
      phone: reg.phone ?? null,
      registered: playerRegistry.isRegistered(reg.playerId),
      registeredAt: reg.registeredAt,
      balance: wallet.getBalance(reg.playerId),
      withdrawableBalance: wallet.getWithdrawableBalance(reg.playerId),
      bonusBalance: wallet.getBonusBalance(reg.playerId),
      transactionCount: 0,
      lastActivity: reg.registeredAt,
      suspended: suspendedIds.has(reg.playerId),
      isOnline: onlineIds.has(reg.playerId),
      telegramUserId: parseTelegramUserId(reg.playerId),
    });
  }

  for (const playerId of onlineIds) {
    if (seen.has(playerId)) continue;
    seen.add(playerId);
    const profile = registryByPlayer.get(playerId);
    rows.push({
      playerId,
      displayName: displayNameFor(playerId, profile),
      username: profile?.username ?? null,
      phone: profile?.phone ?? null,
      registered: playerRegistry.isRegistered(playerId),
      registeredAt: profile?.registeredAt ?? null,
      balance: wallet.getBalance(playerId),
      withdrawableBalance: wallet.getWithdrawableBalance(playerId),
      bonusBalance: wallet.getBonusBalance(playerId),
      transactionCount: 0,
      lastActivity: Date.now(),
      suspended: suspendedIds.has(playerId),
      isOnline: true,
      telegramUserId: parseTelegramUserId(playerId),
    });
  }

  return rows.sort((a, b) => b.lastActivity - a.lastActivity);
}

/** Enrich a page of light rows with deposit/withdraw/win/referral stats. */
export function enrichAdminPlayerRows(
  lightRows: AdminPlayerLightRow[],
  wallet: WalletStore,
  referralStore: ReferralStore | undefined
): AdminPlayerRow[] {
  // Index pending deposits once for the whole page.
  const pendingByPlayer = new Map<string, number>();
  for (const d of wallet.listDeposits()) {
    if (d.status !== "pending") continue;
    pendingByPlayer.set(d.playerId, (pendingByPlayer.get(d.playerId) ?? 0) + 1);
  }

  return lightRows.map((row) => {
    const financials = wallet.getPlayerFinancialSummary(row.playerId);
    const referral = referralStore?.getStats(row.playerId) ?? {
      inviteCount: 0,
      bonusesPaid: 0,
      totalEarned: 0,
      pendingInvites: 0,
    };
    return {
      ...row,
      totalDeposited: financials.totalDeposited,
      totalWithdrawn: financials.totalWithdrawn,
      pendingDeposits: pendingByPlayer.get(row.playerId) ?? financials.pendingDeposits,
      gameWins: financials.gameWins,
      referralInvites: referral.inviteCount,
    };
  });
}

/** @deprecated Prefer buildAdminPlayerLightRows + enrichAdminPlayerRows for paginated lists. */
export function buildAdminPlayerRows(
  wallet: WalletStore,
  playerRegistry: PlayerRegistry,
  referralStore: ReferralStore | undefined,
  onlineIds: Set<string>,
  suspendedIds: Set<string>
): AdminPlayerRow[] {
  const light = buildAdminPlayerLightRows(wallet, playerRegistry, onlineIds, suspendedIds);
  return enrichAdminPlayerRows(light, wallet, referralStore);
}

export function summarizeAdminPlayerRows(rows: AdminPlayerLightRow[]): {
  total: number;
  online: number;
  registered: number;
  suspended: number;
  totalBalance: number;
} {
  let online = 0;
  let registered = 0;
  let suspended = 0;
  let totalBalance = 0;
  for (const r of rows) {
    if (r.isOnline) online += 1;
    if (r.registered) registered += 1;
    if (r.suspended) suspended += 1;
    totalBalance += r.balance;
  }
  return { total: rows.length, online, registered, suspended, totalBalance };
}

export function filterAdminPlayerRows<T extends AdminPlayerLightRow>(
  rows: T[],
  opts: { q?: string; status?: string }
): T[] {
  const q = opts.q?.trim().toLowerCase() ?? "";
  let filtered = rows;

  if (q) {
    filtered = filtered.filter(
      (u) =>
        u.playerId.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.phone ?? "").includes(q) ||
        (u.username ?? "").toLowerCase().includes(q)
    );
  }

  const status = opts.status?.toLowerCase();
  if (status === "active") filtered = filtered.filter((u) => !u.suspended);
  else if (status === "suspended") filtered = filtered.filter((u) => u.suspended);
  else if (status === "registered") filtered = filtered.filter((u) => u.registered);
  else if (status === "unregistered") filtered = filtered.filter((u) => !u.registered);
  else if (status === "online") filtered = filtered.filter((u) => u.isOnline);

  return filtered;
}
