import "dotenv/config";
import cors from "cors";
import { existsSync } from "fs";
import { join } from "path";
import { networkInterfaces } from "os";
import express from "express";
import { createServer } from "http";
import { Server, type Socket } from "socket.io";
import { BingoEngine } from "./BingoEngine.js";
import { PERMANENT_CARD_COUNT } from "./permanentCards.js";
import { resolvePlayerIdentity } from "./telegramAuth.js";
import { WalletStore } from "./wallet/WalletStore.js";
import { createWalletRouter } from "./wallet/routes.js";
import { toPlayerPaymentConfig } from "./paymentAccounts.js";
import { normalizeHeaderAds, toPublicHeaderAds } from "./headerAds.js";
import { buildRulesContextsMap } from "./contentContext.js";
import { toPublicMiniAppContent, normalizeMiniAppContent } from "./miniAppContent/normalize.js";
import { toPublicVoiceCallouts } from "./voiceCallouts.js";
import {
  canonicalHumanStem,
  ensureHumanVoiceDirs,
  HUMAN_VOICE_ROOT,
  resolveClipFile,
} from "./voice/humanVoicePack.js";
import { installErrorLogHandlers } from "./processErrorLog.js";

installErrorLogHandlers();

import { allocateRakeShares, roundEtb } from "./economy/poolMath.js";

import { AdminStore } from "./admin/AdminStore.js";
import { AdminService } from "./admin/AdminService.js";
import { createAdminRouter } from "./admin/routes.js";
import type { EndedResult } from "./types.js";
import type { WalletSnapshot } from "./wallet/types.js";
import { DepositVerificationService } from "./payments/DepositVerificationService.js";
import { ReceivedTransfersStore } from "./payments/received-transfers/ReceivedTransfersStore.js";
import { GatewayHeartbeatStore } from "./payments/sms/GatewayHeartbeatStore.js";
import { createSmsWebhookRouter } from "./payments/sms/webhookRoutes.js";
import { AdminEmailNotifier } from "./notifications/AdminEmailNotifier.js";
import { ReferralStore } from "./referrals/ReferralStore.js";
import { LeaderboardStore } from "./leaderboard/LeaderboardStore.js";
import { PerformanceRankingStore } from "./leaderboard/PerformanceRankingStore.js";
import { buildLeaderboardRewardPreviews } from "./leaderboard/rewards.js";
import { JackpotStore } from "./jackpot/JackpotStore.js";
import { JackpotService } from "./jackpot/JackpotService.js";
import { createJackpotRouter } from "./jackpot/routes.js";
import { JACKPOT_ROOM_ID } from "./jackpot/types.js";
import { initSettingsService } from "./settings/index.js";
import { SettingsMissingError } from "./settings/errors.js";
import { TelegramBot, parseTelegramAdminIds } from "./telegram/TelegramBot.js";
import { BotLocaleStore } from "./telegram/BotLocaleStore.js";
import { parseTelegramIdSet } from "./telegram/supportRelay.js";
import { SupportStore } from "./support/SupportStore.js";
import { SupportService } from "./support/SupportService.js";
import { createSupportRouter } from "./support/routes.js";
import { ensureSupportAttachmentsDir } from "./support/attachments.js";
import { getBotInfo, initBotInfo } from "./telegram/botInfo.js";
import { TelegramNotifier } from "./notifications/TelegramNotifier.js";
import { TelegramMessageLogStore } from "./notifications/TelegramMessageLogStore.js";
import { TelegramTemplateStore } from "./notifications/TelegramTemplateStore.js";
import { PlayerRegistry } from "./players/PlayerRegistry.js";
import { RegistrationAttemptStore } from "./players/RegistrationAttemptStore.js";
import { createPlayerRouter } from "./players/routes.js";
import { BroadcastStore } from "./broadcast/BroadcastStore.js";
import { BroadcastService } from "./broadcast/BroadcastService.js";
import { MessagingService } from "./messaging/MessagingService.js";
import { ensureBroadcastAttachmentsDir } from "./broadcast/attachments.js";
import { toPublicWinPatterns } from "./winPatterns.js";
import { initRedis, getRedisHealthSnapshot, getRedisClient } from "./redis/index.js";
import { BotStore } from "./bots/BotStore.js";
import { BotOrchestrator } from "./bots/BotOrchestrator.js";
import {
  enforceMaintenanceOnConnectedSockets,
  rejectSocketIfMaintenance,
} from "./maintenance.js";
import {
  buildLobbyBillKey,
  decideLobbyBillingIdempotency,
  maxCardsReachedMessage,
} from "./lobbyBilling.js";
import { isFeatureEnabled, normalizeFeatureFlags } from "./featureFlags.js";
import {
  getReadiness,
  installGracefulShutdown,
  isAcceptingTraffic,
  markReady,
} from "./gracefulShutdown.js";

const PORT = Number(process.env.PORT) || 3001;
const DEFAULT_ROOM = "lobby";
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const DEV_MODE = process.env.DEV_MODE === "true";
const WEB_APP_URL = (
  process.env.TELEGRAM_WEBAPP_URL ||
  process.env.PUBLIC_URL ||
  "https://bingochampgame.lat"
).replace(/\/$/, "");
const ADMIN_SECRET = process.env.ADMIN_SECRET ?? "bingo-admin-dev";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "admin123";

const paymentConfig = {
  teleBirr: {
    account: process.env.TELEBIRR_ACCOUNT ?? "0912345678",
    name: process.env.TELEBIRR_NAME ?? "Bingo Champ",
  },
  cbe: {
    account: process.env.CBE_ACCOUNT ?? "1000123456789",
    name: process.env.CBE_NAME ?? "Bingo Champ PLC",
  },
};

const app = express();
app.use(
  cors({
    origin: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Admin-Token"],
  })
);
app.use(express.json({ limit: "8mb" }));

ensureHumanVoiceDirs();
app.get("/audio/human/:gender/:file", (req, res, next) => {
  const gender = req.params.gender;
  if (gender !== "male" && gender !== "female") {
    next();
    return;
  }
  const requested = req.params.file;
  const directPath = join(HUMAN_VOICE_ROOT, gender, requested);
  if (existsSync(directPath)) {
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.setHeader("Accept-Ranges", "bytes");
    console.log(`[voice] served ${directPath}`);
    res.sendFile(directPath);
    return;
  }
  const stem = canonicalHumanStem(requested.replace(/\.[^.]+$/, ""));
  const resolved = resolveClipFile(gender, stem);
  if (resolved.file) {
    const resolvedPath = join(HUMAN_VOICE_ROOT, gender, resolved.file);
    if (existsSync(resolvedPath)) {
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      res.setHeader("Accept-Ranges", "bytes");
      console.log(`[voice] served resolved ${resolvedPath} (requested ${requested})`);
      res.sendFile(resolvedPath);
      return;
    }
  }
  console.error(
    `[voice] playback missing gender=${gender} requested=${requested} stem=${stem} folder=${join(HUMAN_VOICE_ROOT, gender)} ttsFallback=${resolved.ttsFallback ?? "none"}`
  );
  next();
});
app.use(
  "/audio/human",
  express.static(HUMAN_VOICE_ROOT, {
    fallthrough: true,
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      res.setHeader("Accept-Ranges", "bytes");
      console.log(`[voice] served ${filePath}`);
    },
  })
);

