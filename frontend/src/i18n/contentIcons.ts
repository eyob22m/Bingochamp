import type { MiniAppContentEntryOverride } from "../lib/platformApi";

/** Fallback emoji icons when admin has not set a custom icon. */
export const ICON_DEFAULTS: Record<string, string> = {
  navHome: "🏠",
  navJackpot: "⭐",
  navTrends: "📈",
  navWallet: "💳",
  navProfile: "👤",
  navRules: "📋",
  navAds: "📢",
  navRulesAds: "📋",
  featureRealtime: "⚡",
  featureFair: "⚖️",
  featureSecure: "🛡️",
  featureCommunity: "👥",
  profileRulesHint: "📋",
  profileAdsHint: "🎁",
  rulesTitle: "📖",
  walletTitle: "💰",
  jackpotTitle: "🏆",
  trendsTitle: "📊",
  supportChatTitle: "💬",
  referralTitle: "🎁",
  shareTelegram: "✈️",
  shareWhatsApp: "💬",
  shareCopy: "📋",
};

export function resolveContentIcon(
  key: string,
  overrides: Record<string, MiniAppContentEntryOverride>
): string | null {
  const custom = overrides[key]?.icon?.trim();
  if (custom) return custom;
  return ICON_DEFAULTS[key] ?? null;
}
