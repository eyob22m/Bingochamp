import type { ContentGameContext } from "./contentContext.js";

export type HeaderAdDisplayStyle = "slide" | "marquee" | "fade" | "static" | "hidden";
export type HeaderAdGradient = "cyan" | "violet" | "gold" | "emerald" | "rose";
export type HeaderAdFontFamily = "plus-jakarta" | "system" | "condensed" | "serif" | "mono";

const DISPLAY_STYLES: HeaderAdDisplayStyle[] = ["slide", "marquee", "fade", "static", "hidden"];
const GRADIENTS: HeaderAdGradient[] = ["cyan", "violet", "gold", "emerald", "rose"];
const FONT_FAMILIES: HeaderAdFontFamily[] = ["plus-jakarta", "system", "condensed", "serif", "mono"];

export const HEADER_AD_FONT_STACKS: Record<HeaderAdFontFamily, string> = {
  "plus-jakarta": '"Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  condensed: '"Roboto Condensed", "Arial Narrow", sans-serif',
  serif: 'ui-serif, Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Cascadia Mono", "Segoe UI Mono", monospace',
};

export const HEADER_AD_GRADIENT_CLASSES: Record<HeaderAdGradient, string> = {
  cyan: "from-primary/60 via-sky-600/50 to-cyan-500/40",
  violet: "from-violet-600/55 via-fuchsia-500/45 to-primary/40",
  gold: "from-amber-500/55 via-orange-500/45 to-rose-500/40",
  emerald: "from-emerald-600/55 via-teal-500/45 to-cyan-500/40",
  rose: "from-rose-600/55 via-pink-500/45 to-fuchsia-500/40",
};

export interface HeaderAdSlide {
  id: string;
  enabled: boolean;
  textEn: string;
  textAm: string;
  icon: string;
  gradient: HeaderAdGradient;
  sortOrder: number;
  /** Empty = all game contexts */
  contexts?: ContentGameContext[];
  /** Show only when player balance is below stake */
  lowBalanceOnly?: boolean;
}

export interface HeaderAdsConfig {
  enabled: boolean;
  displayStyle: HeaderAdDisplayStyle;
  slideIntervalMs: number;
  fontFamily: HeaderAdFontFamily;
  fontSizePx: number;
  slides: HeaderAdSlide[];
}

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

function normalizeSlide(raw: Partial<HeaderAdSlide>, index: number): HeaderAdSlide {
  const gradient = GRADIENTS.includes(raw.gradient as HeaderAdGradient)
    ? (raw.gradient as HeaderAdGradient)
    : GRADIENTS[index % GRADIENTS.length];
  const contexts = Array.isArray(raw.contexts)
    ? raw.contexts.filter((c): c is ContentGameContext =>
        ["lobby", "active", "jackpot", "completed"].includes(c as string)
      )
    : undefined;
  return {
    id: raw.id?.trim() || `slide_${index}_${Date.now()}`,
    enabled: raw.enabled !== false,
    textEn: raw.textEn?.trim() ?? "",
    textAm: raw.textAm?.trim() ?? "",
    icon: raw.icon?.trim() || "✨",
    gradient,
    sortOrder: typeof raw.sortOrder === "number" ? raw.sortOrder : index,
    ...(contexts?.length ? { contexts } : {}),
    ...(raw.lowBalanceOnly ? { lowBalanceOnly: true } : {}),
  };
}

export function defaultHeaderAds(): HeaderAdsConfig {
  return {
    enabled: true,
    displayStyle: "slide",
    slideIntervalMs: 4500,
    fontFamily: "plus-jakarta",
    fontSizePx: 13,
    slides: [
      {
        id: "slide_deposit",
        enabled: true,
        textEn: "Deposit & play — 10 ETB per card",
        textAm: "ያ deposited ይጫወቱ — ካርድ 10 ETB",
        icon: "💎",
        gradient: "cyan",
        sortOrder: 0,
        contexts: ["lobby"],
        lowBalanceOnly: true,
      },
      {
        id: "slide_referral",
        enabled: true,
        textEn: "Invite friends — earn 50 ETB bonus",
        textAm: "ጓደኞችን ይጋብዙ — 50 ETB ቦነስ",
        icon: "🎁",
        gradient: "violet",
        sortOrder: 1,
        contexts: ["lobby", "jackpot", "completed"],
      },
      {
        id: "slide_win",
        enabled: true,
        textEn: "Win big every round — live prizes",
        textAm: "በእያንዳንዱ ዙር ትልቅ ያሸንፉ",
        icon: "🏆",
        gradient: "gold",
        sortOrder: 2,
        contexts: ["completed"],
      },
      {
        id: "slide_live",
        enabled: true,
        textEn: "Live rounds 24/7 — join now",
        textAm: "ቀጥታ ዙሮች — አሁን ይቀላቀሉ",
        icon: "⚡",
        gradient: "emerald",
        sortOrder: 3,
        contexts: ["lobby"],
      },
    ],
  };
}

export function normalizeHeaderAds(raw: Partial<HeaderAdsConfig> | undefined): HeaderAdsConfig {
  const base = defaultHeaderAds();
  if (!raw) return base;

  const displayStyle = DISPLAY_STYLES.includes(raw.displayStyle as HeaderAdDisplayStyle)
    ? (raw.displayStyle as HeaderAdDisplayStyle)
    : base.displayStyle;

  const slideIntervalMs =
    typeof raw.slideIntervalMs === "number"
      ? Math.max(2000, Math.min(60_000, Math.round(raw.slideIntervalMs)))
      : base.slideIntervalMs;

  const fontFamily = FONT_FAMILIES.includes(raw.fontFamily as HeaderAdFontFamily)
    ? (raw.fontFamily as HeaderAdFontFamily)
    : base.fontFamily;

  const fontSizePx =
    typeof raw.fontSizePx === "number"
      ? Math.max(10, Math.min(24, Math.round(raw.fontSizePx)))
      : base.fontSizePx;

  const slides = raw.slides?.length
    ? raw.slides.map((s, i) => normalizeSlide(s, i)).sort((a, b) => a.sortOrder - b.sortOrder)
    : base.slides;

  return {
    enabled: raw.enabled !== false,
    displayStyle,
    slideIntervalMs,
    fontFamily,
    fontSizePx,
    slides,
  };
}

export function toPublicHeaderAds(config: HeaderAdsConfig): PublicHeaderAdsConfig {
  const normalized = normalizeHeaderAds(config);

  if (!normalized.enabled || normalized.displayStyle === "hidden") {
    return {
      enabled: false,
      displayStyle: normalized.displayStyle,
      slideIntervalMs: normalized.slideIntervalMs,
      fontFamily: normalized.fontFamily,
      fontSizePx: normalized.fontSizePx,
      slides: [],
    };
  }

  return {
    enabled: normalized.enabled,
    displayStyle: normalized.displayStyle,
    slideIntervalMs: normalized.slideIntervalMs,
    fontFamily: normalized.fontFamily,
    fontSizePx: normalized.fontSizePx,
    slides: normalized.slides
      .filter((s) => s.enabled && (s.textEn.trim() || s.textAm.trim()))
      .map(({ id, textEn, textAm, icon, gradient, contexts, lowBalanceOnly }) => ({
        id,
        textEn,
        textAm,
        icon,
        gradient,
        ...(contexts?.length ? { contexts } : {}),
        ...(lowBalanceOnly ? { lowBalanceOnly: true } : {}),
      })),
  };
}
