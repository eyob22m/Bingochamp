import { verifyInitData } from "../telegramAuth.js";

export interface TelegramSessionUser {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  playerId: string;
  playerName: string;
}

export function resolveTelegramSessionUser(
  initData: string,
  botToken: string | undefined,
  devMode: boolean
): TelegramSessionUser | null {
  if (!initData.trim()) return null;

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

    const firstName = user.first_name?.trim() || "Player";
    const lastName = user.last_name?.trim();
    const playerName = [firstName, lastName].filter(Boolean).join(" ");

    return {
      id: user.id,
      firstName,
      lastName,
      username: user.username,
      playerId: `tg_${user.id}`,
      playerName,
    };
  } catch {
    return null;
  }
}
