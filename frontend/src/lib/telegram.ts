import WebApp from "@twa-dev/sdk";
import { getBackendUrl } from "./backendUrl";

export interface TelegramUser {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
}

export interface TelegramContext {
  isTelegram: boolean;
  initData: string;
  user: TelegramUser | null;
  colorScheme: "light" | "dark";
  platform: string;
}

function parseUser(): TelegramUser | null {
  const raw = WebApp.initDataUnsafe.user;
  if (!raw) return null;

  return {
    id: raw.id,
    firstName: raw.first_name,
    lastName: raw.last_name,
    username: raw.username,
    photoUrl: raw.photo_url,
  };
}

/** Call once on app boot — expands viewport and signals readiness to Telegram. */
export function initTelegram(): TelegramContext {
  const hasInitData = Boolean(WebApp.initData?.trim());
  const isTelegram = WebApp.platform !== "unknown" || hasInitData;

  if (isTelegram) {
    WebApp.ready();
    WebApp.expand();
    try {
      WebApp.disableVerticalSwipes();
    } catch {
      /* older Telegram clients */
    }
  }

  applyThemeVars(isTelegram);

  return {
    isTelegram,
    initData: WebApp.initData,
    user: parseUser(),
    colorScheme: WebApp.colorScheme,
    platform: WebApp.platform,
  };
}

function applyThemeVars(isTelegram: boolean): void {
  const root = document.documentElement;

  if (!isTelegram) return;

  const params = WebApp.themeParams;
  if (params.bg_color) root.style.setProperty("--tg-bg", params.bg_color);
  if (params.text_color) root.style.setProperty("--tg-text", params.text_color);
  if (params.hint_color) root.style.setProperty("--tg-hint", params.hint_color);
  if (params.button_color) root.style.setProperty("--tg-button", params.button_color);
  if (params.button_text_color) root.style.setProperty("--tg-button-text", params.button_text_color);
  if (params.secondary_bg_color) root.style.setProperty("--tg-secondary-bg", params.secondary_bg_color);
}

export function getDisplayName(user: TelegramUser | null, fallback: string): string {
  if (!user) return fallback;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return name || fallback;
}

/** Tab/deep-link start params — not room IDs. */
const NAV_START_PARAMS = new Set([
  "wallet",
  "deposit",
  "withdraw",
  "jackpot",
  "trends",
  "leaderboard",
  "profile",
  "play",
  "home",
  "menu",
]);

export function getRoomIdFromTelegram(): string {
  const startParam = WebApp.initDataUnsafe.start_param;
  if (
    startParam &&
    !startParam.startsWith("ref_") &&
    !NAV_START_PARAMS.has(startParam.toLowerCase())
  ) {
    return startParam;
  }

  const params = new URLSearchParams(window.location.search);
  const room = params.get("room");
  if (room) return room;
  return "lobby";
}

export type AppTabId = "home" | "jackpot" | "trends" | "wallet" | "profile";

export type AppProfileSection = "main" | "rules" | "ads" | "support";

export function getInitialTab(): AppTabId {
  const sp = WebApp.initDataUnsafe.start_param?.toLowerCase();
  if (sp === "wallet" || sp === "deposit" || sp === "withdraw") return "wallet";
  if (sp === "jackpot") return "jackpot";
  if (sp === "trends" || sp === "leaderboard") return "trends";
  if (sp === "rules" || sp === "ads" || sp === "rulesads" || sp === "profile" || sp === "support") return "profile";

  const tab = new URLSearchParams(window.location.search).get("tab")?.toLowerCase();
  if (tab === "wallet" || tab === "deposit" || tab === "withdraw") return "wallet";
  if (tab === "jackpot") return "jackpot";
  if (tab === "trends") return "trends";
  if (tab === "rules" || tab === "ads" || tab === "rulesads" || tab === "profile") return "profile";
  return "home";
}

export function getInitialProfileSection(): AppProfileSection {
  const sp = WebApp.initDataUnsafe.start_param?.toLowerCase();
  if (sp === "rules" || sp === "rulesads") return "rules";
  if (sp === "ads") return "ads";
  if (sp === "support") return "support";

  const params = new URLSearchParams(window.location.search);
  const section = params.get("section")?.toLowerCase();
  if (section === "rules") return "rules";
  if (section === "ads") return "ads";
  if (section === "support") return "support";

  const tab = params.get("tab")?.toLowerCase();
  if (tab === "rules" || tab === "rulesads") return "rules";
  if (tab === "ads") return "ads";
  if (tab === "support") return "support";
  return "main";
}

export function getWalletActionFromUrl(): "deposit" | "withdraw" | null {
  const action = new URLSearchParams(window.location.search).get("action")?.toLowerCase();
  if (action === "deposit" || action === "withdraw") return action;
  const sp = WebApp.initDataUnsafe.start_param?.toLowerCase();
  if (sp === "deposit" || sp === "withdraw") return sp;
  return null;
}

