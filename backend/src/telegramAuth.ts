import crypto from "crypto";

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export interface VerifiedTelegramAuth {
  user: TelegramUser;
  authDate: number;
  queryId?: string;
}

const AUTH_MAX_AGE_SEC = 86_400; // 24 hours

/**
 * Validates Telegram Mini App initData per official docs:
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(
  initData: string,
  botToken: string
): VerifiedTelegramAuth | null {
  if (!initData || !botToken) return null;

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  if (!receivedHash) return null;

  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (calculatedHash !== receivedHash) return null;

  const authDate = Number(params.get("auth_date"));
  if (!authDate || Date.now() / 1000 - authDate > AUTH_MAX_AGE_SEC) {
    return null;
  }

  const userRaw = params.get("user");
  if (!userRaw) return null;

  try {
    const user = JSON.parse(userRaw) as TelegramUser;
    if (!user.id || !user.first_name) return null;

    return {
      user,
      authDate,
      queryId: params.get("query_id") ?? undefined,
    };
  } catch {
    return null;
  }
}

function parseUserFromInitData(initData: string): TelegramUser | null {
  try {
    const userRaw = new URLSearchParams(initData).get("user");
    if (!userRaw) return null;
    const user = JSON.parse(userRaw) as TelegramUser;
    if (!user.id || !user.first_name) return null;
    return user;
  } catch {
    return null;
  }
}

function identityFromUser(user: TelegramUser, isVerified: boolean) {
  const playerName =
    [user.first_name, user.last_name].filter(Boolean).join(" ") || user.first_name;
  return {
    playerId: `tg_${user.id}`,
    playerName,
    isVerified,
  };
}

export function resolvePlayerIdentity(
  initData: string | undefined,
  botToken: string | undefined,
  devMode: boolean,
  fallback: { name?: string; socketId: string }
): { playerId: string; playerName: string; isVerified: boolean } {
  if (initData && botToken) {
    const verified = verifyInitData(initData, botToken);
    if (verified) {
      return identityFromUser(verified.user, true);
    }
  }

  // Dev / token mismatch: still bind to Telegram user id when initData is present
  if (devMode && initData) {
    const user = parseUserFromInitData(initData);
    if (user) {
      return identityFromUser(user, false);
    }
  }

  if (devMode) {
    const name = fallback.name || `Player-${fallback.socketId.slice(0, 4)}`;
    return {
      playerId: `dev_${fallback.socketId}`,
      playerName: name,
      isVerified: false,
    };
  }

  throw new Error("Telegram authentication required. Open this app from your Telegram bot.");
}
