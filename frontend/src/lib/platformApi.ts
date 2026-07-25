import { getBackendUrl } from "./backendUrl";
import { fetchWithRetry, isSlowNetwork } from "./network";
import type { ContentGameContext } from "./contentContext";
import {
  DEFAULT_VOICE_CALLOUTS,
  type PublicVoiceCallouts,
} from "./voiceCallouts";
import {
  DEFAULT_PUBLIC_WIN_PATTERNS,
  type PublicWinPattern,
} from "./winPatterns";


export type HeaderAdDisplayStyle = "slide" | "marquee" | "fade" | "static" | "hidden";
export type HeaderAdGradient = "cyan" | "violet" | "gold" | "emerald" | "rose";
export type HeaderAdFontFamily = "plus-jakarta" | "system" | "condensed" | "serif" | "mono";

export const HEADER_AD_GRADIENT_CLASSES: Record<HeaderAdGradient, string> = {
  cyan: "from-primary/60 via-sky-600/50 to-cyan-500/40",
  violet: "from-violet-600/55 via-fuchsia-500/45 to-primary/40",
  gold: "from-amber-500/55 via-orange-500/45 to-rose-500/40",
  emerald: "from-emerald-600/55 via-teal-500/45 to-cyan-500/40",
  rose: "from-rose-600/55 via-pink-500/45 to-fuchsia-500/40",
};

export const HEADER_AD_FONT_STACKS: Record<HeaderAdFontFamily, string> = {
  "plus-jakarta": '"Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  condensed: '"Roboto Condensed", "Arial Narrow", sans-serif',
  serif: 'ui-serif, Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Cascadia Mono", "Segoe UI Mono", monospace',
};

export interface PublicHeaderAdSlide {
  id: string;
  textEn: string;
  textAm: string;
  icon: string;
  gradient: HeaderAdGradient;
  contexts?: ContentGameContext[];
  lowBalanceOnly?: boolean;
}

export interface PublicHeaderAdsConfig {
  enabled: boolean;
  displayStyle: HeaderAdDisplayStyle;
  slideIntervalMs: number;
  fontFamily: HeaderAdFontFamily;
  fontSizePx: number;
  slides: PublicHeaderAdSlide[];
}

export interface MiniAppContentEntryOverride {
  en?: string;
  am?: string;
  icon?: string;
  contexts?: ContentGameContext[];
  /** When true, built-in or custom rule bullet is hidden in the player app. */
  hidden?: boolean;
}

export interface PublicMiniAppContent {
  updatedAt: number;
  rulesEnabled: boolean;
  overrides: Record<string, MiniAppContentEntryOverride>;
}

export interface PlatformFeatureFlags {
  maintenanceAllowlist: boolean;
  optimisticWalletDebit: boolean;
  lobbyBillingStaleKeyRecovery: boolean;
}

export const DEFAULT_FEATURE_FLAGS: PlatformFeatureFlags = {
  maintenanceAllowlist: true,
  optimisticWalletDebit: true,
  lobbyBillingStaleKeyRecovery: true,
};

export interface PlatformStatus {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  platformName: string;
  currency: string;
  welcomeBonusEtb: number;
  depositBonusEnabled: boolean;
  depositBonusPercent: number;
  depositBonusMinAmount: number;
  featureFlags: PlatformFeatureFlags;
  headerAds: PublicHeaderAdsConfig;
  winPatterns: PublicWinPattern[];
  voiceCallouts: PublicVoiceCallouts;
  miniAppContent: PublicMiniAppContent;
  rulesContexts?: Record<string, ContentGameContext[]>;
  botUsername?: string | null;
  miniAppShortName?: string | null;
}


export const DEFAULT_MINI_APP_CONTENT: PublicMiniAppContent = {
  updatedAt: 0,
  rulesEnabled: true,
  overrides: {},
};

export const DEFAULT_HEADER_ADS: PublicHeaderAdsConfig = {
  enabled: true,
  displayStyle: "slide",
  slideIntervalMs: 4500,
  fontFamily: "plus-jakarta",
  fontSizePx: 13,
  slides: [
    {
      id: "slide_deposit",
      textEn: "Deposit & play — 10 ETB per card",
      textAm: "ያ deposited ይጫወቱ — ካርድ 10 ETB",
      icon: "💎",
      gradient: "cyan",
      contexts: ["lobby"],
      lowBalanceOnly: true,
    },
    {
      id: "slide_referral",
      textEn: "Invite friends — earn 50 ETB bonus",
      textAm: "ጓደኞችን ይጋብዙ — 50 ETB ቦነስ",
      icon: "🎁",
      gradient: "violet",
      contexts: ["lobby", "jackpot", "completed"],
    },
    {
      id: "slide_win",
      textEn: "Win big every round — live prizes",
      textAm: "በእያንዳንዱ ዙር ትልቅ ያሸንፉ",
      icon: "🏆",
      gradient: "gold",
      contexts: ["completed"],
    },
    {
      id: "slide_live",
      textEn: "Live rounds 24/7 — join now",
      textAm: "ቀጥታ ዙሮች — አሁን ይቀላቀሉ",
      icon: "⚡",
      gradient: "emerald",
      contexts: ["lobby"],
    },
  ],
};

