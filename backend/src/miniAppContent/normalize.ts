import type { MiniAppContentConfig, MiniAppContentEntryOverride, PublicMiniAppContent } from "./types.js";
import type { ContentGameContext } from "../contentContext.js";

const MAX_TEXT_LEN = 500;
const MAX_ICON_LEN = 8;
const MAX_KEYS = 400;
const VALID_CONTEXTS = new Set<ContentGameContext>(["lobby", "active", "jackpot", "completed"]);

function emptyEntry(entry: MiniAppContentEntryOverride | undefined): boolean {
  if (!entry) return true;
  return !entry.en?.trim() && !entry.am?.trim() && !entry.icon?.trim() && !entry.contexts?.length;
}

function sanitizeEntry(raw: unknown): MiniAppContentEntryOverride | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const en = typeof o.en === "string" ? o.en.trim().slice(0, MAX_TEXT_LEN) : undefined;
  const am = typeof o.am === "string" ? o.am.trim().slice(0, MAX_TEXT_LEN) : undefined;
  const icon = typeof o.icon === "string" ? o.icon.trim().slice(0, MAX_ICON_LEN) : undefined;
  const contexts = Array.isArray(o.contexts)
    ? o.contexts.filter((c): c is ContentGameContext => VALID_CONTEXTS.has(c as ContentGameContext))
    : undefined;
  const entry: MiniAppContentEntryOverride = {};
  if (en) entry.en = en;
  if (am) entry.am = am;
  if (icon) entry.icon = icon;
  if (contexts?.length) entry.contexts = contexts;
  return emptyEntry(entry) ? null : entry;
}

export function defaultMiniAppContent(): MiniAppContentConfig {
  return { updatedAt: 0, rulesEnabled: true, overrides: {} };
}

export function normalizeMiniAppContent(raw: unknown): MiniAppContentConfig {
  if (!raw || typeof raw !== "object") return defaultMiniAppContent();
  const o = raw as Record<string, unknown>;
  const overrides: Record<string, MiniAppContentEntryOverride> = {};
  const src = o.overrides;
  if (src && typeof src === "object" && !Array.isArray(src)) {
    for (const [key, value] of Object.entries(src)) {
      if (!key.trim() || Object.keys(overrides).length >= MAX_KEYS) continue;
      const entry = sanitizeEntry(value);
      if (entry) overrides[key] = entry;
    }
  }
  const updatedAt = typeof o.updatedAt === "number" && Number.isFinite(o.updatedAt) ? o.updatedAt : 0;
  const rulesEnabled = typeof o.rulesEnabled === "boolean" ? o.rulesEnabled : true;
  return { updatedAt, rulesEnabled, overrides };
}

export function toPublicMiniAppContent(config: MiniAppContentConfig): PublicMiniAppContent {
  return {
    updatedAt: config.updatedAt,
    rulesEnabled: config.rulesEnabled,
    overrides: config.overrides,
  };
}
