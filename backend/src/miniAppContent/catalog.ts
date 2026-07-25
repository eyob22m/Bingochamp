import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { MiniAppContentCatalogGroup } from "./types.js";

const defaultsPath = join(dirname(fileURLToPath(import.meta.url)), "defaults.json");

export type TranslationDefaults = { en: Record<string, string>; am: Record<string, string> };

let cachedDefaults: TranslationDefaults | null = null;

export function loadTranslationDefaults(): TranslationDefaults {
  if (cachedDefaults) return cachedDefaults;
  const raw = JSON.parse(readFileSync(defaultsPath, "utf8")) as TranslationDefaults;
  cachedDefaults = raw;
  return raw;
}

const GROUP_RULES: { id: string; label: string; test: (key: string) => boolean }[] = [
  { id: "nav", label: "Navigation", test: (k) => k.startsWith("nav") },
  { id: "features", label: "Feature highlights", test: (k) => k.startsWith("feature") },
  {
    id: "rules",
    label: "Rules & patterns",
    test: (k) =>
      k.startsWith("rules") ||
      ["jackpotHowItWorks", "jackpotRuleFirst", "jackpotRuleSecond", "jackpotRuleThird"].includes(k),
  },
  { id: "wallet", label: "Wallet", test: (k) => k.startsWith("wallet") || k.startsWith("deposit") || k.startsWith("withdraw") },
  { id: "jackpot", label: "Jackpot", test: (k) => k.startsWith("jackpot") },
  { id: "trends", label: "Trends & leaderboard", test: (k) => k.startsWith("trends") || k.startsWith("leaderboard") },
  { id: "profile", label: "Profile & referral", test: (k) => k.startsWith("profile") || k.startsWith("referral") || k.startsWith("share") },
  { id: "support", label: "Support & chat", test: (k) => k.startsWith("support") },
  { id: "game", label: "Live game", test: (k) => k.startsWith("pick") || k.startsWith("card") || k.startsWith("bingo") || k.startsWith("false") || k.startsWith("win") || k.startsWith("spectat") || k.startsWith("eliminated") || k.startsWith("called") || k.startsWith("current") || k.startsWith("pattern") || k.startsWith("your") || k.startsWith("split") || k.startsWith("claim") },
  { id: "lobby", label: "Lobby & rooms", test: (k) => k.startsWith("lobby") || k.startsWith("select") || k.startsWith("round") || k.startsWith("prize") || k.startsWith("stake") || k.startsWith("players") || k.startsWith("waiting") },
  { id: "status", label: "Status & connection", test: (k) => k.startsWith("connect") || k.startsWith("offline") || k.startsWith("sync") || k.startsWith("phase") || k.startsWith("devMode") || k.startsWith("browser") || k.startsWith("telegram") || k.startsWith("register") || k.startsWith("maintenance") },
  { id: "headerAds", label: "Header ads (text)", test: (k) => k.startsWith("headerAd") },
  { id: "vip", label: "VIP & ads", test: (k) => k.startsWith("vip") || k.startsWith("ads") },
  { id: "general", label: "General UI", test: () => true },
];

/** Suggested emoji icons for common keys (admin + mini app fallbacks). */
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

export function buildMiniAppContentCatalog(): MiniAppContentCatalogGroup[] {
  const defaults = loadTranslationDefaults();
  const keys = Object.keys(defaults.en).sort();
  const assigned = new Set<string>();
  const groups: MiniAppContentCatalogGroup[] = [];

  for (const rule of GROUP_RULES) {
    const groupKeys = keys.filter((k) => !assigned.has(k) && rule.test(k));
    if (groupKeys.length === 0) continue;
    for (const k of groupKeys) assigned.add(k);
    groups.push({ id: rule.id, label: rule.label, keys: groupKeys });
  }

  return groups;
}

export function humanizeKey(key: string): string {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}
