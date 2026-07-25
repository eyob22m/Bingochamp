import { Router, type Request, type Response, type NextFunction } from "express";
import type { Server } from "socket.io";
import { existsSync, readdirSync, rmSync, statSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { BingoEngine } from "../BingoEngine.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { AdminService } from "./AdminService.js";
import type { AdminStore } from "./AdminStore.js";
import type { AdminUser } from "./types.js";
import { ROLE_PERMISSIONS, PERMISSION_CATALOG, ROLE_DESCRIPTIONS, roleHasPermission } from "./types.js";
import type { AdminRole } from "./types.js";
import { getAdminApkMeta, resolveAdminApkPath } from "./mobileApk.js";
import { AdminEmailNotifier } from "../notifications/AdminEmailNotifier.js";
import { DepositVerificationService } from "../payments/DepositVerificationService.js";
import type { ReceivedTransfersStore } from "../payments/received-transfers/ReceivedTransfersStore.js";
import { parseTransferStatus, buildGatewayPairingPayload } from "../payments/sms/webhookRoutes.js";
import type { GatewayHeartbeatStore } from "../payments/sms/GatewayHeartbeatStore.js";
import type { ReceivedTransferProvider } from "../payments/received-transfers/types.js";
import { getSettingsService } from "../settings/index.js";
import { SettingsMissingError } from "../settings/errors.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import {
  DuplicatePhoneError,
  InvalidNameError,
  InvalidPhoneError,
} from "../players/PlayerRegistry.js";
import type { RegistrationAttemptStore } from "../players/RegistrationAttemptStore.js";
import { failureReasonLabel } from "../players/RegistrationAttemptStore.js";
import { normalizePlayerPhone } from "../players/phone.js";
import type { ReferralStore } from "../referrals/ReferralStore.js";
import type { BroadcastService } from "../broadcast/BroadcastService.js";
import type { MessagingService } from "../messaging/MessagingService.js";
import type { BotStore } from "../bots/BotStore.js";
import { computeMessagingAnalytics } from "../messaging/messagingAnalytics.js";
import { getBotInfo, getBotPhotoUrl } from "../telegram/botInfo.js";
import {
  ICON_DEFAULTS,
  buildMiniAppContentCatalog,
  humanizeKey,
  loadTranslationDefaults,
} from "../miniAppContent/catalog.js";
import { normalizeMiniAppContent } from "../miniAppContent/normalize.js";
import {
  readBroadcastAttachmentFile,
  saveBroadcastAttachment,
} from "../broadcast/attachments.js";
import type { BroadcastInput } from "../broadcast/types.js";
import { AUDIENCE_SEGMENTS, type AudienceSegment } from "../messaging/types.js";

function parseAudienceSegment(raw?: string): AudienceSegment {
  if (raw && AUDIENCE_SEGMENTS.some((s) => s.id === raw)) return raw as AudienceSegment;
  return "all";
}

type BroadcastCreateBody = BroadcastInput & {
  saveDraft?: boolean;
};

import {
  buildAdminPlayerLightRows,
  enrichAdminPlayerRows,
  filterAdminPlayerRows,
  getOnlinePlayerIds,
  summarizeAdminPlayerRows,
} from "./playerInsights.js";
import { JACKPOT_ROOM_ID } from "../jackpot/types.js";
import type { JackpotConfig } from "../jackpot/types.js";
import type { VoiceGender } from "./types.js";
import {
  deleteHumanClip,
  canonicalHumanStem,
  HUMAN_VOICE_ROOT,
  humanVoiceStatus,
  saveHumanClip,
} from "../voice/humanVoicePack.js";
import { getRedisClient } from "../redis/index.js";
import {
  enforceMaintenanceOnConnectedSockets,
  normalizeMaintenanceAllowlist,
} from "../maintenance.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");

type CleanupResult = {
  scannedPaths: string[];
  deletedFiles: number;
  deletedDirectories: number;
  bytesFreed: number;
};

function walkCleanup(
  root: string,
  cutoffMs: number,
  options: { filesOnly?: boolean; filePattern?: RegExp } = {}
): CleanupResult {
  const result: CleanupResult = {
    scannedPaths: [root],
    deletedFiles: 0,
    deletedDirectories: 0,
    bytesFreed: 0,
  };

  if (!existsSync(root)) return result;

  const visit = (path: string, isRoot = false) => {
    let stats = statSync(path);
    if (stats.isDirectory()) {
      for (const entry of readdirSync(path)) {
        visit(join(path, entry));
      }
      if (isRoot || options.filesOnly) return;
      stats = statSync(path);
      if (stats.mtimeMs >= cutoffMs) return;
      rmSync(path, { recursive: true, force: true });
      result.deletedDirectories += 1;
      return;
    }

    if (stats.mtimeMs >= cutoffMs) return;
    if (options.filePattern && !options.filePattern.test(path)) return;
    result.bytesFreed += stats.size;
    rmSync(path, { force: true });
    result.deletedFiles += 1;
  };

  visit(root, true);
  return result;
}

function mergeCleanupResults(results: CleanupResult[]): CleanupResult {
  return results.reduce<CleanupResult>(
    (merged, result) => ({
      scannedPaths: [...merged.scannedPaths, ...result.scannedPaths],
      deletedFiles: merged.deletedFiles + result.deletedFiles,
      deletedDirectories: merged.deletedDirectories + result.deletedDirectories,
      bytesFreed: merged.bytesFreed + result.bytesFreed,
    }),
    { scannedPaths: [], deletedFiles: 0, deletedDirectories: 0, bytesFreed: 0 }
  );
}

declare global {
  namespace Express {
    interface Request {
      admin?: AdminUser;
    }
  }
}

function authMiddleware(adminStore: AdminStore) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? req.header("x-admin-token");
    if (!token) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const admin = adminStore.validateSession(token);
    if (!admin) {
      res.status(401).json({ error: "Invalid or expired session." });
      return;
    }
    req.admin = admin;
    next();
  };
}

function hasPermission(admin: AdminUser, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[admin.role];
  if (perms.includes("*")) return true;
  if (perms.includes(permission)) return true;
  const [group, action] = permission.split(".");
  if (perms.includes(`${group}.*`)) return true;
  if (perms.includes("*.read") && action === "read") return true;
  return false;
}

function requirePerm(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.admin || !hasPermission(req.admin, permission)) {
      res.status(403).json({ error: "Insufficient permissions." });
      return;
    }
    next();
  };
}

function audit(adminStore: AdminStore, req: Request, action: string, targetType: string, targetId: string, metadata?: Record<string, unknown>) {
  if (!req.admin) return;
  adminStore.addAudit({
    adminId: req.admin.id,
    adminEmail: req.admin.email,
    action,
    targetType,
    targetId,
    metadata,
    ip: req.ip,
  });
}

