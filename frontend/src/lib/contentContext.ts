import type { GamePhase, TabId } from "../types";

/** Game phases used to target rules and header ads. */
export type ContentGameContext = "lobby" | "active" | "jackpot" | "completed";

export const CONTENT_GAME_CONTEXTS: ContentGameContext[] = [
  "lobby",
  "active",
  "jackpot",
  "completed",
];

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

export function resolveContentContext(
  phase: GamePhase | null,
  tab: TabId
): ContentGameContext {
  if (tab === "jackpot") return "jackpot";
  if (!phase || phase === "waiting" || phase === "locked") return "lobby";
  if (phase === "live") return "active";
  return "completed";
}

export function isLowBalance(balance: number, stake: number): boolean {
  const minStake = Math.max(stake, 10);
  return balance < minStake;
}

export function resolveRulesContexts(
  key: string,
  rulesContexts?: Record<string, ContentGameContext[]>,
  overrides?: Record<string, { contexts?: ContentGameContext[] }>
): ContentGameContext[] | null {
  const custom = overrides?.[key]?.contexts?.filter((c) => CONTENT_GAME_CONTEXTS.includes(c));
  if (custom?.length) return custom;
  const fromApi = rulesContexts?.[key];
  if (fromApi?.length) return fromApi;
  const defaults = DEFAULT_RULES_CONTEXTS[key];
  return defaults?.length ? defaults : null;
}

export function keyMatchesContext(
  key: string,
  context: ContentGameContext,
  rulesContexts?: Record<string, ContentGameContext[]>,
  overrides?: Record<string, { contexts?: ContentGameContext[] }>
): boolean {
  const phases = resolveRulesContexts(key, rulesContexts, overrides);
  if (!phases?.length) return true;
  return phases.includes(context);
}

export function slideMatchesContext(
  slide: { contexts?: ContentGameContext[]; lowBalanceOnly?: boolean },
  context: ContentGameContext,
  lowBalance: boolean
): boolean {
  if (slide.lowBalanceOnly && !lowBalance) return false;
  if (!slide.contexts?.length) return true;
  return slide.contexts.includes(context);
}
