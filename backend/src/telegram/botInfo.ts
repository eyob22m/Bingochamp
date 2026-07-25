const BOT_API = "https://api.telegram.org";

export interface TelegramBotInfo {
  username: string;
  miniAppShortName: string;
  botUserId?: number;
  /** Cached Telegram file_id for the bot profile photo — reliable for prepared photo shares. */
  photoFileId?: string;
}

let cached: TelegramBotInfo | null = null;

async function fetchBotPhotoFileId(botToken: string, botUserId: number): Promise<string | undefined> {
  try {
    const res = await fetch(`${BOT_API}/bot${botToken}/getUserProfilePhotos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: botUserId, limit: 1 }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      result?: { photos?: Array<Array<{ file_id: string }>> };
    };
    const sizes = data.ok ? data.result?.photos?.[0] : undefined;
    if (!sizes?.length) return undefined;
    return sizes[sizes.length - 1].file_id;
  } catch {
    return undefined;
  }
}

export async function initBotInfo(
  botToken: string | undefined,
  options?: { username?: string; miniAppShortName?: string }
): Promise<TelegramBotInfo | null> {
  const miniAppShortName = options?.miniAppShortName?.trim() ?? "";
  let username = options?.username?.trim().replace(/^@/, "") ?? "";
  let botUserId: number | undefined;
  let photoFileId: string | undefined;

  if (botToken) {
    try {
      const res = await fetch(`${BOT_API}/bot${botToken}/getMe`);
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          result?: { id?: number; username?: string };
        };
        if (data.ok && data.result) {
          if (data.result.username) username = data.result.username;
          if (data.result.id) {
            botUserId = data.result.id;
            photoFileId = await fetchBotPhotoFileId(botToken, data.result.id);
          }
        }
      }
    } catch {
      // keep env/default fallback
    }
  }

  if (!username) return null;

  cached = { username, miniAppShortName, botUserId, photoFileId };
  return cached;
}

export function getBotInfo(): TelegramBotInfo | null {
  return cached;
}

export function getBotPhotoFileId(): string | null {
  return cached?.photoFileId ?? null;
}

/** Lazy-load bot profile photo file_id if init did not cache it yet. */
export async function ensureBotPhotoFileId(botToken: string): Promise<string | null> {
  if (cached?.photoFileId) return cached.photoFileId;
  if (!cached?.botUserId) {
    await initBotInfo(botToken, {
      username: cached?.username,
      miniAppShortName: cached?.miniAppShortName,
    });
  }
  if (cached?.photoFileId) return cached.photoFileId;
  if (!cached?.botUserId) return null;

  const photoFileId = await fetchBotPhotoFileId(botToken, cached.botUserId);
  if (photoFileId && cached) {
    cached = { ...cached, photoFileId };
  }
  return photoFileId ?? null;
}

/** Public Telegram CDN avatar for the bot (no token required). */
export function getBotPhotoUrl(username?: string | null): string | null {
  const handle = (username ?? cached?.username)?.trim().replace(/^@/, "");
  return handle ? `https://t.me/i/userpic/320/${handle}.jpg` : null;
}
