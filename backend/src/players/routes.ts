import { Router } from "express";
import { verifyInitData } from "../telegramAuth.js";
import {
  DuplicatePhoneError,
  InvalidNameError,
  InvalidPhoneError,
  type PlayerRegistry,
} from "./PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import { normalizePlayerPhone } from "./phone.js";
import type { RegistrationAttemptStore } from "./RegistrationAttemptStore.js";

export { normalizePlayerPhone } from "./phone.js";

function resolveTelegramUser(
  initData: string,
  botToken: string | undefined,
  devMode: boolean
): { id: number; firstName: string; lastName?: string; username?: string } | null {
  if (!initData) return null;

  let userRaw: string | null = null;
  if (botToken && verifyInitData(initData, botToken)) {
    userRaw = new URLSearchParams(initData).get("user");
  } else if (devMode) {
    userRaw = new URLSearchParams(initData).get("user");
  }
  if (!userRaw) return null;

  try {
    const user = JSON.parse(userRaw) as {
      id: number;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    if (!user.id) return null;
    return {
      id: user.id,
      firstName: user.first_name?.trim() || "Player",
      lastName: user.last_name?.trim() || undefined,
      username: user.username?.trim() || undefined,
    };
  } catch {
    return null;
  }
}

export function createPlayerRouter(
  registry: PlayerRegistry,
  wallet: WalletStore,
  botToken: string | undefined,
  devMode: boolean,
  registrationAttempts?: RegistrationAttemptStore
): Router {
  const router = Router();

  router.get("/status", (req, res) => {
    const initData = String(req.query.initData ?? req.header("x-telegram-init-data") ?? "");
    if (!initData) {
      res.status(400).json({ error: "initData required" });
      return;
    }

    const user = resolveTelegramUser(initData, botToken, devMode);
    if (!user) {
      res.status(401).json({ error: "Invalid Telegram session" });
      return;
    }

    const playerId = `tg_${user.id}`;
    const registered = registry.isRegistered(playerId);
    const profile = registry.get(playerId);
    const snapshot = wallet.getSnapshot(playerId);

    res.json({
      registered,
      playerId,
      phone: profile?.phone ?? null,
      balance: snapshot.balance,
      welcomeBonusReady: registered,
    });
  });

  /** Register / update phone from the mini app (typed number or requestContact fallback). */
  router.post("/register", (req, res) => {
    const body = (req.body ?? {}) as { initData?: string; phone?: string };
    const initData = String(body.initData ?? req.header("x-telegram-init-data") ?? "");
    const rawPhone = String(body.phone ?? "");
    const displayName = "Player";

    if (!initData) {
      registrationAttempts?.record({
        playerName: displayName,
        phone: normalizePlayerPhone(rawPhone),
        status: "failed",
        failureReason: "missing_init",
        failureDetail: "initData required",
        source: "mini_app",
      });
      res.status(400).json({ error: "initData required", code: "missing_init" });
      return;
    }

    const user = resolveTelegramUser(initData, botToken, devMode);
    if (!user) {
      registrationAttempts?.record({
        playerName: displayName,
        phone: normalizePlayerPhone(rawPhone),
        status: "failed",
        failureReason: "invalid_session",
        failureDetail: "Invalid Telegram session",
        source: "mini_app",
      });
      res.status(401).json({ error: "Invalid Telegram session", code: "invalid_session" });
      return;
    }

    const playerName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "Player";
    const normalized = normalizePlayerPhone(rawPhone);
    if (!normalized) {
      registrationAttempts?.record({
        playerId: `tg_${user.id}`,
        telegramUserId: user.id,
        playerName,
        phone: rawPhone || null,
        status: "failed",
        failureReason: "invalid_phone",
        failureDetail: "Phone failed Ethiopian mobile format validation",
        source: "mini_app",
      });
      res.status(400).json({
        error:
          "Invalid Ethiopian phone number. Use 0912345678, 912345678, or +251912345678.",
        code: "invalid_phone",
      });
      return;
    }

    const maxAttempts = 3;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const record = registry.register({
          telegramUserId: user.id,
          phone: normalized,
          firstName: user.firstName,
          lastName: user.lastName,
          username: user.username,
        });
        wallet.getSnapshot(record.playerId);
        registrationAttempts?.record({
          playerId: record.playerId,
          telegramUserId: user.id,
          playerName: [record.firstName, record.lastName].filter(Boolean).join(" "),
          phone: record.phone,
          status: "success",
          source: "mini_app",
        });
        res.json({
          ok: true,
          registered: true,
          playerId: record.playerId,
          phone: record.phone,
          balance: wallet.getBalance(record.playerId),
        });
        return;
      } catch (err) {
        lastError = err;
        if (err instanceof DuplicatePhoneError) {
          registrationAttempts?.record({
            playerId: `tg_${user.id}`,
            telegramUserId: user.id,
            playerName,
            phone: normalized,
            status: "failed",
            failureReason: "duplicate_phone",
            failureDetail: err.message,
            source: "mini_app",
          });
          res.status(409).json({
            error: "This phone number is already registered to another Telegram account.",
            code: "duplicate_phone",
          });
          return;
        }
        if (err instanceof InvalidPhoneError) {
          registrationAttempts?.record({
            playerId: `tg_${user.id}`,
            telegramUserId: user.id,
            playerName,
            phone: rawPhone || null,
            status: "failed",
            failureReason: "invalid_phone",
            failureDetail: err.message,
            source: "mini_app",
          });
          res.status(400).json({ error: err.message, code: "invalid_phone" });
          return;
        }
        if (err instanceof InvalidNameError) {
          registrationAttempts?.record({
            playerId: `tg_${user.id}`,
            telegramUserId: user.id,
            playerName,
            phone: normalized,
            status: "failed",
            failureReason: "invalid_name",
            failureDetail: err.message,
            source: "mini_app",
          });
          res.status(400).json({ error: err.message, code: "invalid_name" });
          return;
        }
        // Transient — retry
        if (attempt < maxAttempts) continue;
      }
    }

    console.warn("[player/register]", lastError);
    registrationAttempts?.record({
      playerId: `tg_${user.id}`,
      telegramUserId: user.id,
      playerName,
      phone: normalized,
      status: "failed",
      failureReason: "server_error",
      failureDetail: lastError instanceof Error ? lastError.message : "Registration failed",
      source: "mini_app",
    });
    res.status(500).json({ error: "Registration failed. Please retry.", code: "server_error" });
  });

  return router;
}