app.get("/api/voice/resolve/:gender/:stem", (req, res) => {
  const gender = req.params.gender;
  if (gender !== "male" && gender !== "female") {
    res.status(400).json({ error: "Gender must be male or female." });
    return;
  }
  const resolved = resolveClipFile(gender, req.params.stem);
  res.json({
    stem: req.params.stem,
    file: resolved.file,
    path: resolved.resolvedPath,
    triedStems: resolved.triedStems,
    triedUrls: resolved.triedUrls,
    fallbackAmharicUrl: resolved.fallbackAmharicUrl,
    ttsFallback: resolved.ttsFallback,
    url: resolved.file ? `/audio/human/${gender}/${resolved.file}` : resolved.fallbackAmharicUrl,
  });
});

const adminStore = new AdminStore(ADMIN_PASSWORD);
const settingsService = initSettingsService();
const telegramAdminIds = parseTelegramAdminIds(process.env.TELEGRAM_ADMIN_IDS);
const telegramNotifier = new TelegramNotifier(BOT_TOKEN);
const telegramTemplateStore = new TelegramTemplateStore();
const telegramMessageLog = new TelegramMessageLogStore();
const messagingService = new MessagingService(telegramTemplateStore, telegramMessageLog);

settingsService.setErrorReporter((message) => {
  console.error(`[settings] ${message}`);
  if (!BOT_TOKEN || telegramAdminIds.size === 0) return;
  void (async () => {
    const rendered = telegramTemplateStore.render(
      "settings_error_admin",
      { errorMessage: message },
      { locale: "en" }
    );
    for (const chatId of telegramAdminIds) {
      await telegramNotifier.sendMessage(chatId, rendered.text);
    }
  })();
});

const playerRegistry = new PlayerRegistry();
const botStore = new BotStore();
const registrationAttemptStore = new RegistrationAttemptStore();
registrationAttemptStore.seedFromRegistry(playerRegistry);
ensureSupportAttachmentsDir();
ensureBroadcastAttachmentsDir();
const supportStore = new SupportStore();
const supportGroupId = process.env.TELEGRAM_SUPPORT_GROUP_ID?.trim();
const supportAgentIds = parseTelegramIdSet(process.env.TELEGRAM_SUPPORT_AGENT_IDS);

try {
  settingsService.assertComplete();
} catch (err) {
  if (err instanceof SettingsMissingError) {
    console.error(`Settings incomplete: ${err.missingKeys.join(", ")}`);
    console.error("Configure via Telegram /set or admin dashboard.");
  } else {
    throw err;
  }
}

const adminEmailNotifier = new AdminEmailNotifier(adminStore);
adminStore.setSecurityEventHook((event) => adminEmailNotifier.notifySecurity(event));
const referralStore = new ReferralStore();
referralStore.setSettingsProvider(() => {
  const p = adminStore.getSettings().platform;
  return {
    enabled: p.referralBonusEnabled !== false,
    bonusAmount:
      typeof p.referralBonusAmount === "number" && Number.isFinite(p.referralBonusAmount)
        ? Math.max(0, Math.round(p.referralBonusAmount))
        : 50,
    minDeposit:
      typeof p.referralBonusMinDeposit === "number" && Number.isFinite(p.referralBonusMinDeposit)
        ? Math.max(0, Math.round(p.referralBonusMinDeposit))
        : 50,
  };
});
const leaderboardStore = new LeaderboardStore();
const performanceRankingStore = new PerformanceRankingStore();
const jackpotStore = new JackpotStore();

const walletStore = new WalletStore(
  () => adminStore.getSettings().platform.defaultPlayerBalance
);
walletStore.setReferralDepositHook((deposit) => {
  referralStore.processDepositBonus(deposit, walletStore);
});
walletStore.setDepositBonusSettingsProvider(() => {
  const p = adminStore.getSettings().platform;
  return {
    enabled: Boolean(p.depositBonusEnabled),
    percent: p.depositBonusPercent ?? 0,
    minAmount: p.depositBonusMinAmount ?? 0,
  };
});

const botLocaleStore = new BotLocaleStore();

const supportService = new SupportService(supportStore, playerRegistry, walletStore, {
  botToken: BOT_TOKEN,
  supportGroupId,
  supportAgentIds,
  templateStore: telegramTemplateStore,
  messageLog: telegramMessageLog,
  localeStore: botLocaleStore,
});

let telegramBot: TelegramBot | undefined;
if (BOT_TOKEN) {
  telegramBot = new TelegramBot(
    BOT_TOKEN,
    settingsService,
    telegramAdminIds,
    playerRegistry,
    walletStore,
    WEB_APP_URL,
    supportStore,
    supportService,
    supportGroupId,
    referralStore,
    telegramTemplateStore,
    telegramMessageLog,
    botLocaleStore
  );
  telegramBot.setRegistrationAttemptStore(registrationAttemptStore);
  telegramBot.start();
  console.log(
    "Telegram bot listening (player menu + /deposit /withdraw + admin /set, /get, /missing" +
      (supportGroupId ? ", support relay" : "") +
      ")"
  );
}

app.use(
  "/api/player",
  createPlayerRouter(playerRegistry, walletStore, BOT_TOKEN, DEV_MODE, registrationAttemptStore)
);
app.use("/api/player/support", createSupportRouter(supportService, BOT_TOKEN, DEV_MODE));

const SMS_GATEWAY_SECRET = process.env.SMS_GATEWAY_SECRET?.trim() ?? "";

const receivedTransfers = new ReceivedTransfersStore();
const gatewayHeartbeatStore = new GatewayHeartbeatStore();

const depositVerification = new DepositVerificationService(
  walletStore,
  adminStore,
  receivedTransfers,
  (playerId, snapshot) => {
    walletVerificationNotify?.(playerId, snapshot);
    void telegramBot?.notifyDepositCredited(playerId, snapshot);
  }
);

walletStore.setTransferClaimHook((txnId, playerId, depositId) => {
  const result = receivedTransfers.claim(txnId, playerId, depositId);
  return result.ok ? { ok: true } : { ok: false, reason: result.reason };
});
walletStore.setTransferReleaseHook((txnId, depositId) => {
  receivedTransfers.releaseIfOwned(txnId, depositId);
});

let walletVerificationNotify: ((playerId: string, snapshot: WalletSnapshot) => void) | undefined;