let cachedStatus: PlatformStatus | null = null;
let cacheAt = 0;
const CACHE_MS = 60_000;
const OFFLINE_STATUS_KEY = "bingo-champ-platform-status-offline";

function loadOfflineStatus(): PlatformStatus | null {
  try {
    const raw = localStorage.getItem(OFFLINE_STATUS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PlatformStatus;
  } catch {
    return null;
  }
}

function saveOfflineStatus(status: PlatformStatus): void {
  try {
    localStorage.setItem(OFFLINE_STATUS_KEY, JSON.stringify(status));
  } catch {
    /* quota */
  }
}

export function getCachedPlatformStatus(): PlatformStatus | null {
  if (cachedStatus && Date.now() - cacheAt < CACHE_MS) return cachedStatus;
  return loadOfflineStatus();
}

export async function fetchPlatformStatus(force = false): Promise<PlatformStatus> {
  if (!force && cachedStatus && Date.now() - cacheAt < CACHE_MS) {
    return cachedStatus;
  }

  const offline = loadOfflineStatus();
  const timeoutMs = isSlowNetwork() ? 8_000 : 12_000;

  try {
    const res = await fetchWithRetry(
      `${getBackendUrl()}/api/platform/status`,
      undefined,
      { attempts: 3, timeoutMs, backoffBaseMs: 600 }
    );
    if (!res.ok) {
      throw new Error(`Failed to load platform status (${res.status})`);
    }

    const data = (await res.json()) as Partial<PlatformStatus> & {
      voiceCallouts?: Partial<PublicVoiceCallouts>;
      winPatterns?: PublicWinPattern[];
    };
    const headerAds = data.headerAds ?? DEFAULT_HEADER_ADS;
    const gender =
      data.voiceCallouts?.activeGender === "female" ? "female" : DEFAULT_VOICE_CALLOUTS.activeGender;
    const voiceCallouts: PublicVoiceCallouts = {
      ...DEFAULT_VOICE_CALLOUTS,
      ...(data.voiceCallouts ?? {}),
      voiceSource: "human",
      voiceSourceMode: "human",
      activeGender: gender,
      audioBasePath: data.voiceCallouts?.audioBasePath || `/audio/human/${gender}`,
    };
    const status: PlatformStatus = {
      maintenanceMode: data.maintenanceMode ?? false,
      maintenanceMessage: data.maintenanceMessage ?? "",
      platformName: data.platformName ?? "Bingo Champ",
      currency: data.currency ?? "ETB",
      welcomeBonusEtb: typeof data.welcomeBonusEtb === "number" ? data.welcomeBonusEtb : 0,
      depositBonusEnabled: Boolean(data.depositBonusEnabled),
      depositBonusPercent: typeof data.depositBonusPercent === "number" ? data.depositBonusPercent : 0,
      depositBonusMinAmount:
        typeof data.depositBonusMinAmount === "number" ? data.depositBonusMinAmount : 0,
      featureFlags: {
        ...DEFAULT_FEATURE_FLAGS,
        ...(data.featureFlags ?? {}),
        maintenanceAllowlist: data.featureFlags?.maintenanceAllowlist !== false,
        optimisticWalletDebit: data.featureFlags?.optimisticWalletDebit !== false,
        lobbyBillingStaleKeyRecovery: data.featureFlags?.lobbyBillingStaleKeyRecovery !== false,
      },
      headerAds: {
        ...DEFAULT_HEADER_ADS,
        ...headerAds,
        slides: headerAds.slides?.length ? headerAds.slides : DEFAULT_HEADER_ADS.slides,
      },
      winPatterns:
        Array.isArray(data.winPatterns) && data.winPatterns.length > 0
          ? data.winPatterns
          : DEFAULT_PUBLIC_WIN_PATTERNS,
      voiceCallouts,
      miniAppContent: {
        ...DEFAULT_MINI_APP_CONTENT,
        ...(data.miniAppContent ?? {}),
        rulesEnabled: data.miniAppContent?.rulesEnabled ?? true,
        overrides: data.miniAppContent?.overrides ?? {},
      },
      rulesContexts: data.rulesContexts ?? {},
      botUsername: typeof data.botUsername === "string" ? data.botUsername : null,
      miniAppShortName: typeof data.miniAppShortName === "string" ? data.miniAppShortName : null,
    };

    cachedStatus = status;
    cacheAt = Date.now();
    saveOfflineStatus(status);
    return status;
  } catch (err) {
    if (offline) return offline;
    throw err instanceof Error ? err : new Error("Failed to load platform status");
  }
}
