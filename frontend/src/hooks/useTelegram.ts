import { useMemo } from "react";
import {
  getDisplayName,
  getRoomIdFromTelegram,
  initTelegram,
  type TelegramContext,
} from "../lib/telegram";

let cachedContext: TelegramContext | null = null;

function getContext(): TelegramContext {
  if (!cachedContext) {
    cachedContext = initTelegram();
  }
  return cachedContext;
}

/** Stable random name for browser dev — avoids socket reconnect loops. */
function getStableDevName(): string {
  const fromUrl = new URLSearchParams(window.location.search).get("name");
  if (fromUrl) return fromUrl;

  const key = "bingo-champ-dev-name";
  let stored = sessionStorage.getItem(key);
  if (!stored) {
    stored = `Player-${Math.floor(Math.random() * 9000 + 1000)}`;
    sessionStorage.setItem(key, stored);
  }
  return stored;
}

export function useTelegram() {
  const ctx = useMemo(() => getContext(), []);

  const displayName = useMemo(
    () => getDisplayName(ctx.user, getStableDevName()),
    [ctx.user]
  );

  const roomId = useMemo(() => getRoomIdFromTelegram(), []);

  return {
    ...ctx,
    displayName,
    roomId,
    playerId: ctx.user ? `tg_${ctx.user.id}` : null,
  };
}