telegramBot?.configureWalletFlow({
  getPaymentAccounts: () => adminStore.getSettings().paymentAccounts,
  getPayoutRules: () => adminStore.getSettings().payoutRules,
  depositVerification,
  onDepositCreated: (request) => adminEmailNotifier.notifyDeposit(request),
  onWithdrawalCreated: (request) => adminEmailNotifier.notifyWithdrawal(request),
  notifyPlayer: (playerId, snapshot) => walletVerificationNotify?.(playerId, snapshot),
});

app.use("/api/wallet", createWalletRouter(
  walletStore,
  () => toPlayerPaymentConfig(adminStore.getSettings().paymentAccounts),
  ADMIN_SECRET,
  () => adminStore.getSettings().payoutRules,
  depositVerification,
  {
    onDepositCreated: (request) => adminEmailNotifier.notifyDeposit(request),
    onWithdrawalCreated: (request) => adminEmailNotifier.notifyWithdrawal(request),
  },
  referralStore,
  BOT_TOKEN,
  telegramNotifier,
  playerRegistry
));

app.use(
  "/webhooks/sms",
  createSmsWebhookRouter(
    receivedTransfers,
    adminStore,
    SMS_GATEWAY_SECRET,
    depositVerification,
    gatewayHeartbeatStore,
    walletStore,
    (playerId, snapshot) => walletVerificationNotify?.(playerId, snapshot)
  )
);

