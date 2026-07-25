/** Game phases used to target rules and header ads in the mini app. */
export type ContentGameContext = "lobby" | "active" | "jackpot" | "completed";

export const CONTENT_GAME_CONTEXTS: ContentGameContext[] = [
  "lobby",
  "active",
  "jackpot",
  "completed",
];

export const CONTENT_CONTEXT_LABELS: Record<ContentGameContext, string> = {
  lobby: "Lobby",
  active: "Live game",
  jackpot: "Jackpot",
  completed: "Round complete",
};

/** Default phase visibility for rules / mini-app content keys. */
export const DEFAULT_RULES_CONTEXTS: Record<string, ContentGameContext[]> = {
  rulesTitle: ["lobby", "active", "completed", "jackpot"],
  rulesIntro: ["lobby", "active"],
  rulesItem1: ["lobby"],
  rulesItem2: ["lobby"],
  rulesItem3: ["active"],
  rulesItem4: ["active"],
  rulesItem5: ["completed"],
  rulesItem6: ["completed", "jackpot"],
  rulesPatternsTitle: ["lobby", "active"],
  rulesPatternsIntro: ["lobby", "active"],
  rulesPattern1: ["lobby", "active"],
  rulesPattern2: ["lobby", "active"],
  rulesPattern3: ["active"],
  rulesPattern4: ["active"],
  rulesPattern5: ["completed"],
  rulesTournamentTitle: ["jackpot", "active", "completed"],
  rulesTournamentIntro: ["jackpot", "completed"],
  rulesTournament1: ["jackpot"],
  rulesTournament2: ["jackpot", "completed"],
  rulesTournament3: ["jackpot", "completed"],
  rulesTournament4: ["jackpot", "completed"],
};

export function resolveRulesContexts(
  key: string,
  overrides?: { contexts?: ContentGameContext[] }
): ContentGameContext[] | null {
  const custom = overrides?.contexts?.filter((c) => CONTENT_GAME_CONTEXTS.includes(c));
  if (custom?.length) return custom;
  const defaults = DEFAULT_RULES_CONTEXTS[key];
  return defaults?.length ? defaults : null;
}

export function keyMatchesContext(
  key: string,
  context: ContentGameContext,
  overrideContexts?: Record<string, { contexts?: ContentGameContext[] }>
): boolean {
  const phases = resolveRulesContexts(key, overrideContexts?.[key]);
  if (!phases?.length) return true;
  return phases.includes(context);
}

export function slideMatchesContext(
  slide: { contexts?: ContentGameContext[]; lowBalanceOnly?: boolean },
  context: ContentGameContext,
  isLowBalance: boolean
): boolean {
  if (slide.lowBalanceOnly && !isLowBalance) return false;
  if (!slide.contexts?.length) return true;
  return slide.contexts.includes(context);
}

export function buildRulesContextsMap(
  overrides?: Record<string, { contexts?: ContentGameContext[]; hidden?: boolean }>
): Record<string, ContentGameContext[]> {
  const out: Record<string, ContentGameContext[]> = {};
  const keys = new Set([...Object.keys(DEFAULT_RULES_CONTEXTS), ...Object.keys(overrides ?? {})]);
  for (const key of keys) {
    if (overrides?.[key]?.hidden) continue;
    const phases = resolveRulesContexts(key, overrides?.[key]);
    if (phases?.length) out[key] = phases;
  }
  return out;
}