export function createAdminRouter(
  engine: BingoEngine,
  wallet: WalletStore,
  adminStore: AdminStore,
  adminService: AdminService,
  io: Server,
  receivedTransfers?: ReceivedTransfersStore,
  smsGatewaySecret = "",
  gatewayHeartbeatStore?: GatewayHeartbeatStore,
  playerRegistry?: PlayerRegistry,
  referralStore?: ReferralStore,
  broadcastService?: BroadcastService,
  messagingService?: MessagingService,
  registrationAttemptStore?: RegistrationAttemptStore,
  botStore?: BotStore
): Router {
  const router = Router();

  router.post("/auth/login", (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: "Email and password required." });
      return;
    }
    const result = adminStore.login(email, password, req.ip);
    if (!result) {
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }
    adminStore.addAudit({
      adminId: result.admin.id,
      adminEmail: result.admin.email,
      action: "admin_login",
      targetType: "admin",
      targetId: result.admin.id,
      ip: req.ip,
    });
    res.json(result);
  });

  router.post("/auth/logout", authMiddleware(adminStore), (req, res) => {
    const token = req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? req.header("x-admin-token");
    if (token) adminStore.logout(token);
    res.json({ ok: true });
  });

  router.get("/auth/me", authMiddleware(adminStore), (req, res) => {
    res.json({ admin: req.admin, permissions: ROLE_PERMISSIONS[req.admin!.role] });
  });

  router.patch("/auth/credentials", authMiddleware(adminStore), (req, res) => {
    try {
      const { currentPassword, email, newPassword } = req.body as {
        currentPassword?: string;
        email?: string;
        newPassword?: string;
      };
      if (!currentPassword) {
        res.status(400).json({ error: "Current password is required." });
        return;
      }
      const admin = adminStore.changeCredentials(req.admin!.id, {
        currentPassword,
        email,
        newPassword,
      });
      audit(adminStore, req, "change_credentials", "admin", req.admin!.id, {
        emailChanged: Boolean(email && email !== req.admin!.email),
        passwordChanged: Boolean(newPassword),
      });
      res.json({ admin });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.use(authMiddleware(adminStore));

  router.get("/overview", requirePerm("*.read"), (_req, res) => {
    res.json(adminService.getOverview());
  });

  router.get("/games", requirePerm("games.read"), (_req, res) => {
    res.json({ rooms: engine.listRooms(), winners: engine.getAllWinners(50) });
  });

  router.get("/games/rooms/:roomId", requirePerm("games.read"), (req, res) => {
    try {
      res.json(engine.getRoomDetail(req.params.roomId));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Not found" });
    }
  });

  router.post("/games/rooms", requirePerm("games.*"), (req, res) => {
    try {
      const { roomId, config } = req.body as { roomId?: string; config?: Record<string, number> };
      if (!roomId) {
        res.status(400).json({ error: "roomId required" });
        return;
      }
      const defaults = adminStore.getSettings().defaultRoomConfig;
      const snapshot = engine.createRoom(roomId, { ...defaults, ...config });
      audit(adminStore, req, "create_room", "room", roomId, { config });
      io.to(roomId).emit("game:phase-changed", snapshot);
      res.status(201).json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/games/jackpot/setup", requirePerm("games.*"), (req, res) => {
    try {
      const { config } = req.body as { config?: Partial<JackpotConfig> };
      if (!config) {
        res.status(400).json({ error: "config required" });
        return;
      }

      const current = adminStore.getSettings();
      const jackpot: JackpotConfig = {
        enabled: config.enabled ?? current.jackpot.enabled,
        gamesPerCycle: config.gamesPerCycle ?? current.jackpot.gamesPerCycle,
        contributionPercent: config.contributionPercent ?? current.jackpot.contributionPercent,
      };
      adminStore.updateSettings({ jackpot }, req.admin!.email);

      if (engine.hasRoomConfig(JACKPOT_ROOM_ID)) {
        engine.setRoomPaused(JACKPOT_ROOM_ID, true);
      }

      audit(adminStore, req, "setup_jackpot", "settings", "jackpot", { jackpot });
      res.json({ jackpot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.patch("/games/rooms/:roomId", requirePerm("games.*"), (req, res) => {
    try {
      const { config, paused, archived } = req.body as {
        config?: Record<string, number>;
        paused?: boolean;
        archived?: boolean;
      };
      const { roomId } = req.params;
      if (config) engine.updateRoomConfig(roomId, config);
      if (typeof paused === "boolean") engine.setRoomPaused(roomId, paused);
      if (typeof archived === "boolean") engine.setRoomArchived(roomId, archived);
      const snapshot = engine.getSnapshot(roomId);
      audit(adminStore, req, "update_room", "room", roomId, { config, paused, archived });
      io.to(roomId).emit("game:phase-changed", snapshot);
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/games/rooms/:roomId/force-phase", requirePerm("games.*"), (req, res) => {
    try {
      const { phase } = req.body as { phase?: string };
      if (!phase || !["waiting", "locked", "live", "ended"].includes(phase)) {
        res.status(400).json({ error: "Invalid phase." });
        return;
      }
      const snapshot = engine.adminForcePhase(req.params.roomId, phase as "waiting" | "locked" | "live" | "ended");
      audit(adminStore, req, "force_phase", "room", req.params.roomId, { phase });
      io.to(req.params.roomId).emit("game:phase-changed", snapshot);
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/games/rooms/:roomId/schedule", requirePerm("games.*"), (req, res) => {
    try {
      const snapshot = engine.scheduleLobby(req.params.roomId);
      audit(adminStore, req, "schedule_lobby", "room", req.params.roomId, {});
      io.to(req.params.roomId).emit("game:phase-changed", snapshot);
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/games/rooms/:roomId/stop", requirePerm("games.*"), (req, res) => {
    try {
      const snapshot = engine.stopRoom(req.params.roomId);
      audit(adminStore, req, "stop_room", "room", req.params.roomId, {});
      io.to(req.params.roomId).emit("game:phase-changed", snapshot);
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/bots", requirePerm("games.read"), (_req, res) => {
    const items = (botStore?.list() ?? []).map((bot) => ({
      ...bot,
      balance: wallet.getBalance(bot.playerId),
    }));
    res.json({ items });
  });

  router.post("/bots", requirePerm("games.*"), (req, res) => {
    if (!botStore || !playerRegistry) {
      res.status(503).json({ error: "Bot management unavailable" });
      return;
    }
    try {
      const body = req.body as {
        name?: string;
        balance?: number;
        defaultCardCount?: number;
        winProbability?: number;
        enabled?: boolean;
        autoTopUpEnabled?: boolean;
        balanceTopUpAmount?: number;
        enabledRoomIds?: string[];
      };
      const bot = botStore.create({
        name: body.name ?? "",
        enabled: body.enabled,
        defaultCardCount: body.defaultCardCount ?? 1,
        winProbability: body.winProbability ?? 0.2,
        autoTopUpEnabled: body.autoTopUpEnabled,
        balanceTopUpAmount: body.balanceTopUpAmount,
        enabledRoomIds: Array.isArray(body.enabledRoomIds) ? body.enabledRoomIds : [],
      });
      playerRegistry.createBot({
        playerId: bot.playerId,
        botProfileId: bot.id,
        name: bot.name,
        telegramUserId: -Math.max(1, bot.createdAt),
      });
      const initialBalance = Math.max(0, Math.round(Number(body.balance) || 0));
      if (initialBalance > 0) {
        wallet.adjustBalance(bot.playerId, initialBalance, {
          type: "deposit_bonus",
          note: "Bot funding — initial balance",
        });
      }
      audit(adminStore, req, "create_bot", "bot", bot.id, { playerId: bot.playerId });
      res.status(201).json({ item: { ...bot, balance: wallet.getBalance(bot.playerId) } });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Create failed" });
    }
  });

  router.patch("/bots/:id", requirePerm("games.*"), (req, res) => {
    if (!botStore || !playerRegistry) {
      res.status(503).json({ error: "Bot management unavailable" });
      return;
    }
    try {
      const body = req.body as {
        name?: string;
        defaultCardCount?: number;
        winProbability?: number;
        enabled?: boolean;
        autoTopUpEnabled?: boolean;
        balanceTopUpAmount?: number;
        enabledRoomIds?: string[];
      };
      const updated = botStore.update(req.params.id, body);
      if (!updated) {
        res.status(404).json({ error: "Bot not found" });
        return;
      }
      playerRegistry.updateBot(updated.playerId, {
        name: updated.name,
        botProfileId: updated.id,
      });
      audit(adminStore, req, "update_bot", "bot", updated.id, body as Record<string, unknown>);
      res.json({ item: { ...updated, balance: wallet.getBalance(updated.playerId) } });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Update failed" });
    }
  });

  router.post("/bots/:id/topup", requirePerm("games.*"), (req, res) => {
    if (!botStore) {
      res.status(503).json({ error: "Bot management unavailable" });
      return;
    }
    const bot = botStore.get(req.params.id);
    if (!bot) {
      res.status(404).json({ error: "Bot not found" });
      return;
    }
    const amount = Math.max(1, Math.round(Number((req.body as { amount?: number })?.amount) || 0));
    wallet.adjustBalance(bot.playerId, amount, {
      type: "deposit_bonus",
      note: "Bot funding — manual top-up",
    });
    audit(adminStore, req, "topup_bot", "bot", bot.id, { amount });
    res.json({ item: { ...bot, balance: wallet.getBalance(bot.playerId) } });
  });

  router.delete("/bots/:id", requirePerm("games.*"), (req, res) => {
    if (!botStore || !playerRegistry) {
      res.status(503).json({ error: "Bot management unavailable" });
      return;
    }
    const removed = botStore.delete(req.params.id);
    if (!removed) {
      res.status(404).json({ error: "Bot not found" });
      return;
    }
    playerRegistry.delete(removed.playerId);
    audit(adminStore, req, "delete_bot", "bot", removed.id, { playerId: removed.playerId });
    res.json({ ok: true });
  });

  router.get("/rooms", requirePerm("rooms.read"), (_req, res) => {
    res.json(engine.listRooms());
  });

  router.get("/users", requirePerm("users.read"), async (req, res) => {
    const q = String(req.query.q ?? "");
    const status = String(req.query.status ?? "all");
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const enrich = req.query.enrich !== "0" && req.query.enrich !== "false";
    const cacheKey = `admin:users:v2:${status}:${q.trim().toLowerCase()}:${limit}:${offset}:${enrich ? 1 : 0}`;

    try {
      const redis = getRedisClient();
      if (redis) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          res.setHeader("X-Cache", "HIT");
          res.type("json").send(cached);
          return;
        }
      }
    } catch {
      /* ignore cache read errors */
    }

    const suspended = adminStore.listSuspended();
    const suspendedIds = new Set(suspended.map((s) => s.playerId));
    const onlineIds = getOnlinePlayerIds(io);

    const light = playerRegistry
      ? buildAdminPlayerLightRows(wallet, playerRegistry, onlineIds, suspendedIds)
      : wallet.listPlayers().map((p) => ({
          playerId: p.playerId,
          displayName: p.playerId,
          username: null as string | null,
          phone: null as string | null,
          registered: false,
          registeredAt: null as number | null,
          balance: p.balance,
          withdrawableBalance: p.withdrawableBalance,
          bonusBalance: p.bonusBalance,
          transactionCount: p.transactionCount,
          lastActivity: p.lastActivity,
          suspended: suspendedIds.has(p.playerId),
          isOnline: onlineIds.has(p.playerId),
          telegramUserId: p.playerId.startsWith("tg_") ? Number(p.playerId.slice(3)) || null : null,
        }));

    const summary = summarizeAdminPlayerRows(light);
    const filtered = filterAdminPlayerRows(light, { q, status });
    const page = filtered.slice(offset, offset + limit);
    const users = enrich
      ? enrichAdminPlayerRows(page, wallet, referralStore)
      : page.map((r) => ({
          ...r,
          totalDeposited: 0,
          totalWithdrawn: 0,
          pendingDeposits: 0,
          gameWins: 0,
          referralInvites: 0,
        }));

    const payload = {
      users,
      suspended,
      summary,
      total: filtered.length,
      limit,
      offset,
      hasMore: offset + users.length < filtered.length,
    };

    try {
      const redis = getRedisClient();
      if (redis) {
        await redis.set(cacheKey, JSON.stringify(payload), { EX: 8 });
      }
    } catch {
      /* ignore cache write errors */
    }

    res.setHeader("X-Cache", "MISS");
    res.json(payload);
  });

  router.get("/registrations", requirePerm("users.read"), (req, res) => {
    if (!registrationAttemptStore) {
      res.status(503).json({ error: "Registration report store unavailable." });
      return;
    }
    const from = req.query.from ? Number(req.query.from) : undefined;
    const to = req.query.to ? Number(req.query.to) : undefined;
    const statusRaw = String(req.query.status ?? "all").toLowerCase();
    const status =
      statusRaw === "success" || statusRaw === "failed" ? statusRaw : ("all" as const);
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    const report = registrationAttemptStore.list({
      from,
      to,
      status,
      limit: Number.isFinite(limit) ? limit : 100,
      offset: Number.isFinite(offset) ? offset : 0,
    });
    res.json({
      ...report,
      attempts: report.attempts.map((a) => ({
        ...a,
        failureReasonLabel: failureReasonLabel(a.failureReason),
      })),
    });
  });

  router.get("/registrations/export", requirePerm("users.read"), (req, res) => {
    if (!registrationAttemptStore) {
      res.status(503).json({ error: "Registration report store unavailable." });
      return;
    }
    const from = req.query.from ? Number(req.query.from) : undefined;
    const to = req.query.to ? Number(req.query.to) : undefined;
    const statusRaw = String(req.query.status ?? "all").toLowerCase();
    const status =
      statusRaw === "success" || statusRaw === "failed" ? statusRaw : ("all" as const);
    const format = String(req.query.format ?? "csv").toLowerCase();
    const report = registrationAttemptStore.list({ from, to, status, limit: 5000 });

    if (format === "json") {
      res.json({
        title: "BingoChamp Registration Report",
        generatedAt: Date.now(),
        filters: { from, to, status },
        summary: report.summary,
        attempts: report.attempts.map((a) => ({
          ...a,
          failureReasonLabel: failureReasonLabel(a.failureReason),
        })),
      });
      return;
    }

    const csv = registrationAttemptStore.toCsv({ from, to, status, limit: 5000 });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="bingo-champ-registrations-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    res.send(csv);
  });

  router.post("/registrations/:id/approve", requirePerm("users.*"), (req, res) => {
    if (!registrationAttemptStore || !playerRegistry) {
      res.status(503).json({ error: "Registration services unavailable." });
      return;
    }

    const attempt = registrationAttemptStore.getById(req.params.id);
    if (!attempt) {
      res.status(404).json({ error: "Registration attempt not found." });
      return;
    }
    if (attempt.status !== "failed") {
      res.status(400).json({ error: "Only failed attempts can be approved." });
      return;
    }
    if (!attempt.telegramUserId) {
      res.status(400).json({
        error: "Cannot approve — this attempt has no Telegram user ID.",
        code: "missing_telegram_user",
      });
      return;
    }

    const playerId = `tg_${attempt.telegramUserId}`;
    if (playerRegistry.isRegistered(playerId)) {
      const profile = playerRegistry.get(playerId);
      res.json({
        ok: true,
        alreadyRegistered: true,
        playerId,
        phone: profile?.phone ?? null,
      });
      return;
    }

    const body = req.body as {
      phone?: string;
      firstName?: string;
      lastName?: string;
      note?: string;
    };
    const rawPhone = String(body.phone ?? attempt.phone ?? "").trim();
    const normalized = normalizePlayerPhone(rawPhone);
    if (!normalized) {
      res.status(400).json({
        error: "Valid Ethiopian mobile required (0912345678, 912345678, or +251912345678).",
        code: "invalid_phone",
      });
      return;
    }

    const nameParts = attempt.playerName.trim().split(/\s+/).filter(Boolean);
    const firstName = body.firstName?.trim() || nameParts[0] || "Player";
    const lastName =
      body.lastName?.trim() ||
      (nameParts.length > 1 ? nameParts.slice(1).join(" ") : undefined);

    try {
      const record = playerRegistry.register({
        telegramUserId: attempt.telegramUserId,
        phone: normalized,
        firstName,
        lastName,
      });
      wallet.ensurePlayerBalance(record.playerId);
      registrationAttemptStore.record({
        playerId: record.playerId,
        telegramUserId: attempt.telegramUserId,
        playerName: [record.firstName, record.lastName].filter(Boolean).join(" "),
        phone: record.phone,
        status: "success",
        source: "api",
      });
      audit(adminStore, req, "approve_registration", "registration", attempt.id, {
        playerId: record.playerId,
        phone: record.phone,
        failureReason: attempt.failureReason,
        failureDetail: attempt.failureDetail,
        note: body.note,
      });
      res.json({
        ok: true,
        playerId: record.playerId,
        phone: record.phone,
        balance: wallet.getBalance(record.playerId),
      });
    } catch (err) {
      if (err instanceof DuplicatePhoneError) {
        res.status(409).json({
          error: err.message,
          code: "duplicate_phone",
          existingPlayerId: err.existingPlayerId,
        });
        return;
      }
      if (err instanceof InvalidPhoneError) {
        res.status(400).json({ error: err.message, code: "invalid_phone" });
        return;
      }
      if (err instanceof InvalidNameError) {
        res.status(400).json({ error: err.message, code: "invalid_name" });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : "Approval failed." });
    }
  });

  router.get("/users/:playerId", requirePerm("users.read"), (req, res) => {
    const { playerId } = req.params;
    const wins = engine.getAllWinners(100).filter((w) => w.winnerId === playerId);
    const profile = playerRegistry?.get(playerId) ?? null;
    const financials = wallet.getPlayerFinancialSummary(playerId);
    const referralStats = referralStore?.getStats(playerId) ?? {
      inviteCount: 0,
      bonusesPaid: 0,
      totalEarned: 0,
      pendingInvites: 0,
    };
    const onlineIds = getOnlinePlayerIds(io);
    const walletPlayers = wallet.listPlayers();
    const walletPlayerById = new Map(walletPlayers.map((p) => [p.playerId, p]));
    const walletPlayer = walletPlayerById.get(playerId);
    const referredPlayers =
      referralStore?.getReferrals(playerId).map((record) => {
        const referredProfile = playerRegistry?.get(record.refereeId) ?? null;
        const referredFinancials = wallet.getPlayerFinancialSummary(record.refereeId);
        const referredWallet = walletPlayerById.get(record.refereeId);
        const displayName = referredProfile
          ? [referredProfile.firstName, referredProfile.lastName].filter(Boolean).join(" ")
          : record.refereeId;
        const gamesPlayed = referredFinancials.gameWins + referredFinancials.gameLosses;
        return {
          playerId: record.refereeId,
          displayName: displayName || record.refereeId,
          username: referredProfile?.username ?? null,
          phone: referredProfile?.phone ?? null,
          registered: playerRegistry?.isRegistered(record.refereeId) ?? false,
          registeredAt: referredProfile?.registeredAt ?? null,
          joinedAt: referredProfile?.registeredAt ?? record.attachedAt,
          balance: wallet.getBalance(record.refereeId),
          withdrawableBalance: wallet.getWithdrawableBalance(record.refereeId),
          bonusBalance: wallet.getBonusBalance(record.refereeId),
          transactionCount: referredWallet?.transactionCount ?? 0,
          lastActivity: Math.max(referredWallet?.lastActivity ?? 0, referredProfile?.registeredAt ?? record.attachedAt),
          suspended: adminStore.isSuspended(record.refereeId),
          isOnline: onlineIds.has(record.refereeId),
          totalDeposited: referredFinancials.totalDeposited,
          totalWithdrawn: referredFinancials.totalWithdrawn,
          pendingDeposits: referredFinancials.pendingDeposits,
          gameWins: referredFinancials.gameWins,
          gamesPlayed,
          referralInvites: referralStore.getStats(record.refereeId).inviteCount,
          telegramUserId: record.refereeId.startsWith("tg_") ? Number(record.refereeId.slice(3)) || null : null,
        };
      }) ?? [];
    const referral = {
      ...referralStats,
      referredPlayers,
    };

    res.json({
      playerId,
      balance: wallet.getBalance(playerId),
      withdrawableBalance: wallet.getWithdrawableBalance(playerId),
      bonusBalance: wallet.getBonusBalance(playerId),
      snapshot: wallet.getSnapshot(playerId),
      suspended: adminStore.isSuspended(playerId),
      suspension: adminStore.getSuspension(playerId) ?? null,
      gameWins: wins.map((w) => ({
        id: w.id,
        roundNumber: w.roundNumber,
        prizePool: w.prizePool,
        pattern: w.pattern,
        endedAt: w.endedAt,
        playerCount: w.playerCount,
        roomId: w.roomId,
        tournamentPoints: w.tournamentPoints ?? 0,
      })),
      profile,
      registered: playerRegistry?.isRegistered(playerId) ?? false,
      isOnline: onlineIds.has(playerId),
      financials,
      referral,
      telegramUserId: playerId.startsWith("tg_") ? Number(playerId.slice(3)) || null : null,
      lastActivity: walletPlayer?.lastActivity ?? profile?.registeredAt ?? 0,
      stats: {
        totalPrizesWon: wins.reduce((sum, w) => sum + w.prizePool, 0),
        tournamentPoints: wins.reduce((sum, w) => sum + (w.tournamentPoints ?? 0), 0),
        netDeposits: financials.totalDeposited - financials.totalWithdrawn,
      },
    });
  });

  router.post("/users/:playerId/suspend", requirePerm("users.*"), (req, res) => {
    try {
      const { reason } = req.body as { reason?: string };
      const entry = adminStore.suspendUser(req.params.playerId, reason ?? "Policy violation", req.admin!.id);
      audit(adminStore, req, "suspend_user", "user", req.params.playerId, { reason });
      res.json(entry);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/users/:playerId/reactivate", requirePerm("users.*"), (req, res) => {
    adminStore.reactivateUser(req.params.playerId);
    audit(adminStore, req, "reactivate_user", "user", req.params.playerId);
    res.json({ ok: true });
  });

  router.post("/users/:playerId/adjust-balance", requirePerm("wallet.*"), (req, res) => {
    try {
      const { delta, note } = req.body as { delta?: number; note?: string };
      if (delta === undefined) {
        res.status(400).json({ error: "delta required" });
        return;
      }
      const balance = wallet.adminAdjust(req.params.playerId, Number(delta), note ?? "Manual adjustment");
      audit(adminStore, req, "adjust_balance", "user", req.params.playerId, { delta, note });
      if (Math.abs(Number(delta)) >= 1000) {
        adminStore.addSecurityEvent({
          type: "fraud_alert",
          severity: "high",
          message: `Large balance adjustment (${delta} ETB) for ${req.params.playerId}`,
          playerId: req.params.playerId,
          adminId: req.admin!.id,
          ip: req.ip,
          createdAt: Date.now(),
        });
      }
      res.json({ balance, snapshot: wallet.getSnapshot(req.params.playerId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/wallet/deposits", requirePerm("wallet.read"), (req, res) => {
    const status = req.query.status as "pending" | "approved" | "rejected" | undefined;
    res.json(wallet.listDeposits(status));
  });

  if (receivedTransfers) {
    router.get("/sms-gateway/status", requirePerm("wallet.read"), (_req, res) => {
      const pv = adminStore.getSettings().paymentVerification;
      res.json({
        secretConfigured: Boolean(smsGatewaySecret),
        webhookPath: "/webhooks/sms/inbound",
        heartbeatPath: "/webhooks/sms/heartbeat",
        legacyWebhookPath: "/webhooks/sms/telebirr",
        verification: pv,
        stats: receivedTransfers.getStats(),
        devices: gatewayHeartbeatStore?.listWithStatus() ?? [],
      });
    });

    router.get("/sms-gateway/pairing", requirePerm("wallet.*"), (req, res) => {
      if (!smsGatewaySecret) {
        res.status(503).json({ error: "SMS_GATEWAY_SECRET not configured on server." });
        return;
      }
      const publicBase = String(req.query.publicBase ?? "").trim().replace(/\/$/, "");
      if (!publicBase.startsWith("http")) {
        res.status(400).json({
          error: "publicBase query required (e.g. http://192.168.1.4:3001)",
        });
        return;
      }
      const pv = adminStore.getSettings().paymentVerification;
      const deviceId =
        typeof req.query.deviceId === "string" && req.query.deviceId.trim()
          ? req.query.deviceId.trim()
          : undefined;
      const payload = buildGatewayPairingPayload({
        publicApiBase: publicBase,
        gatewaySecret: smsGatewaySecret,
        verification: pv,
        deviceId,
      });
      res.json({ payload, json: JSON.stringify(payload) });
    });

    router.get("/sms-gateway/transfers", requirePerm("wallet.read"), (req, res) => {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const status = parseTransferStatus(String(req.query.status ?? ""));
      const providerRaw = String(req.query.provider ?? "");
      const provider: ReceivedTransferProvider | undefined =
        providerRaw === "telebirr" || providerRaw === "cbe" ? providerRaw : undefined;
      res.json({
        transfers: receivedTransfers.listRecent({ limit, status, provider }),
        stats: receivedTransfers.getStats(),
      });
    });

    router.post("/sms-gateway/transfers/:txnId/reject", requirePerm("wallet.*"), (req, res) => {
      const transfer = receivedTransfers.markStatus(req.params.txnId, "rejected");
      if (!transfer) {
        res.status(404).json({ error: "Transfer not found" });
        return;
      }
      audit(adminStore, req, "reject_sms_transfer", "sms_transfer", transfer.txnId);
      res.json({ transfer });
    });

    router.post("/sms-gateway/transfers/:txnId/expire", requirePerm("wallet.*"), (req, res) => {
      const transfer = receivedTransfers.markStatus(req.params.txnId, "expired");
      if (!transfer) {
        res.status(404).json({ error: "Transfer not found" });
        return;
      }
      audit(adminStore, req, "expire_sms_transfer", "sms_transfer", transfer.txnId);
      res.json({ transfer });
    });
  }

  router.post("/wallet/deposits/:id/approve", requirePerm("wallet.*"), (req, res) => {
    try {
      const verification = DepositVerificationService.getInstance();
      const request = verification
        ? verification.approveDepositAsAdmin(req.params.id)
        : wallet.reviewDeposit(req.params.id, true);
      audit(adminStore, req, "approve_deposit", "deposit", req.params.id);
      res.json({ request, snapshot: wallet.getSnapshot(request.playerId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/wallet/deposits/:id/reject", requirePerm("wallet.*"), (req, res) => {
    try {
      const { note } = req.body as { note?: string };
      const request = wallet.reviewDeposit(req.params.id, false, note);
      audit(adminStore, req, "reject_deposit", "deposit", req.params.id, { note });
      res.json({ request });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/wallet/withdrawals", requirePerm("wallet.read"), (req, res) => {
    const status = req.query.status as string | undefined;
    if (status === "open" || status === "queue") {
      res.json(wallet.listOpenWithdrawals());
      return;
    }
    res.json(wallet.listWithdrawals(status as "pending" | "approved" | "rejected" | undefined));
  });

  router.post("/wallet/withdrawals/:id/approve", requirePerm("wallet.*"), (req, res) => {
    try {
      const request = wallet.reviewWithdrawal(req.params.id, true);
      audit(adminStore, req, "approve_withdrawal", "withdrawal", req.params.id);
      res.json({ request });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/wallet/withdrawals/:id/reject", requirePerm("wallet.*"), (req, res) => {
    try {
      const { note } = req.body as { note?: string };
      const request = wallet.reviewWithdrawal(req.params.id, false, note);
      audit(adminStore, req, "reject_withdrawal", "withdrawal", req.params.id, { note });
      res.json({ request });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/wallet/ledger", requirePerm("wallet.read"), (req, res) => {
    const limit = Number(req.query.limit ?? 100);
    const rakePercent = adminStore.getSettings().defaultRoomConfig.rakePercent;
    res.json(wallet.listLedger(limit, rakePercent));
  });

  router.get("/monitoring", requirePerm("monitor.read"), async (_req, res) => {
    res.json(await adminService.getLiveMonitoring(io));
  });

  router.post("/monitoring/actions/clear-cache", requirePerm("*"), async (req, res) => {
    try {
      const redis = getRedisClient() as unknown as { flushDb?: () => Promise<string> } | null;
      const redisResult = redis?.flushDb ? await redis.flushDb() : "not_configured";
      audit(adminStore, req, "clear_cache", "system", "redis", { redisResult });
      res.json({ ok: true, message: "Cache cleared.", result: { redis: redisResult } });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to clear cache." });
    }
  });

  router.post("/monitoring/actions/clean-temp", requirePerm("*"), (req, res) => {
    try {
      const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
      const result = mergeCleanupResults(
        [
          "/tmp",
          join(DATA_DIR, "tmp"),
          join(DATA_DIR, "cache"),
          join(DATA_DIR, "uploads", "temp"),
          join(DATA_DIR, "broadcast-attachments"),
          join(DATA_DIR, "support-attachments"),
        ].map((path) => walkCleanup(path, cutoffMs))
      );
      audit(adminStore, req, "clean_temp_files", "system", "temp", result);
      res.json({ ok: true, message: "Temporary files cleaned.", result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to clean temp files." });
    }
  });

  router.post("/monitoring/actions/clear-logs", requirePerm("*"), (req, res) => {
    try {
      const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const result = mergeCleanupResults(
        [DATA_DIR, "/tmp"].map((path) =>
          walkCleanup(path, cutoffMs, { filesOnly: true, filePattern: /\.(log|log\.\d+)$/i })
        )
      );
      audit(adminStore, req, "clear_old_logs", "system", "logs", result);
      res.json({ ok: true, message: "Old logs cleared.", result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to clear logs." });
    }
  });

  router.post("/monitoring/actions/restart-server", requirePerm("*"), (req, res) => {
    audit(adminStore, req, "restart_server", "system", "backend", {});
    res.json({ ok: true, message: "Backend restart requested." });
    setTimeout(() => {
      process.exit(0);
    }, 500).unref();
  });

  router.get("/notifications", requirePerm("*.read"), (_req, res) => {
    res.json(adminService.getNotifications());
  });

  router.get("/activity-logs", requirePerm("*.read"), (req, res) => {
    const limit = Number(req.query.limit ?? 50);
    const offset = Number(req.query.offset ?? 0);
    const action = req.query.action ? String(req.query.action) : undefined;
    const adminId = req.query.adminId ? String(req.query.adminId) : undefined;
    const adminEmail = req.query.adminEmail ? String(req.query.adminEmail) : undefined;
    const filters = { action, adminId, adminEmail };
    res.json({
      total: adminStore.countAuditLogs(filters),
      items: adminStore.getAuditLogs(limit, offset, filters),
    });
  });

  router.get("/history/games", requirePerm("games.read"), (req, res) => {
    const q = req.query.q ? String(req.query.q) : undefined;
    const limit = Number(req.query.limit ?? 25);
    const offset = Number(req.query.offset ?? 0);
    res.json(adminService.getGameHistory({ q, limit, offset }));
  });

  router.get("/history/prizes", requirePerm("games.read"), (req, res) => {
    const q = req.query.q ? String(req.query.q) : undefined;
    const limit = Number(req.query.limit ?? 25);
    const offset = Number(req.query.offset ?? 0);
    res.json(adminService.getPrizeHistory({ q, limit, offset }));
  });

  router.get("/security", requirePerm("*.read"), (_req, res) => {
    res.json(adminStore.getSecurityCenterData());
  });

  router.get("/analytics", requirePerm("analytics.read"), (req, res) => {
    const days = Number(req.query.days ?? 30);
    res.json(adminService.getAnalytics(days));
  });

  router.get("/finance/dashboard", requirePerm("analytics.read"), (req, res) => {
    const days = req.query.days ? Number(req.query.days) : undefined;
    const from = req.query.from ? Number(req.query.from) : undefined;
    const to = req.query.to ? Number(req.query.to) : undefined;
    const period = (req.query.period as "day" | "week" | "month" | undefined) ?? "day";
    if (period !== "day" && period !== "week" && period !== "month") {
      res.status(400).json({ error: "Invalid period. Use day, week, or month." });
      return;
    }
    res.json(adminService.getFinancialDashboard({ days, from, to, period }));
  });

  router.get("/finance/export", requirePerm("analytics.read"), (req, res) => {
    const days = req.query.days ? Number(req.query.days) : 30;
    const from = req.query.from ? Number(req.query.from) : undefined;
    const to = req.query.to ? Number(req.query.to) : undefined;
    const period = (req.query.period as "day" | "week" | "month" | undefined) ?? "day";
    const format = String(req.query.format ?? "csv").toLowerCase();
    const data = adminService.exportFinancialDashboard({ days, from, to, period });

    if (format === "json") {
      res.json(data);
      return;
    }

    const kpiRows = [
      ["Metric", "Value"],
      ["Rake Revenue", data.rakeRevenue],
      ["Gross Rake Revenue", data.grossRakeRevenue],
      ["Net Revenue", data.netRevenue],
      ["Total Prize Pool", data.totalPrizePool],
      ["Total Rake Collected", data.totalRakeCollected],
      ["Total Prize Payouts", data.totalPrizePayouts],
      ["Total Deposits", data.totalDeposits],
      ["Total Withdrawals", data.totalWithdrawals],
      ["Player Wallet Liability", data.playerWalletLiability],
      ["Pending Deposits", data.pendingDeposits],
      ["Pending Withdrawals", data.pendingWithdrawals],
      ["Bonuses & Promotions", data.bonusesAndPromotions],
      ["Refunds", data.refunds],
      ["Operating Costs", data.operatingCosts],
      ["Profit Margin (%)", data.profitMargin],
      ["Active Players", data.activePlayers],
      ["Online Players", data.onlinePlayers],
      ["Games Running (with players)", data.gamesRunning],
      ["Games Completed", data.gamesCompleted],
      ["Largest Prize Paid", data.largestPrizePaid],
    ];

    const timeRows = [
      [],
      ["Period", "Rake", "Net Revenue", "Deposits", "Withdrawals", "Prize Payouts", "Active Players"],
      ...data.revenueOverTime.map((row) => [
        row.key,
        row.rake,
        row.netRevenue,
        row.deposits,
        row.withdrawals,
        row.prizePayouts,
        row.activePlayers,
      ]),
    ];

    const roomRows = [
      [],
      ["Room", "Rake", "Stakes", "Rounds"],
      ...data.revenueByRoom.map((row) => [row.roomName, row.rake, row.stakes, row.rounds]),
    ];

    const csv = [...kpiRows, ...timeRows, ...roomRows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="financial-dashboard-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    res.send(`\uFEFF${csv}`);
  });

  router.get("/voice/settings", requirePerm("games.read"), (_req, res) => {
    try {
      const settings = adminStore.getSettings();
      res.json({ voiceCallouts: settings.voiceCallouts });
    } catch (err) {
      if (err instanceof SettingsMissingError) {
        res.status(503).json({ error: err.message, missingKeys: err.missingKeys });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/settings", requirePerm("*.read"), (_req, res) => {
    try {
      res.json(adminStore.getSettings());
    } catch (err) {
      if (err instanceof SettingsMissingError) {
        res.status(503).json({ error: err.message, missingKeys: err.missingKeys });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/settings/missing", requirePerm("*.read"), (_req, res) => {
    res.json({ missingKeys: adminStore.getMissingSettingsKeys() });
  });

  router.get("/settings/changelog", requirePerm("*.read"), (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const service = getSettingsService();
    res.json({
      total: service.changelogCount(),
      entries: service.listChangelog(limit, offset),
    });
  });

  router.patch("/settings", (req, res) => {
    if (req.admin!.role !== "super_admin") {
      res.status(403).json({ error: "Only super admins can change settings." });
      return;
    }
    try {
      const body = { ...(req.body as Record<string, unknown>) };
      if ("maintenanceAllowlist" in body) {
        body.maintenanceAllowlist = normalizeMaintenanceAllowlist(body.maintenanceAllowlist);
      }
      const settings = adminStore.updateSettings(body, req.admin!.email);
      audit(adminStore, req, "update_settings", "settings", "platform", body);
      if (body && typeof body === "object" && "miniAppContent" in body) {
        io.emit("platform:rules-updated", {
          message: "📢 Rules have been updated.",
          updatedAt: settings.miniAppContent?.updatedAt ?? Date.now(),
        });
      }
      if (
        playerRegistry &&
        ("maintenanceMode" in body || "maintenanceAllowlist" in body || "maintenanceMessage" in body)
      ) {
        const disconnected = enforceMaintenanceOnConnectedSockets(io, adminStore, playerRegistry);
        if (disconnected > 0) {
          audit(adminStore, req, "maintenance_enforce", "settings", "maintenance", {
            disconnected,
            maintenanceMode: settings.maintenanceMode,
            allowlistCount: settings.maintenanceAllowlist?.length ?? 0,
          });
        }
      }
      res.json(settings);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid settings" });
    }
  });

  router.get("/mini-app-content", requirePerm("*.read"), (_req, res) => {
    try {
      const settings = adminStore.getSettings();
      const defaults = loadTranslationDefaults();
      const miniAppContent = normalizeMiniAppContent(settings.miniAppContent);
      const defaultKeys = new Set(Object.keys(defaults.en));
      const customKeys = Object.keys(miniAppContent.overrides)
        .filter((k) => !defaultKeys.has(k))
        .sort();
      const groups = buildMiniAppContentCatalog();
      if (customKeys.length > 0) {
        groups.push({ id: "custom", label: "Custom (added)", keys: customKeys });
      }
      const labels = Object.fromEntries(
        [...defaultKeys, ...customKeys].map((key) => [key, humanizeKey(key)])
      );
      res.json({
        groups,
        defaults,
        iconDefaults: ICON_DEFAULTS,
        miniAppContent,
        labels,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/settings/test-email", (req, res) => {
    if (req.admin!.role !== "super_admin") {
      res.status(403).json({ error: "Only super admins can send test emails." });
      return;
    }
    void (async () => {
      try {
        const notifier = new AdminEmailNotifier(adminStore);
        await notifier.sendTestEmail();
        audit(adminStore, req, "test_email", "settings", "email");
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Failed to send test email" });
      }
    })();
  });

  router.get("/rbac", requirePerm("*.read"), (_req, res) => {
    const roles = Object.keys(ROLE_PERMISSIONS) as AdminRole[];
    res.json({
      roles,
      roleLabels: {
        super_admin: "Super Admin",
        finance: "Finance",
        moderator: "Moderator",
        viewer: "Viewer",
      },
      descriptions: ROLE_DESCRIPTIONS,
      permissions: ROLE_PERMISSIONS,
      catalog: PERMISSION_CATALOG,
      matrix: Object.fromEntries(
        roles.map((role) => [
          role,
          Object.fromEntries(
            PERMISSION_CATALOG.map((entry) => [entry.id, roleHasPermission(role, entry.check)])
          ),
        ])
      ),
    });
  });

  router.get("/admins/overview", requirePerm("*.read"), (_req, res) => {
    res.json(adminStore.getAdminManagementOverview());
  });

  router.get("/admins", requirePerm("*.read"), (_req, res) => {
    res.json(adminStore.listAdmins());
  });

  router.post("/admins", (req, res) => {
    if (req.admin!.role !== "super_admin") {
      res.status(403).json({ error: "Super admin only." });
      return;
    }
    try {
      const { email, name, role, password } = req.body as {
        email?: string;
        name?: string;
        role?: AdminUser["role"];
        password?: string;
      };
      if (!email || !name || !role || !password) {
        res.status(400).json({ error: "All fields required." });
        return;
      }
      const admin = adminStore.createAdmin({ email, name, role, password });
      audit(adminStore, req, "create_admin", "admin", admin.id);
      res.status(201).json(admin);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.patch("/admins/:id", (req, res) => {
    if (req.admin!.role !== "super_admin") {
      res.status(403).json({ error: "Super admin only." });
      return;
    }
    try {
      adminStore.updateAdmin(req.params.id, req.body);
      audit(adminStore, req, "update_admin", "admin", req.params.id, req.body);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/admins/:id/reset-password", (req, res) => {
    if (req.admin!.role !== "super_admin") {
      res.status(403).json({ error: "Super admin only." });
      return;
    }
    try {
      const { password } = req.body as { password?: string };
      if (!password) {
        res.status(400).json({ error: "Password required." });
        return;
      }
      adminStore.resetAdminPassword(req.params.id, password);
      audit(adminStore, req, "reset_admin_password", "admin", req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/mobile/apk/status", requirePerm("*.read"), (_req, res) => {
    const meta = getAdminApkMeta();
    res.json({
      ready: meta.ready,
      size: meta.size,
      versionCode: meta.versionCode,
      versionName: meta.versionName,
      builtAt: meta.builtAt,
      downloadPath: meta.downloadPath,
    });
  });

  router.get("/mobile/apk", requirePerm("*.read"), (_req, res) => {
    const path = resolveAdminApkPath();
    if (!path) {
      res.status(404).json({
        error: "Mobile APK not built yet. On the server run: cd admin && npm run apk:debug",
      });
      return;
    }
    res.download(path, "BingoChamp-Admin.apk");
  });

  router.get("/voice/human/:gender/status", requirePerm("games.read"), (req, res) => {
    if (req.params.gender !== "male" && req.params.gender !== "female") {
      res.status(400).json({ error: "Gender must be male or female." });
      return;
    }
    const gender = req.params.gender;
    const callStyle =
      req.query.callStyle === "number-only" ? "number-only" : "letter-number";
    res.json(humanVoiceStatus(gender as VoiceGender, callStyle));
  });

  router.put("/voice/human/:gender/:stem", requirePerm("*"), (req, res) => {
    try {
      if (req.params.gender !== "male" && req.params.gender !== "female") {
        res.status(400).json({ error: "Gender must be male or female." });
        return;
      }
      const gender = req.params.gender;
      const stem = canonicalHumanStem(String(req.params.stem || ""));
      const ext = String(req.body?.ext || "webm").toLowerCase().replace(/^\./, "");
      const b64 = String(req.body?.audioBase64 || "");
      if (!b64) {
        res.status(400).json({ error: "audioBase64 required" });
        return;
      }
      const data = Buffer.from(b64, "base64");
      const file = saveHumanClip(gender as VoiceGender, stem, ext, data);
      const savedPath = join(HUMAN_VOICE_ROOT, gender, file);
      const publicUrl = `/audio/human/${gender}/${file}`;
      console.info(
        `[voice] admin upload gender=${gender} stem=${stem} savedAs=${file} path=${savedPath} url=${publicUrl}`
      );
      audit(adminStore, req, "upload_human_voice", "voice", `${gender}/${file}`);
      const callStyle =
        req.body?.callStyle === "number-only" ? "number-only" : "letter-number";
      res.json({
        ok: true,
        file,
        savedPath,
        publicUrl,
        normalizedStem: stem,
        status: humanVoiceStatus(gender as VoiceGender, callStyle),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Upload failed" });
    }
  });

  router.delete("/voice/human/:gender/:stem", requirePerm("*"), (req, res) => {
    if (req.params.gender !== "male" && req.params.gender !== "female") {
      res.status(400).json({ error: "Gender must be male or female." });
      return;
    }
    const gender = req.params.gender;
    const stem = canonicalHumanStem(String(req.params.stem || ""));
    const deleted = deleteHumanClip(gender as VoiceGender, stem);
    if (deleted) {
      audit(adminStore, req, "delete_human_voice", "voice", `${gender}/${stem}`);
    }
    const callStyle =
      req.query.callStyle === "number-only" ? "number-only" : "letter-number";
    res.json({ ok: deleted, status: humanVoiceStatus(gender as VoiceGender, callStyle) });
  });

  if (broadcastService) {
    const resolveDeliveryLog = (req: Request) => {
      const status = req.query.status;
      const sourceRaw = req.query.source;
      const sourceId = typeof req.query.broadcastId === "string" ? req.query.broadcastId : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const source =
        sourceRaw === "broadcast" ||
        sourceRaw === "jackpot" ||
        sourceRaw === "system" ||
        sourceRaw === "bot" ||
        sourceRaw === "support" ||
        sourceRaw === "event"
          ? sourceRaw
          : undefined;
      const logService = messagingService ?? broadcastService;
      const result = logService.listDeliveryLog({
        limit: Number.isFinite(limit) ? limit : 50,
        offset: Number.isFinite(offset) ? offset : 0,
        status: status === "sent" || status === "failed" ? status : undefined,
        source,
        sourceId,
      });
      const bot = getBotInfo();
      const botUsername = bot?.username?.replace(/^@/, "") ?? null;
      return {
        ...result,
        stats: logService.deliveryLogStats(),
        sender: {
          name: "Bingo Champ",
          username: botUsername ? `@${botUsername}` : null,
          photoUrl: getBotPhotoUrl(botUsername),
        },
      };
    };

    const templates = () => {
      if (!messagingService) throw new Error("Messaging service not configured");
      return messagingService;
    };

    router.get("/broadcasts", requirePerm("broadcast.read"), (_req, res) => {
      res.json({
        items: broadcastService.list(),
        audienceSize: broadcastService.audienceSize(),
        audienceSegments: broadcastService.audienceSegments(),
      });
    });

    router.get("/broadcasts/audience", requirePerm("broadcast.read"), (req, res) => {
      const segmentRaw = typeof req.query.segment === "string" ? req.query.segment : "all";
      const segments = broadcastService.audienceSegments();
      const segment = segments.some((s) => s.id === segmentRaw) ? segmentRaw : "all";
      res.json({
        audienceSize: broadcastService.audienceSize(segment as never),
        segment,
        segments,
      });
    });

    router.get("/messaging/meta", requirePerm("broadcast.read"), (_req, res) => {
      res.json(messagingService?.meta() ?? {
        audienceSegments: broadcastService.audienceSegments(),
        categories: [],
        triggers: [],
        sources: [],
        placeholders: [],
      });
    });

    router.get("/messaging/delivery-log", requirePerm("broadcast.read"), (req, res) => {
      res.json(resolveDeliveryLog(req));
    });

    router.get("/messaging/analytics", requirePerm("broadcast.read"), (_req, res) => {
      const entries = messagingService?.allDeliveryEntries() ?? [];
      res.json(computeMessagingAnalytics(entries, wallet, engine));
    });

    router.get("/messaging/templates", requirePerm("broadcast.read"), (_req, res) => {
      res.json({
        items: templates().listTemplatesForAdmin(),
        ...templates().meta(),
      });
    });

    router.post("/messaging/templates", requirePerm("broadcast.*"), (req, res) => {
      try {
        const body = req.body as {
          title?: string;
          category?: string;
          description?: string;
          titleEn?: string;
          titleAm?: string;
          bodyEn?: string;
          bodyAm?: string;
          placeholders?: string[];
          buttons?: unknown;
        };
        const items = templates().createTemplate({
          title: body.title ?? "",
          category: body.category as never,
          description: body.description,
          titleEn: body.titleEn,
          titleAm: body.titleAm,
          bodyEn: body.bodyEn ?? "",
          bodyAm: body.bodyAm,
          placeholders: Array.isArray(body.placeholders) ? body.placeholders : undefined,
          buttons: Array.isArray(body.buttons) ? body.buttons : undefined,
        });
        res.status(201).json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Create failed" });
      }
    });

    router.patch("/messaging/templates/:id", requirePerm("broadcast.*"), (req, res) => {
      try {
        const body = req.body as {
          title?: string;
          titleEn?: string;
          titleAm?: string;
          bodyEn?: string;
          bodyAm?: string;
          placeholders?: string[];
          buttons?: unknown | null;
        };
        const items = templates().updateTemplate(req.params.id, {
          title: body.title,
          titleEn: body.titleEn,
          titleAm: body.titleAm,
          bodyEn: body.bodyEn,
          bodyAm: body.bodyAm,
          placeholders: Array.isArray(body.placeholders) ? body.placeholders : undefined,
          buttons: body.buttons === null ? null : Array.isArray(body.buttons) ? body.buttons : undefined,
        });
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Update failed" });
      }
    });

    router.delete("/messaging/templates/:id", requirePerm("broadcast.*"), (req, res) => {
      try {
        const items = templates().deleteTemplate(req.params.id);
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Delete failed" });
      }
    });

    router.post("/messaging/templates/:id/reset", requirePerm("broadcast.*"), (req, res) => {
      try {
        const items = templates().resetTemplate(req.params.id);
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Reset failed" });
      }
    });

    router.post("/messaging/templates/:id/test", requirePerm("broadcast.*"), (req, res) => {
      void (async () => {
        try {
          const playerId = typeof req.body?.playerId === "string" ? req.body.playerId.trim() : "";
          if (!playerId) {
            res.status(400).json({ error: "playerId required" });
            return;
          }
          const result = await broadcastService.sendTemplateTest(req.params.id, playerId);
          audit(adminStore, req, "send_template_test", "messaging_template", req.params.id, { playerId });
          res.json(result);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : "Test send failed" });
        }
      })();
    });

    router.get("/broadcasts/delivery-log", requirePerm("broadcast.read"), (req, res) => {
      res.json(resolveDeliveryLog(req));
    });

    router.get("/broadcasts/telegram-templates", requirePerm("broadcast.read"), (_req, res) => {
      res.json({ items: broadcastService.listTelegramTemplates() });
    });

    router.get("/bot-messages", requirePerm("broadcast.read"), (_req, res) => {
      const meta = templates().meta();
      res.json({
        items: templates().listTemplatesForAdmin(),
        categories: meta.categories,
        placeholders: meta.placeholders,
        triggers: meta.triggers,
      });
    });

    router.post("/bot-messages", requirePerm("broadcast.*"), (req, res) => {
      try {
        const body = req.body as {
          title?: string;
          category?: string;
          description?: string;
          titleEn?: string;
          titleAm?: string;
          bodyEn?: string;
          bodyAm?: string;
          placeholders?: string[];
          buttons?: unknown;
        };
        const items = broadcastService.createBotMessageTemplate({
          title: body.title ?? "",
          category: body.category as never,
          description: body.description,
          titleEn: body.titleEn,
          titleAm: body.titleAm,
          bodyEn: body.bodyEn ?? "",
          bodyAm: body.bodyAm,
          placeholders: Array.isArray(body.placeholders) ? body.placeholders : undefined,
          buttons: Array.isArray(body.buttons) ? body.buttons : undefined,
        });
        res.status(201).json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Create failed" });
      }
    });

    router.patch("/bot-messages/:id", requirePerm("broadcast.*"), (req, res) => {
      try {
        const body = req.body as {
          title?: string;
          titleEn?: string;
          titleAm?: string;
          bodyEn?: string;
          bodyAm?: string;
          placeholders?: string[];
          buttons?: unknown | null;
        };
        const items = broadcastService.updateBotMessageTemplate(req.params.id, {
          title: body.title,
          titleEn: body.titleEn,
          titleAm: body.titleAm,
          bodyEn: body.bodyEn,
          bodyAm: body.bodyAm,
          placeholders: Array.isArray(body.placeholders) ? body.placeholders : undefined,
          buttons: body.buttons === null ? null : Array.isArray(body.buttons) ? body.buttons : undefined,
        });
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Update failed" });
      }
    });

    router.delete("/bot-messages/:id", requirePerm("broadcast.*"), (req, res) => {
      try {
        const items = broadcastService.deleteBotMessageTemplate(req.params.id);
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Delete failed" });
      }
    });

    router.post("/bot-messages/:id/reset", requirePerm("broadcast.*"), (req, res) => {
      try {
        const items = broadcastService.resetTelegramTemplate(req.params.id);
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Reset failed" });
      }
    });

    router.patch("/broadcasts/telegram-templates/:id", requirePerm("broadcast.*"), (req, res) => {
      try {
        const bodyText = typeof req.body?.body === "string" ? req.body.body : undefined;
        const bodyEn = typeof req.body?.bodyEn === "string" ? req.body.bodyEn : bodyText;
        const bodyAm = typeof req.body?.bodyAm === "string" ? req.body.bodyAm : bodyText;
        if (
          bodyEn !== undefined ||
          bodyAm !== undefined ||
          req.body?.title ||
          req.body?.buttons ||
          req.body?.placeholders
        ) {
          const items = broadcastService.updateBotMessageTemplate(req.params.id, {
            title: req.body?.title,
            titleEn: req.body?.titleEn,
            titleAm: req.body?.titleAm,
            bodyEn,
            bodyAm,
            placeholders: Array.isArray(req.body?.placeholders) ? req.body.placeholders : undefined,
            buttons: req.body?.buttons,
          });
          res.json({ items });
          return;
        }
        const items = broadcastService.updateTelegramTemplate(req.params.id, bodyText ?? "");
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Update failed" });
      }
    });

    router.post("/broadcasts/telegram-templates/:id/reset", requirePerm("broadcast.*"), (req, res) => {
      try {
        const items = broadcastService.resetTelegramTemplate(req.params.id);
        res.json({ items });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Reset failed" });
      }
    });

    router.post("/broadcasts/preview", requirePerm("broadcast.read"), (req, res) => {
      try {
        const body = req.body as {
          title?: string;
          textEn?: string;
          textAm?: string;
          templateId?: string | null;
          audienceSegment?: string;
          attachmentId?: string | null;
        };
        const preview = broadcastService.preview({
          ...body,
          audienceSegment: parseAudienceSegment(body.audienceSegment),
        });
        res.json(preview);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Invalid preview" });
      }
    });

    router.post("/broadcasts/attachments", requirePerm("broadcast.*"), (req, res) => {
      try {
        const body = req.body as { fileBase64?: string; mime?: string; fileName?: string };
        if (!body.fileBase64 || !body.mime) {
          res.status(400).json({ error: "fileBase64 and mime are required" });
          return;
        }
        const attachment = saveBroadcastAttachment({
          fileBase64: body.fileBase64,
          mime: body.mime,
          fileName: body.fileName,
        });
        res.status(201).json(attachment);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Upload failed" });
      }
    });

    router.get("/broadcasts/attachments/:attachmentId", requirePerm("broadcast.read"), (req, res) => {
      const file = readBroadcastAttachmentFile(req.params.attachmentId);
      if (!file) {
        res.status(404).json({ error: "Attachment not found" });
        return;
      }
      res.setHeader("Content-Type", file.mime);
      res.setHeader("Content-Disposition", `inline; filename="${file.fileName}"`);
      res.send(file.buffer);
    });

    router.get("/broadcasts/:id", requirePerm("broadcast.read"), (req, res) => {
      const record = broadcastService.get(req.params.id);
      if (!record) {
        res.status(404).json({ error: "Broadcast not found" });
        return;
      }
      res.json(record);
    });

    router.post("/broadcasts", requirePerm("broadcast.*"), async (req, res) => {
      const raw = req.body as BroadcastCreateBody;
      const body: BroadcastCreateBody = {
        ...raw,
        audienceSegment: parseAudienceSegment(raw.audienceSegment),
      };
      try {
        const admin = { id: req.admin!.id, email: req.admin!.email };
        const scheduledAt =
          typeof body.scheduledAt === "number" && body.scheduledAt > Date.now() ? body.scheduledAt : null;

        let record;
        if (body.saveDraft) {
          record = broadcastService.createDraft(body, admin);
        } else if (scheduledAt) {
          record = await broadcastService.createAndSend(body, admin, scheduledAt);
        } else {
          record = await broadcastService.createAndSend(body, admin, null);
        }

        audit(adminStore, req, "broadcast.create", "broadcast", record.id, {
          status: record.status,
          scheduledAt: record.scheduledAt,
          scheduleMode: record.scheduleMode,
        });
        res.status(201).json(record);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create broadcast" });
      }
    });

    router.patch("/broadcasts/:id", requirePerm("broadcast.*"), (req, res) => {
      const raw = req.body as BroadcastCreateBody;
      const body: BroadcastCreateBody = {
        ...raw,
        audienceSegment: raw.audienceSegment
          ? parseAudienceSegment(raw.audienceSegment)
          : undefined,
      };
      const updated = broadcastService.update(req.params.id, body);
      if (!updated) {
        res.status(404).json({ error: "Broadcast not found or cannot be edited" });
        return;
      }
      audit(adminStore, req, "broadcast.update", "broadcast", updated.id);
      res.json(updated);
    });

    router.post("/broadcasts/:id/schedule", requirePerm("broadcast.*"), (req, res) => {
      const body = req.body as BroadcastCreateBody & { scheduledAt?: number };
      const { scheduledAt } = body;
      if (!scheduledAt || scheduledAt <= Date.now()) {
        res.status(400).json({ error: "scheduledAt must be a future timestamp" });
        return;
      }
      try {
        const updated = broadcastService.schedule(req.params.id, scheduledAt, body);
        if (!updated) {
          res.status(404).json({ error: "Broadcast not found or cannot be scheduled" });
          return;
        }
        audit(adminStore, req, "broadcast.schedule", "broadcast", updated.id, { scheduledAt });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Schedule failed" });
      }
    });

    router.post("/broadcasts/:id/send", requirePerm("broadcast.*"), async (req, res) => {
      try {
        const updated = await broadcastService.sendNow(req.params.id);
        if (!updated) {
          res.status(404).json({ error: "Broadcast not found" });
          return;
        }
        audit(adminStore, req, "broadcast.send", "broadcast", updated.id, {
          sentCount: updated.sentCount,
          failedCount: updated.failedCount,
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Send failed" });
      }
    });

    router.post("/broadcasts/:id/cancel", requirePerm("broadcast.*"), (req, res) => {
      const updated = broadcastService.cancel(req.params.id);
      if (!updated) {
        res.status(404).json({ error: "Broadcast not found or not scheduled" });
        return;
      }
      audit(adminStore, req, "broadcast.cancel", "broadcast", updated.id);
      res.json(updated);
    });

    router.delete("/broadcasts/:id", requirePerm("broadcast.*"), (req, res) => {
      const ok = broadcastService.delete(req.params.id);
      if (!ok) {
        res.status(404).json({ error: "Broadcast not found or cannot be deleted" });
        return;
      }
      audit(adminStore, req, "broadcast.delete", "broadcast", req.params.id);
      res.json({ ok: true });
    });
  }

  return router;
}