app.get("/health", (_req, res) => {
  const missing = settingsService.getMissingKeys();
  const readiness = getReadiness();
  const settingsOk = missing.length === 0;
  const accepting = isAcceptingTraffic() && settingsOk;
  const body = {
    status: accepting ? "ok" : readiness.draining ? "draining" : "not_ready",
    service: "bingo-champ-backend",
    telegramAuth: Boolean(BOT_TOKEN),
    devMode: DEV_MODE,
    walletApi: true,
    settingsComplete: settingsOk,
    missingSettings: missing,
    ready: readiness.ready,
    draining: readiness.draining,
  };
  // Non-2xx so Docker/nginx healthchecks fail while draining or before ready.
  if (!accepting) {
    res.status(503).json(body);
    return;
  }
  res.json(body);
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

const broadcastStore = new BroadcastStore();
const broadcastService = new BroadcastService(
  broadcastStore,
  playerRegistry,
  telegramNotifier,
  messagingService,
  walletStore,
  io
);
broadcastService.startScheduler();

for (const bot of botStore.list()) {
  if (!playerRegistry.get(bot.playerId)) {
    playerRegistry.createBot({
      playerId: bot.playerId,
      botProfileId: bot.id,
      name: bot.name,
      telegramUserId: -Math.max(1, bot.createdAt),
    });
  }
}

walletVerificationNotify = (playerId, snapshot) => {
  for (const socket of io.sockets.sockets.values()) {
    if ((socket.data as SocketData).playerId === playerId) {
      socket.emit("wallet:updated", snapshot);
    }
  }
};

const engine = new BingoEngine();
engine.setWalletHooks({
  getBalance: (playerId) => walletStore.ensurePlayerBalance(playerId),
});
engine.setSettingsProvider(() => {
  const s = adminStore.getSettings();
  return {
    defaultRoomConfig: s.defaultRoomConfig,
    gameTimers: s.gameTimers,
    maxCardsPerPlayer: s.platform.maxCardsPerPlayer,
    winPatterns: s.winPatterns,
  };
});
const adminService = new AdminService(engine, walletStore, adminStore);
adminService.setSocketServer(io);
adminService.setJackpotStore(jackpotStore);

engine.bootstrapActiveRooms();

const jackpotService = new JackpotService(
  jackpotStore,
  walletStore,
  performanceRankingStore,
  telegramNotifier,
  engine,
  () => adminStore.getSettings().jackpot,
  telegramTemplateStore,
  telegramMessageLog,
  playerRegistry
);
jackpotService.setOnUpdated(() => {
  io.emit("jackpot:updated", jackpotService.getPublicStatus());
});
jackpotService.setOnPrizePaid((playerId) => {
  const snapshot = walletStore.getSnapshot(playerId);
  for (const socket of io.sockets.sockets.values()) {
    if ((socket.data as SocketData).playerId === playerId) {
      socket.emit("wallet:updated", snapshot);
    }
  }
});
jackpotService.start();

app.use("/api/jackpot", createJackpotRouter(jackpotService));

for (const [roomId, winners] of leaderboardStore.winnersByRoom()) {
  engine.seedRecentWinners(roomId, winners);
}

app.get("/api/leaderboard", (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const period =
    req.query.period === "today" || req.query.period === "week" || req.query.period === "last10"
      ? req.query.period
      : "last10";
  const roomId = typeof req.query.roomId === "string" && req.query.roomId ? req.query.roomId : undefined;

  const rewardConfig = adminStore.getSettings().leaderboardRewards;
  const rewardPreviews = buildLeaderboardRewardPreviews(
    rewardConfig,
    performanceRankingStore,
    walletStore
  );
  const activeRewards =
    period === "today" ? rewardPreviews.daily : period === "week" ? rewardPreviews.weekly : null;

  const winnersPeriod = period === "last10" ? "all" : period;

  res.json({
    winners: leaderboardStore.listWinners({ limit, period: winnersPeriod, roomId }),
    topPlayers: performanceRankingStore.getTopPlayers({ limit, period, roomId }),
    summary: performanceRankingStore.getSummary(period),
    period,
    rewardPreviews,
    activeRewards,
    rewardConfig: {
      daily: { enabled: rewardConfig.daily.enabled, winnerCount: rewardConfig.daily.winnerCount, mode: rewardConfig.daily.mode },
      weekly: { enabled: rewardConfig.weekly.enabled, winnerCount: rewardConfig.weekly.winnerCount, mode: rewardConfig.weekly.mode },
    },
  });
});

app.get("/api/platform/status", (_req, res) => {
  const s = adminStore.getSettings();
  const bot = getBotInfo();
  const miniAppContent = normalizeMiniAppContent(s.miniAppContent);
  res.json({
    maintenanceMode: s.maintenanceMode,
    maintenanceMessage: s.maintenanceMessage,
    platformName: s.platform.platformName,
    currency: s.platform.currency,
    welcomeBonusEtb: s.platform.defaultPlayerBalance,
    depositBonusEnabled: Boolean(s.platform.depositBonusEnabled),
    depositBonusPercent: s.platform.depositBonusPercent ?? 0,
    depositBonusMinAmount: s.platform.depositBonusMinAmount ?? 0,
    featureFlags: normalizeFeatureFlags(s.featureFlags),
    headerAds: toPublicHeaderAds(normalizeHeaderAds(s.headerAds)),
    winPatterns: toPublicWinPatterns(s.winPatterns),
    voiceCallouts: toPublicVoiceCallouts(s.voiceCallouts),
    miniAppContent: toPublicMiniAppContent(miniAppContent),
    rulesContexts: buildRulesContextsMap(miniAppContent.overrides),
    botUsername: bot?.username ?? null,
    miniAppShortName: bot?.miniAppShortName || null,
  });
});

app.get("/api/rooms", (_req, res) => {
  res.json({ rooms: engine.listPublicRooms() });
});

function emitRoundStateToRoom(roomId: string): void {
  const room = io.sockets.adapter.rooms.get(roomId);
  if (!room) return;

  for (const socketId of room) {
    const socket = io.sockets.sockets.get(socketId) as Socket | undefined;
    if (!socket) continue;

    const { playerId } = socket.data as SocketData;
    const state = engine.getPlayerRoundState(roomId, playerId);
    console.info("[cards] emit-round-state", {
      roomId,
      playerId,
      cardCount: state.cards.length,
      queued: state.queued,
      skippedRound: state.skippedRound,
    });
    socket.emit("game:round-state", state);
    // Legacy client event — same payload as round-state cards.
    socket.emit("game:card-dealt", {
      cards: state.cards,
      card: state.card,
      queued: state.queued,
    });
  }
}

function emitWalletToPlayer(roomId: string, playerId: string, snapshot: WalletSnapshot): void {
  const room = io.sockets.adapter.rooms.get(roomId);
  if (!room) return;
  for (const socketId of room) {
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) continue;
    if ((socket.data as SocketData).playerId === playerId) {
      socket.emit("wallet:updated", snapshot);
    }
  }
}

function prepareLobbyBilling(
  roomId: string,
  playerId: string,
  newCardCount: number,
): { ok: true } | { ok: false; message: string } {
  const snapshot = engine.getSnapshot(roomId);
  if (snapshot.phase !== "waiting") {
    return { ok: false, message: "Card selection is only available during the lobby countdown." };
  }

  const maxCards = snapshot.maxCardsPerPlayer ?? 4;
  if (newCardCount > maxCards) {
    return { ok: false, message: maxCardsReachedMessage(maxCards) };
  }

  // Materialize default/play balance so affordability matches what admin shows.
  const balance = walletStore.ensurePlayerBalance(playerId);
  const oldPaid = engine.getPlayerPaidCardCount(roomId, playerId);
  const deltaCards = newCardCount - oldPaid;
  if (deltaCards <= 0) return { ok: true };

  const delta = roundEtb(deltaCards * snapshot.stake);
  if (balance < delta) {
    return {
      ok: false,
      message: `Insufficient balance. Need ${delta} ETB (you have ${balance} ETB).`,
    };
  }

  return { ok: true };
}

/**
 * Bill/refund the delta between paid seats and newly reserved seats.
 * Idempotent for crash/retry of the *same* in-flight transition, but NOT for
 * select→deselect→select-again (stale keys are detected and re-charged).
 */
function applyLobbyBilling(
  roomId: string,
  playerId: string,
  newCardCount: number,
): { ok: true; delta: number; before: number; after: number } | { ok: false; message: string } {
  const snapshot = engine.getSnapshot(roomId);
  const maxCards = snapshot.maxCardsPerPlayer ?? 4;
  if (!Number.isFinite(newCardCount) || newCardCount < 0 || newCardCount > maxCards) {
    return { ok: false, message: maxCardsReachedMessage(maxCards) };
  }

  const oldPaid = engine.getPlayerPaidCardCount(roomId, playerId);
  const deltaCards = newCardCount - oldPaid;
  const delta = roundEtb(deltaCards * snapshot.stake);
  const roundNumber = engine.getRoomRoundNumber(roomId);
  const before = walletStore.getBalance(playerId);
  const billKey = buildLobbyBillKey({
    roomId,
    roundNumber,
    playerId,
    oldPaid,
    newCardCount,
    delta,
  });

  console.info("[lobby-billing] begin", {
    roomId,
    playerId,
    roundNumber,
    oldPaid,
    newCardCount,
    deltaCards,
    delta,
    stake: snapshot.stake,
    before,
    billKey,
  });

  if (delta === 0) {
    engine.setPlayerPaidCardCount(roomId, playerId, newCardCount);
    console.info("[lobby-billing] no-op", { playerId, roomId, newCardCount, balance: before });
    return { ok: true, delta: 0, before, after: before };
  }

  const prior = walletStore.getIdempotencyRecord(billKey);
  if (prior) {
    const currentPaid = engine.getPlayerPaidCardCount(roomId, playerId);
    const staleKeyRecoveryEnabled = isFeatureEnabled(
      adminStore.getSettings().featureFlags,
      "lobbyBillingStaleKeyRecovery",
    );
    const decision = decideLobbyBillingIdempotency({
      prior,
      currentPaid,
      oldPaid,
      newCardCount,
      currentBalance: before,
      staleKeyRecoveryEnabled,
    });

    if (decision === "already-complete") {
      console.info("[lobby-billing] already-complete", { playerId, billKey, currentPaid, balance: before });
      return { ok: true, delta: 0, before, after: before };
    }
    if (decision === "crash-recover") {
      engine.setPlayerPaidCardCount(roomId, playerId, newCardCount);
      console.warn("[lobby-billing] crash-recover-set-paid", {
        playerId,
        billKey,
        oldPaid,
        newCardCount,
        balance: before,
      });
      return { ok: true, delta: 0, before, after: before };
    }
    // Stale key after select→deselect→select: refund already restored balance — charge again.
    console.warn("[lobby-billing] stale-idempotency-reapply", {
      playerId,
      billKey,
      currentPaid,
      oldPaid,
      newCardCount,
      balance: before,
      priorBalanceAfter: prior.balanceAfter,
      priorKind: prior.kind,
    });
    walletStore.clearIdempotencyKey(billKey);
  }

  if (delta > 0) {
    const debited = walletStore.tryDebit(playerId, delta, {
      type: "game_loss",
      note: `Round ${roundNumber} — ${newCardCount} card(s)`,
      roomId,
      idempotencyKey: billKey,
    });
    if (!debited) {
      const balance = walletStore.getBalance(playerId);
      console.warn("[lobby-billing] debit-failed", {
        playerId,
        roomId,
        need: delta,
        balance,
        billKey,
      });
      return {
        ok: false,
        message: `Insufficient balance. Need ${delta} ETB (you have ${balance} ETB).`,
      };
    }
    engine.setPlayerPaidCardCount(roomId, playerId, newCardCount);
    const after = walletStore.getBalance(playerId);
    if (Math.abs(after - roundEtb(before - delta)) > 0.01) {
      console.error("[lobby-billing] BALANCE_INCONSISTENCY", {
        playerId,
        roomId,
        before,
        after,
        expected: roundEtb(before - delta),
        delta,
        billKey,
      });
    }
    console.info("[lobby-billing] ok", {
      playerId,
      roomId,
      oldPaid,
      newCardCount,
      delta,
      before,
      after,
      billKey,
    });
    return { ok: true, delta, before, after };
  }

  walletStore.tryCredit(playerId, -delta, {
    type: "game_loss",
    note: `Round ${roundNumber} — card refund`,
    roomId,
    idempotencyKey: billKey,
  });
  engine.setPlayerPaidCardCount(roomId, playerId, newCardCount);
  const after = walletStore.getBalance(playerId);
  console.info("[lobby-billing] ok", {
    playerId,
    roomId,
    oldPaid,
    newCardCount,
    delta,
    before,
    after,
    billKey,
  });
  return { ok: true, delta, before, after };
}

/** Roll back a successful debit when seat reservation must be undone. */
function refundLobbyBillingFailure(
  roomId: string,
  playerId: string,
  amount: number,
  reason: string,
): void {
  const refund = roundEtb(amount);
  if (refund <= 0) return;
  const roundNumber = engine.getRoomRoundNumber(roomId);
  const key = `lobby-rollback:${roomId}:r${roundNumber}:${playerId}:${refund}:${Date.now()}`;
  console.warn("[lobby-billing] auto-refund", {
    playerId,
    roomId,
    refund,
    reason,
    key,
  });
  walletStore.tryCredit(playerId, refund, {
    type: "game_loss",
    note: `Round ${roundNumber} — ${reason}`,
    roomId,
    idempotencyKey: key,
  });
}

type LobbyPickDiff = {
  playerId: string;
  playerName: string;
  added: Set<number>;
  removed: Set<number>;
  numbers: number[];
};

const lobbyPickBroadcasts = new Map<
  string,
  {
    diffs: Map<string, LobbyPickDiff>;
    timer: ReturnType<typeof setTimeout> | null;
  }
>();

function diffNumbers(previous: number[], next: number[]): { added: number[]; removed: number[] } {
  const prevSet = new Set(previous);
  const nextSet = new Set(next);
  return {
    added: next.filter((n) => !prevSet.has(n)),
    removed: previous.filter((n) => !nextSet.has(n)),
  };
}

function clearPendingLobbyPickBroadcasts(roomId: string): void {
  const pending = lobbyPickBroadcasts.get(roomId);
  if (!pending) return;
  if (pending.timer) clearTimeout(pending.timer);
  lobbyPickBroadcasts.delete(roomId);
}

function queueLobbyPickBroadcast(
  roomId: string,
  playerId: string,
  playerName: string,
  previous: number[],
  next: number[]
): void {
  const delta = diffNumbers(previous, next);
  if (delta.added.length === 0 && delta.removed.length === 0) return;

  // Never broadcast picks outside an open lobby — stale timers can resurrect
  // previous-round selections on the next waiting board.
  if (engine.getSnapshot(roomId).phase !== "waiting") return;

  let pending = lobbyPickBroadcasts.get(roomId);
  if (!pending) {
    pending = { diffs: new Map(), timer: null };
    lobbyPickBroadcasts.set(roomId, pending);
  }

  const existing = pending.diffs.get(playerId) ?? {
    playerId,
    playerName,
    added: new Set<number>(),
    removed: new Set<number>(),
    numbers: next,
  };

  for (const n of delta.added) {
    existing.removed.delete(n);
    existing.added.add(n);
  }
  for (const n of delta.removed) {
    existing.added.delete(n);
    existing.removed.add(n);
  }
  existing.numbers = next;
  pending.diffs.set(playerId, existing);

  if (pending.timer) return;
  pending.timer = setTimeout(() => {
    const current = lobbyPickBroadcasts.get(roomId);
    if (!current) return;
    lobbyPickBroadcasts.delete(roomId);
    const snapshot = engine.getSnapshot(roomId);
    if (snapshot.phase !== "waiting") return;
    io.to(roomId).emit("lobby:picks-diff", {
      roundNumber: snapshot.roundNumber,
      diffs: [...current.diffs.values()].map((diff) => ({
        playerId: diff.playerId,
        playerName: diff.playerName,
        added: [...diff.added].sort((a, b) => a - b),
        removed: [...diff.removed].sort((a, b) => a - b),
        numbers: [...diff.numbers].sort((a, b) => a - b),
      })),
      takenNumbers: snapshot.takenNumbers,
    });
  }, 100);
}

function cacheLobbyPickState(roomId: string, playerId: string, playerName: string, numbers: number[]): void {
  const redis = getRedisClient();
  if (!redis) return;

  const key = `lobby:picks:${roomId}`;
  const write = numbers.length > 0
    ? redis.hSet(key, playerId, JSON.stringify({ playerId, playerName, numbers, updatedAt: Date.now() }))
    : redis.hDel(key, playerId);

  void write
    .then(() => redis.expire(key, 60 * 60))
    .catch((err) => console.warn("[redis] failed to cache lobby picks:", err));
}

function clearCachedLobbyPickState(roomId: string): void {
  const redis = getRedisClient();
  if (!redis) return;
  void redis.del(`lobby:picks:${roomId}`).catch((err) => {
    console.warn("[redis] failed to clear lobby picks:", err);
  });
}

function settleRoundWallets(roomId: string, result: EndedResult): void {
  const roundNumber = engine.getRoomRoundNumber(roomId);
  const participants = engine.getRoundBillingParticipants(roomId);
  const winnerIds = new Set(
    result.winners.length > 0
      ? result.winners.map((w) => w.winnerId)
      : result.winnerId
        ? [result.winnerId]
        : []
  );
  const shareByPlayer = new Map(
    result.winners.map((w) => [w.winnerId, w.prizeShare] as const)
  );

  // Use ended-result pool totals so ledger rake matches prizePool = stakes − rake.
  const totalStakes = result.totalStakes;
  const totalRake = result.totalRake;
  const stakeWeights = participants.map((p) => roundEtb(p.stake * p.cardCount));
  const rakeShares = allocateRakeShares(stakeWeights, totalRake);

  for (let i = 0; i < participants.length; i += 1) {
    const { playerId, stake, cardCount } = participants[i];
    const totalStake = stakeWeights[i] ?? roundEtb(stake * cardCount);
    const prizeShare = shareByPlayer.get(playerId) ?? 0;
    const won = prizeShare > 0;
    const rake = rakeShares[i] ?? 0;
    const prepaid = engine.isPlayerStakePrepaid(roomId, playerId);

    if (prepaid) {
      if (rake > 0 && totalStake > 0) {
        walletStore.recordRoundRake(
          playerId,
          rake,
          `Round ${roundNumber} rake`,
          roomId
        );
      }
    } else {
      const debited = walletStore.tryDebit(playerId, totalStake, {
        type: "game_loss",
        note: won
          ? `Round ${roundNumber} stake`
          : winnerIds.size === 0
            ? `Round ${roundNumber} stake (no winner)`
            : `Round ${roundNumber} loss`,
        rake,
        roomId,
      });
      if (!debited) {
        console.warn(
          `[wallet] Skipped settlement for ${playerId} in ${roomId} round ${roundNumber}: insufficient balance (${totalStake} ETB)`
        );
        continue;
      }
    }

    if (won && prizeShare > 0) {
      walletStore.adjustBalance(playerId, prizeShare, {
        type: "game_win",
        note:
          result.winners.length > 1
            ? `Round ${roundNumber} win (split ${result.winners.length}-way)`
            : `Round ${roundNumber} win`,
        roomId,
      });
    }

    emitWalletToPlayer(roomId, playerId, walletStore.getSnapshot(playerId));
  }

  // Sanity: prepaid ledger rake should match pool rake (log only).
  if (Math.abs(totalStakes - totalRake - result.prizePool) > 0.009) {
    console.warn(
      `[wallet] Pool mismatch room=${roomId} round=${roundNumber}: stakes=${totalStakes} rake=${totalRake} prize=${result.prizePool}`
    );
  }
}

function topUpBotBalance(playerId: string, amount: number, note: string): void {
  if (amount <= 0) return;
  walletStore.adjustBalance(playerId, amount, {
    type: "deposit_bonus",
    note: `Bot funding — ${note}`,
  });
}

function joinAutomatedPlayer(roomId: string, playerId: string, playerName: string) {
  const result = engine.joinRoom(roomId, playerId, playerName);
  for (const leave of result.prunedLobbyLeaves ?? []) {
    const refund = Math.round(leave.refundCards * leave.stake * 100) / 100;
    if (refund > 0) {
      walletStore.adjustBalance(leave.playerId, refund, {
        type: "game_loss",
        note: `Round ${leave.roundNumber} — lobby disconnect refund`,
        roomId,
      });
      emitWalletToPlayer(roomId, leave.playerId, walletStore.getSnapshot(leave.playerId));
    }
  }
  io.to(roomId).emit("player:joined", {
    playerId,
    snapshot: result.snapshot,
  });
  return result;
}

function commitAutomatedLobbyPick(
  roomId: string,
  playerId: string,
  playerName: string,
  numbers: number[]
): { ok: boolean; numbers: number[]; previous: number[] } {
  return walletStore.withPlayerLock(playerId, () => {
    const snapshot = engine.getSnapshot(roomId);
    const maxCards = snapshot.maxCardsPerPlayer ?? 4;
    const requestedNumbers = [
      ...new Set(numbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= snapshot.maxPlayers)),
    ].slice(0, maxCards);
    const previousNumbers = engine.getPlayerLuckyNumbers(roomId, playerId);
    const prep = prepareLobbyBilling(roomId, playerId, requestedNumbers.length);
    if (!prep.ok) return { ok: false, numbers: previousNumbers, previous: previousNumbers };
    const result = engine.setLuckyNumbers(roomId, playerId, requestedNumbers, { emitPhase: false });
    if (!result.ok) return { ok: false, numbers: previousNumbers, previous: previousNumbers };
    const accepted = engine.getPlayerLuckyNumbers(roomId, playerId);
    const billed = applyLobbyBilling(roomId, playerId, accepted.length);
    if (!billed.ok) {
      engine.setLuckyNumbers(roomId, playerId, previousNumbers, { emitPhase: false });
      return { ok: false, numbers: previousNumbers, previous: previousNumbers };
    }
    const luckyNumbers = engine.getPlayerLuckyNumbers(roomId, playerId);
    if (luckyNumbers.length !== engine.getPlayerPaidCardCount(roomId, playerId)) {
      console.error("[lobby-billing] paid/picks mismatch (bot)", {
        playerId,
        roomId,
        picks: luckyNumbers.length,
        paid: engine.getPlayerPaidCardCount(roomId, playerId),
      });
    }
    queueLobbyPickBroadcast(roomId, playerId, playerName, previousNumbers, luckyNumbers);
    cacheLobbyPickState(roomId, playerId, playerName, luckyNumbers);
    return { ok: true, numbers: luckyNumbers, previous: previousNumbers };
  });
}