export function shouldPromptRegistration(): boolean {
  return new URLSearchParams(window.location.search).get("register") === "1";
}

const PENDING_REF_KEY = "bingo-champ-pending-ref";

/** Referral code from Telegram start_param or ?ref= query (e.g. ref_8921832268). */
export function getReferralCodeFromTelegram(): string | null {
  const startParam = WebApp.initDataUnsafe.start_param;
  if (startParam?.startsWith("ref_")) return startParam;

  const params = new URLSearchParams(window.location.search);
  const fromTgStart = params.get("tgWebAppStartParam");
  if (fromTgStart?.startsWith("ref_")) return fromTgStart;

  const fromUrl = params.get("ref");
  if (fromUrl?.startsWith("ref_")) return fromUrl;

  const fromSession = sessionStorage.getItem(PENDING_REF_KEY);
  if (fromSession?.startsWith("ref_")) return fromSession;

  const fromLocal = localStorage.getItem(PENDING_REF_KEY);
  return fromLocal?.startsWith("ref_") ? fromLocal : null;
}

export function stashReferralCode(code: string): void {
  sessionStorage.setItem(PENDING_REF_KEY, code);
  localStorage.setItem(PENDING_REF_KEY, code);
}

export function clearStashedReferralCode(): void {
  sessionStorage.removeItem(PENDING_REF_KEY);
  localStorage.removeItem(PENDING_REF_KEY);
}

export function buildReferralLink(
  referralCode: string,
  botUsername: string,
  miniAppShortName?: string
): string {
  const bot = botUsername.replace(/^@/, "");
  const base = miniAppShortName
    ? `https://t.me/${bot}/${miniAppShortName}`
    : `https://t.me/${bot}`;
  return `${base}?startapp=${encodeURIComponent(referralCode)}`;
}

/** Open a t.me bot/chat link from inside the mini-app (required for Telegram WebApp). */
export function openTelegramBotLink(url: string): void {
  const hasInitData = Boolean(WebApp.initData?.trim());
  const isTelegram = WebApp.platform !== "unknown" || hasInitData;

  if (isTelegram && typeof WebApp.openTelegramLink === "function") {
    WebApp.openTelegramLink(url);
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

export type PhoneShareResult =
  | { status: "shared" }
  | { status: "denied" }
  | { status: "unsupported" }
  | { status: "error"; message: string };

/**
 * Ask Telegram for the user's phone (Bot API 6.9+). On success the bot receives
 * the contact; callers should poll /api/player/status. Falls back to "unsupported"
 * so the UI can open the bot register deep link.
 */
export function requestPhoneShare(): Promise<PhoneShareResult> {
  return new Promise((resolve) => {
    const hasInitData = Boolean(WebApp.initData?.trim());
    const isTelegram = WebApp.platform !== "unknown" || hasInitData;
    if (!isTelegram || typeof WebApp.requestContact !== "function") {
      resolve({ status: "unsupported" });
      return;
    }
    try {
      if (typeof WebApp.isVersionAtLeast === "function" && !WebApp.isVersionAtLeast("6.9")) {
        resolve({ status: "unsupported" });
        return;
      }
      WebApp.requestContact((shared: boolean) => {
        resolve(shared ? { status: "shared" } : { status: "denied" });
      });
    } catch (err) {
      resolve({
        status: "error",
        message: err instanceof Error ? err.message : "Phone share failed",
      });
    }
  });
}

/** Register a typed / normalized phone via the backend (with retries). */
export async function registerPhoneWithRetry(
  initData: string,
  phone: string,
  attempts = 3
): Promise<{ ok: true; phone: string } | { ok: false; code: string; error: string }> {
  let lastError = "Registration failed";
  let lastCode = "server_error";

  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${getBackendUrl()}/api/player/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData, phone }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        phone?: string;
        error?: string;
        code?: string;
      };
      if (res.ok && body.ok) {
        return { ok: true, phone: body.phone ?? phone };
      }
      lastError = body.error ?? `Registration failed (${res.status})`;
      lastCode = body.code ?? "server_error";
      if (lastCode === "duplicate_phone" || lastCode === "invalid_phone" || lastCode === "invalid_session") {
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error";
      lastCode = "network_error";
    }
    await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }

  return { ok: false, code: lastCode, error: lastError };
}

export function buildBotDeepLink(
  botUsername: string,
  options?: { miniAppShortName?: string; startParam?: string }
): string {
  const bot = botUsername.replace(/^@/, "");
  const shortName = options?.miniAppShortName?.trim();
  const startParam = options?.startParam?.trim();

  if (shortName) {
    const base = `https://t.me/${bot}/${shortName}`;
    return startParam ? `${base}?startapp=${encodeURIComponent(startParam)}` : base;
  }

  return startParam
    ? `https://t.me/${bot}?startapp=${encodeURIComponent(startParam)}`
    : `https://t.me/${bot}?start=menu`;
}
