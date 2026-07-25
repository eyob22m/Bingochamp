import { useMemo } from "react";
import { usePlatformStatus } from "../lib/PlatformStatusContext";
import { buildBotDeepLink } from "../lib/telegram";

const FALLBACK_BOT_USERNAME =
  import.meta.env.VITE_BOT_USERNAME?.trim().replace(/^@/, "") || "BingoChamp_bot";
const FALLBACK_MINI_APP_SHORT_NAME = import.meta.env.VITE_MINI_APP_SHORT_NAME?.trim() || "play";

export interface BotLinkConfig {
  username: string;
  miniAppShortName: string;
}

export function useBotLinks() {
  const { status } = usePlatformStatus();

  const config = useMemo<BotLinkConfig>(() => {
    const username = status.botUsername?.trim().replace(/^@/, "") || FALLBACK_BOT_USERNAME;
    return {
      username,
      miniAppShortName: status.miniAppShortName?.trim() || FALLBACK_MINI_APP_SHORT_NAME,
    };
  }, [status.botUsername, status.miniAppShortName]);

  const botMenuUrl = buildBotDeepLink(config.username, {
    miniAppShortName: config.miniAppShortName,
    startParam: "menu",
  });

  const botSupportUrl = `https://t.me/${config.username}?start=support`;

  const registerBotUrl = `https://t.me/${config.username}?start=register`;

  return {
    ...config,
    botMenuUrl,
    botSupportUrl,
    registerBotUrl,
    botHandle: `@${config.username}`,
  };
}