const botOrchestrator = new BotOrchestrator(engine, botStore, walletStore, {
  joinRoom: joinAutomatedPlayer,
  commitLobbyPick: commitAutomatedLobbyPick,
  topUpBot: topUpBotBalance,
  announceClaim: (roomId, playerId, _playerName, result) => {
    io.to(roomId).emit("bingo:validated", {
      playerId,
      pattern: result.pattern,
      prizeAmount: result.prizeAmount,
      message: result.message,
      snapshot: engine.getSnapshot(roomId),
    });
  },
});

engine.setCallbacks({
  onPhaseChanged: (roomId, snapshot) => {
    io.to(roomId).emit("game:phase-changed", snapshot);
    clearPendingLobbyPickBroadcasts(roomId);
    clearCachedLobbyPickState(roomId);

    for (const leave of engine.drainLobbyRefunds(roomId)) {
      const refund = Math.round(leave.refundCards * leave.stake * 100) / 100;
      if (refund > 0) {
        walletStore.adjustBalance(leave.playerId, refund, {
          type: "game_loss",
          note: `Round ${leave.roundNumber} — lobby disconnect refund`,
          roomId,
          idempotencyKey: `lobby-disconnect:${roomId}:r${leave.roundNumber}:${leave.playerId}:${leave.refundCards}`,
        });
        emitWalletToPlayer(roomId, leave.playerId, walletStore.getSnapshot(leave.playerId));
      }
    }

    if (snapshot.phase === "locked" || snapshot.phase === "live") {
      emitRoundStateToRoom(roomId);
    }
    botOrchestrator.onPhaseChanged(roomId, snapshot);
  },
  onNumberCalled: (roomId, number, snapshot) => {
    io.to(roomId).emit("number:called", { number, snapshot });
    botOrchestrator.onNumberCalled(roomId);
  },
  onWinnersRecorded: (roomId, records) => {
    leaderboardStore.addRecords(roomId, records);
  },
  onRoundPerformanceRecorded: (_roomId, scores) => {
    performanceRankingStore.addScores(scores);
  },
  onGameEnded: (roomId, snapshot, result) => {
    // Broadcast winner screen first so all clients see it before wallet I/O.
    io.to(roomId).emit("game:ended", { snapshot, result });
    io.to(roomId).emit("winners:updated", engine.getRecentWinners(roomId));
    io.emit("leaderboard:updated", {
      topPlayers: performanceRankingStore.getTopPlayers({ limit: 50, period: "last10" }),
      summary: performanceRankingStore.getSummary("last10"),
      at: Date.now(),
    });
    settleRoundWallets(roomId, result);
    jackpotService.onLobbyGameEnded(roomId, result.totalStakes);
  },
});

