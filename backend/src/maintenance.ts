import type { AdminStore } from "./admin/AdminStore.js";
import type { PlayerRegistry } from "./players/PlayerRegistry.js";
import type { PlatformSettings } from "./admin/types.js";
import { isFeatureEnabled } from "./featureFlags.js";
import type { Server, Socket } from "socket.io";

/** Normalize an allowlist entry for comparison (trim, strip @, lowercase). */
export function normalizeMaintenanceAllowEntry(raw: string): string {
  return raw.trim().replace(/^@+/, "").toLowerCase();
}

export function normalizeMaintenanceAllowlist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = normalizeMaintenanceAllowEntry(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed.replace(/^@+/, "").trim());
  }
  return out;
}

export function playerMatchesMaintenanceAllowlist(params: {
  playerId: string;
  playerName?: string;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  allowlist: string[];
}): boolean {
  const entries = params.allowlist.map(normalizeMaintenanceAllowEntry).filter(Boolean);
  if (entries.length === 0) return false;

  const id = params.playerId.trim().toLowerCase();
  const bareId = id.replace(/^tg_/, "");
  const candidates = new Set<string>();
  const add = (v?: string | null) => {
    const n = normalizeMaintenanceAllowEntry(v ?? "");
    if (n) candidates.add(n);
  };
  add(id);
  add(bareId);
  add(`tg_${bareId}`);
  add(params.playerName);
  add(params.username);
  add(params.firstName);
  add(params.lastName);
  if (params.firstName && params.lastName) {
    add(`${params.firstName} ${params.lastName}`);
    add(`${params.firstName}${params.lastName}`);
  }
  add(params.phone);
  // Phone last-9 digits (common Ethiopian local form)
  const phoneDigits = (params.phone ?? "").replace(/\D/g, "");
  if (phoneDigits.length >= 9) add(phoneDigits.slice(-9));

  for (const entry of entries) {
    if (candidates.has(entry)) return true;
  }
  return false;
}

export function isMaintenanceBypassAllowed(
  settings: Pick<PlatformSettings, "maintenanceMode" | "maintenanceAllowlist" | "featureFlags">,
  player: {
    playerId: string;
    playerName?: string;
    username?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
  },
): boolean {
  if (!settings.maintenanceMode) return true;
  // Kill-switch: when allowlist feature is off, block everyone during maintenance.
  if (settings.featureFlags && settings.featureFlags.maintenanceAllowlist === false) {
    return false;
  }
  return playerMatchesMaintenanceAllowlist({
    playerId: player.playerId,
    playerName: player.playerName,
    username: player.username,
    firstName: player.firstName,
    lastName: player.lastName,
    phone: player.phone,
    allowlist: settings.maintenanceAllowlist ?? [],
  });
}

export function logMaintenanceAccess(params: {
  adminStore: AdminStore;
  allowed: boolean;
  playerId: string;
  playerName?: string;
  username?: string | null;
  roomId?: string;
  ip?: string;
  reason?: string;
}): void {
  const label = params.allowed ? "allow" : "block";
  const who = params.username
    ? `${params.playerId} (@${params.username.replace(/^@+/, "")})`
    : params.playerId;
  const message = params.allowed
    ? `Maintenance allowlist granted access to ${who}${params.playerName ? ` (${params.playerName})` : ""}`
    : `Maintenance blocked ${who}${params.playerName ? ` (${params.playerName})` : ""}${
        params.reason ? ` — ${params.reason}` : ""
      }`;

  console.info(`[maintenance] ${label}`, {
    playerId: params.playerId,
    playerName: params.playerName ?? null,
    username: params.username ?? null,
    roomId: params.roomId ?? null,
    ip: params.ip ?? null,
    allowed: params.allowed,
  });

  params.adminStore.addSecurityEvent({
    type: params.allowed ? "maintenance_allow" : "maintenance_block",
    severity: params.allowed ? "low" : "medium",
    message,
    playerId: params.playerId,
    ip: params.ip,
    createdAt: Date.now(),
  });
}

interface SocketPlayerData {
  roomId?: string;
  playerId?: string;
  playerName?: string;
}

/** Disconnect sockets that should not stay connected during maintenance. */
export function enforceMaintenanceOnConnectedSockets(
  io: Server,
  adminStore: AdminStore,
  playerRegistry: PlayerRegistry,
): number {
  const settings = adminStore.getSettings();
  if (!settings.maintenanceMode) return 0;

  let disconnected = 0;
  for (const socket of io.sockets.sockets.values()) {
    const data = socket.data as SocketPlayerData;
    const playerId = data.playerId;
    if (!playerId) continue;
    const registered = playerRegistry.get(playerId);
    const allowed = isMaintenanceBypassAllowed(settings, {
      playerId,
      playerName: data.playerName,
      username: registered?.username,
      firstName: registered?.firstName,
      lastName: registered?.lastName,
      phone: registered?.phone,
    });
    if (allowed) continue;

    const message =
      settings.maintenanceMessage?.trim() ||
      "Bingo Champ is under maintenance. Please try again later.";
    socket.emit("game:error", { message, maintenance: true });
    logMaintenanceAccess({
      adminStore,
      allowed: false,
      playerId,
      playerName: data.playerName,
      username: registered?.username,
      roomId: data.roomId,
      ip: socket.handshake.address,
      reason: "live enforce (settings changed)",
    });
    socket.disconnect(true);
    disconnected += 1;
  }
  if (disconnected > 0) {
    console.info("[maintenance] enforced disconnects", { disconnected });
  }
  return disconnected;
}

export function rejectSocketIfMaintenance(params: {
  socket: Socket;
  adminStore: AdminStore;
  playerRegistry: PlayerRegistry;
  playerId: string;
  playerName: string;
  roomId: string;
}): boolean {
  const settings = params.adminStore.getSettings();
  if (!settings.maintenanceMode) return false;

  const registered = params.playerRegistry.get(params.playerId);
  const allowlist = settings.maintenanceAllowlist ?? [];
  const allowed = isMaintenanceBypassAllowed(settings, {
    playerId: params.playerId,
    playerName: params.playerName,
    username: registered?.username,
    firstName: registered?.firstName,
    lastName: registered?.lastName,
    phone: registered?.phone,
  });

  logMaintenanceAccess({
    adminStore: params.adminStore,
    allowed,
    playerId: params.playerId,
    playerName: params.playerName,
    username: registered?.username,
    roomId: params.roomId,
    ip: params.socket.handshake.address,
    reason: allowed ? undefined : `allowlistSize=${allowlist.length}`,
  });

  if (allowed) return false;

  const message =
    settings.maintenanceMessage?.trim() ||
    "Bingo Champ is under maintenance. Please try again later.";
  params.socket.emit("game:error", { message, maintenance: true });
  params.socket.disconnect(true);
  return true;
}