interface SocketData {
  roomId: string;
  playerId: string;
  playerName: string;
  isVerified: boolean;
}

io.use((socket, next) => {
  try {
    const initData = socket.handshake.auth?.initData as string | undefined;
    const roomId = (socket.handshake.query.roomId as string) || DEFAULT_ROOM;
    const name = socket.handshake.query.name as string | undefined;
    const stakeRaw = socket.handshake.query.stake as string | undefined;
    const stake = stakeRaw ? Number(stakeRaw) : undefined;

    const identity = resolvePlayerIdentity(initData, BOT_TOKEN, DEV_MODE, {
      name,
      socketId: socket.id,
    });

    const data = socket.data as SocketData & { stake?: number };
    data.roomId = roomId;
    data.playerId = identity.playerId;
    data.playerName = identity.playerName;
    data.isVerified = identity.isVerified;
    data.stake = stake;

    next();
  } catch (err) {
    next(err instanceof Error ? err : new Error("Authentication failed"));
  }
});

io.on("connection", (socket: Socket) => {
  adminService.trackConnection(1);
  const { roomId, playerId, playerName, isVerified } = socket.data as SocketData;
  const stake = (socket.data as SocketData & { stake?: number }).stake;

  if (
    rejectSocketIfMaintenance({
      socket,
      adminStore,
      playerRegistry,
      playerId,
      playerName,
      roomId,
    })
  ) {
    adminService.trackConnection(-1);
    return;
  }

  socket.join(roomId);
  jackpotService.registerPlayer(playerId);
  // Persist welcome/default balance on first join so client + billing see the same ledger.
  walletStore.ensurePlayerBalance(playerId);

  try {
    const result = engine.joinRoom(roomId, playerId, playerName, stake);
    for (const leave of result.prunedLobbyLeaves ?? []) {
      const refund = Math.round(leave.refundCards * leave.stake * 100) / 100;
      if (refund > 0) {
        walletStore.adjustBalance(leave.playerId, refund, {
          type: "game_loss",
          note: `Round ${leave.roundNumber} — lobby disconnect refund`,
          roomId,
        });
        emitWalletToPlayer(roomId, leave.playerId, walletStore.getSnapshot(leave.playerId));
      }
    }
    socket.emit("game:joined", {
      ...result,
      playerName,
      isVerified,
    });
    socket.emit("wallet:updated", walletStore.getSnapshot(playerId));
    socket.emit("winners:history", engine.getRecentWinners(roomId));
    socket.to(roomId).emit("player:joined", {
      playerId,
      snapshot: result.snapshot,
    });
  } catch (err) {
    socket.emit("game:error", {
      message: err instanceof Error ? err.message : "Failed to join room.",
    });
  }

  type LobbyPickAck = (payload: {
    ok: boolean;
    message?: string;
    luckyNumbers?: number[];
    takenNumbers?: number[];
    playerCount?: number;
    roundNumber?: number;
    /** Authoritative wallet after bill/refund — client reconciles optimistic deltas */
    wallet?: ReturnType<typeof walletStore.getSnapshot>;
  }) => void;

  const rejectLobbyPick = (message: string, ack?: LobbyPickAck) => {
    const luckyNumbers = engine.getPlayerLuckyNumbers(roomId, playerId);
    const snap = engine.getSnapshot(roomId);
    const wallet = walletStore.getSnapshot(playerId);
    console.warn("[lobby-pick-rejected]", {
      playerId,
      roomId,
      message,
      phase: snap.phase,
      balance: wallet.balance,
      withdrawable: wallet.withdrawableBalance,
      paidCards: engine.getPlayerPaidCardCount(roomId, playerId),
      currentPicks: luckyNumbers,
      playerCount: snap.playerCount,
      maxPlayers: snap.maxPlayers,
      isFull: snap.isFull,
    });
    socket.emit("lobby:pick-rejected", {
      message,
      luckyNumbers,
      takenNumbers: snap.takenNumbers,
      playerCount: snap.playerCount,
      roundNumber: snap.roundNumber,
    });
    socket.emit("wallet:updated", wallet);
    ack?.({
      ok: false,
      message,
      luckyNumbers,
      takenNumbers: snap.takenNumbers,
      playerCount: snap.playerCount,
      roundNumber: snap.roundNumber,
      wallet,
    });
  };

  const commitLobbyPicks = (numbers: number[], ack?: LobbyPickAck) => {
    walletStore.withPlayerLock(playerId, () => {
      let reserved = false;
      let previousNumbers: number[] = [];
      let previousPaid = 0;
      let billedDelta = 0;
      const txId = `pick_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      try {
        const snapshot = engine.getSnapshot(roomId);
        const maxCards = snapshot.maxCardsPerPlayer ?? 4;
        const requestedNumbers = [
          ...new Set(
            numbers
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= Math.min(snapshot.maxPlayers, PERMANENT_CARD_COUNT)),
          ),
        ];
        const needsRegistration =
          isVerified &&
          playerId.startsWith("tg_") &&
          !playerRegistry.isRegistered(playerId);

        console.info("[lobby-pick] tx-start", {
          txId,
          playerId,
          roomId,
          requested: requestedNumbers,
          phase: snapshot.phase,
          balance: walletStore.getBalance(playerId),
          paid: engine.getPlayerPaidCardCount(roomId, playerId),
        });

        if (needsRegistration) {
          rejectLobbyPick("Please register first — open the bot and tap Share phone.", ack);
          return;
        }

        if (snapshot.phase !== "waiting") {
          rejectLobbyPick("Card selection is only available during the lobby countdown.", ack);
          return;
        }

        if (requestedNumbers.length > maxCards) {
          rejectLobbyPick(maxCardsReachedMessage(maxCards), ack);
          return;
        }

        // Step 1 — validate balance for the requested seat count.
        const prep = prepareLobbyBilling(roomId, playerId, requestedNumbers.length);
        if (!prep.ok) {
          console.warn("[lobby-pick] tx-reject-validate", { txId, playerId, message: prep.message });
          rejectLobbyPick(prep.message, ack);
          return;
        }

        previousNumbers = engine.getPlayerLuckyNumbers(roomId, playerId);
        previousPaid = engine.getPlayerPaidCardCount(roomId, playerId);

        // Step 2 — reserve card numbers (conflicts fail before any wallet change).
        const result = engine.setLuckyNumbers(roomId, playerId, requestedNumbers, { emitPhase: false });
        if (!result.ok) {
          console.warn("[lobby-pick] tx-reject-reserve", { txId, playerId, message: result.message });
          rejectLobbyPick(result.message ?? "Cannot pick numbers right now.", ack);
          return;
        }
        reserved = true;

        const accepted = engine.getPlayerLuckyNumbers(roomId, playerId);
        // Step 3 — deduct/refund exact delta for accepted seats (never unpaid seats).
        const billed = applyLobbyBilling(roomId, playerId, accepted.length);
        if (!billed.ok) {
          engine.setLuckyNumbers(roomId, playerId, previousNumbers, { emitPhase: false });
          engine.setPlayerPaidCardCount(roomId, playerId, previousPaid);
          reserved = false;
          console.warn("[lobby-pick] tx-reject-bill", { txId, playerId, message: billed.message });
          rejectLobbyPick(billed.message, ack);
          return;
        }
        billedDelta = billed.delta;

        const luckyNumbers = accepted;
        const paid = engine.getPlayerPaidCardCount(roomId, playerId);
        // Step 4 — confirm: seats and payment must match or full rollback.
        if (luckyNumbers.length !== paid) {
          console.error("[lobby-billing] paid/picks mismatch — rolling back", {
            txId,
            playerId,
            roomId,
            picks: luckyNumbers.length,
            paid,
          });
          if (billedDelta > 0) {
            refundLobbyBillingFailure(roomId, playerId, billedDelta, "paid/picks mismatch refund");
          } else if (billedDelta < 0) {
            walletStore.tryDebit(playerId, -billedDelta, {
              type: "game_loss",
              note: `Round ${engine.getRoomRoundNumber(roomId)} — mismatch clawback`,
              roomId,
              idempotencyKey: `lobby-mismatch-clawback:${txId}`,
            });
          }
          engine.setLuckyNumbers(roomId, playerId, previousNumbers, { emitPhase: false });
          engine.setPlayerPaidCardCount(roomId, playerId, previousPaid);
          reserved = false;
          billedDelta = 0;
          rejectLobbyPick("Could not confirm card payment. Please try again.", ack);
          return;
        }

        const nextSnap = engine.getSnapshot(roomId);
        const wallet = walletStore.getSnapshot(playerId);
        console.info("[lobby-pick] tx-ok", {
          txId,
          playerId,
          roomId,
          luckyNumbers,
          paid,
          delta: billedDelta,
          balance: wallet.balance,
        });
        socket.emit("wallet:updated", wallet);
        queueLobbyPickBroadcast(
          roomId,
          playerId,
          playerName,
          previousNumbers,
          luckyNumbers
        );
        cacheLobbyPickState(roomId, playerId, playerName, luckyNumbers);
        ack?.({
          ok: true,
          luckyNumbers,
          takenNumbers: nextSnap.takenNumbers,
          playerCount: nextSnap.playerCount,
          roundNumber: nextSnap.roundNumber,
          wallet,
        });
      } catch (err) {
        console.error("[lobby-pick] tx-failed", { txId, playerId, err });
        if (billedDelta > 0) {
          refundLobbyBillingFailure(roomId, playerId, billedDelta, "failed selection refund");
        }
        if (reserved) {
          try {
            engine.setLuckyNumbers(roomId, playerId, previousNumbers, { emitPhase: false });
            engine.setPlayerPaidCardCount(roomId, playerId, previousPaid);
          } catch (rollbackErr) {
            console.error("[lobby-pick] rollback failed:", rollbackErr);
          }
        }
        rejectLobbyPick("Could not update pick. Please try again.", ack);
      }
    });
  };

  socket.on("lobby:pick-numbers", (numbers: number[], ack?: LobbyPickAck) => {
    commitLobbyPicks(Array.isArray(numbers) ? numbers : [], ack);
  });

  socket.on("lobby:pick-delta", ({ add, remove }: { add?: number[]; remove?: number[] }, ack?: LobbyPickAck) => {
    const snapshot = engine.getSnapshot(roomId);
    const maxCards = snapshot.maxCardsPerPlayer ?? 4;
    const current = engine.getPlayerLuckyNumbers(roomId, playerId);
    const next = new Set(current);
    for (const n of remove ?? []) {
      if (Number.isInteger(n)) next.delete(n);
    }
    for (const n of add ?? []) {
      if (Number.isInteger(n)) next.add(n);
    }
    if (next.size > maxCards) {
      rejectLobbyPick(maxCardsReachedMessage(maxCards), ack);
      return;
    }
    commitLobbyPicks([...next], ack);
  });

  socket.on("bingo:claim", () => {
    const result = engine.claimBingo(roomId, playerId);
    if (result.valid) {
      io.to(roomId).emit("bingo:validated", {
        playerId,
        pattern: result.pattern,
        prizeAmount: result.prizeAmount,
        message: result.message,
        snapshot: engine.getSnapshot(roomId),
      });
    } else {
      socket.emit("bingo:rejected", {
        message: result.message,
        eliminated: result.eliminated ?? false,
      });
      if (result.eliminated) {
        emitRoundStateToRoom(roomId);
      }
    }
  });

  socket.on("disconnect", () => {
    adminService.trackConnection(-1);

    // Always release lobby seats (including verified Telegram players). Previously
    // only guests called leaveRoom, so ghost seats filled maxPlayers while the UI
    // still showed a low paid playerCount — blocking card selection wrongly.
    const leave = engine.leaveRoom(roomId, playerId);
    if (leave) {
      const refund = Math.round(leave.refundCards * leave.stake * 100) / 100;
      if (refund > 0) {
        walletStore.adjustBalance(playerId, refund, {
          type: "game_loss",
          note: `Round ${leave.roundNumber} — lobby disconnect refund`,
          roomId,
          idempotencyKey: `lobby-disconnect:${roomId}:r${leave.roundNumber}:${playerId}:${leave.refundCards}`,
        });
        emitWalletToPlayer(roomId, playerId, walletStore.getSnapshot(playerId));
      }
    }

    io.to(roomId).emit("player:left", {
      playerId,
      snapshot: engine.getSnapshot(roomId),
    });
  });
});

app.use("/api/admin", createAdminRouter(
  engine,
  walletStore,
  adminStore,
  adminService,
  io,
  receivedTransfers,
  SMS_GATEWAY_SECRET,
  gatewayHeartbeatStore,
  playerRegistry,
  referralStore,
  broadcastService,
  messagingService,
  registrationAttemptStore,
  botStore
));

void (async () => {
  await initRedis(io);
  const redis = getRedisHealthSnapshot();
  console.log(`Redis: ${redis.status} — ${redis.message}`);

  const botInfo = await initBotInfo(BOT_TOKEN, {
    username: process.env.TELEGRAM_BOT_USERNAME,
    miniAppShortName: process.env.TELEGRAM_MINI_APP_SHORT_NAME,
  });
  if (botInfo) {
    const appPath = botInfo.miniAppShortName ? `/${botInfo.miniAppShortName}` : "";
    console.log(`Telegram bot: @${botInfo.username}${appPath}`);
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    const lanIps = Object.values(networkInterfaces())
      .flat()
      .filter((n) => n && !n.internal && n.family === "IPv4")
      .map((n) => n!.address);
    console.log(`Bingo Champ backend listening on http://localhost:${PORT}`);
    for (const ip of lanIps) {
      console.log(`  LAN: http://${ip}:${PORT}`);
    }
    console.log(`Telegram auth: ${BOT_TOKEN ? "enabled" : "disabled (set TELEGRAM_BOT_TOKEN)"}`);
    console.log(`Dev mode: ${DEV_MODE ? "on" : "off"}`);
    markReady();
  });

  installGracefulShutdown({
    httpServer,
    io,
    timeoutMs: 28_000,
  });
})();
