import type { WinPattern } from "../types.js";

/** Per-game point rules: basePoints = cardsPlayed × 1, plus one pattern bonus. */
export const SCORE_WEIGHTS = {
  cardsPlayed: 1,
  singleLineWins: 10,
  fourCornerWins: 15,
  /** Double line or full card */
  doubleLineWins: 20,
} as const;

export type WinScoreCategory = "single" | "fourCorners" | "double";

/** Stored on each game score — which bonus was applied (if any). */
export type BonusType = "none" | "line" | "fourCorners" | "doubleOrFull";

export interface GameScoreBreakdown {
  cardsPlayed: number;
  basePoints: number;
  bonusType: BonusType;
  bonusPoints: number;
  totalPoints: number;
}

export function classifyPatternKind(kind: string): WinScoreCategory {
  switch (kind) {
    case "four-corners":
      return "fourCorners";
    case "double-line":
    case "full-card":
      return "double";
    default:
      return "single";
  }
}

export function classifyPatternId(patternId: string): WinScoreCategory {
  const id = patternId.toLowerCase();
  if (id.includes("four-corners") || id.includes("four_corners") || id.includes("corner")) {
    return "fourCorners";
  }
  if (
    id.includes("double-line") ||
    id.includes("double_line") ||
    id.includes("full-card") ||
    id.includes("full_card") ||
    id.includes("full card")
  ) {
    return "double";
  }
  return "single";
}

export function classifyPatternLabel(label: string): WinScoreCategory {
  const text = label.toLowerCase();
  if (text.includes("corner") || text.includes("4-corner")) return "fourCorners";
  if (text.includes("double") || text.includes("full card") || text.includes("full-card")) {
    return "double";
  }
  return "single";
}

export function classifyWinPattern(pattern: string, kind?: string): WinScoreCategory {
  const candidates: WinScoreCategory[] = [
    classifyPatternId(pattern),
    classifyPatternLabel(pattern),
  ];
  if (kind) candidates.push(classifyPatternKind(kind));
  let best: WinScoreCategory = "single";
  let bestPts = patternPointsForCategory(best);
  for (const cat of candidates) {
    const pts = patternPointsForCategory(cat);
    if (pts > bestPts) {
      best = cat;
      bestPts = pts;
    }
  }
  return best;
}

export function patternPointsForCategory(category: WinScoreCategory): number {
  switch (category) {
    case "fourCorners":
      return SCORE_WEIGHTS.fourCornerWins;
    case "double":
      return SCORE_WEIGHTS.doubleLineWins;
    default:
      return SCORE_WEIGHTS.singleLineWins;
  }
}

export function bonusTypeForCategory(category: WinScoreCategory | null): BonusType {
  if (!category) return "none";
  switch (category) {
    case "fourCorners":
      return "fourCorners";
    case "double":
      return "doubleOrFull";
    default:
      return "line";
  }
}

export function bonusPointsForType(bonusType: BonusType): number {
  switch (bonusType) {
    case "line":
      return SCORE_WEIGHTS.singleLineWins;
    case "fourCorners":
      return SCORE_WEIGHTS.fourCornerWins;
    case "doubleOrFull":
      return SCORE_WEIGHTS.doubleLineWins;
    default:
      return 0;
  }
}

/**
 * Authoritative cards played for a round participant.
 * Uses dealt cards when present, never exceeds prepaid count.
 */
export function resolveCardsPlayed(player: {
  paidCardCount?: number;
  cards?: unknown[];
  luckyNumbers?: number[];
}): number {
  const paid = Math.max(0, player.paidCardCount ?? 0);
  const dealt = player.cards?.length ?? 0;
  const picks = player.luckyNumbers?.length ?? 0;
  if (dealt > 0) return Math.max(1, Math.min(paid > 0 ? paid : dealt, dealt));
  if (picks > 0) return Math.max(1, Math.min(paid > 0 ? paid : picks, picks));
  return Math.max(0, paid);
}

/**
 * Exact per-game score:
 *   basePoints = cardsPlayed × 1
 *   +10 line | +15 four corners | +20 double line / full card
 *   totalPoints = basePoints + bonus
 *
 * Examples: 3 cards + line → 13; 1 card line → 11; 2 cards line → 12;
 * 3 cards corners → 18; 3 cards full → 23.
 */
export function computeGameScore(params: {
  cardsPlayed: number;
  /** When false/omitted with no patterns, bonus is none (participation only). */
  won?: boolean;
  patternId?: WinPattern | string;
  patternLabel?: string;
  patternIds?: string[];
}): GameScoreBreakdown {
  const cardsPlayed = Math.max(0, Math.round(params.cardsPlayed));
  const basePoints = cardsPlayed * SCORE_WEIGHTS.cardsPlayed;

  const ids =
    params.patternIds && params.patternIds.length > 0
      ? params.patternIds.map(String)
      : params.patternId
        ? [String(params.patternId)]
        : [];

  const applyBonus = params.won === true || ids.length > 0 || Boolean(params.patternLabel);
  if (!applyBonus) {
    return {
      cardsPlayed,
      basePoints,
      bonusType: "none",
      bonusPoints: 0,
      totalPoints: basePoints,
    };
  }

  let bestCategory: WinScoreCategory | null = null;
  let bonusPoints = 0;

  const consider = (pattern: string) => {
    const cat = classifyWinPattern(pattern);
    const pts = patternPointsForCategory(cat);
    if (pts > bonusPoints) {
      bonusPoints = pts;
      bestCategory = cat;
    }
  };

  for (const id of ids) consider(id);
  if (params.patternLabel) consider(params.patternLabel);

  // Winner with no pattern metadata still shouldn't invent a line bonus
  if (bonusPoints === 0) {
    return {
      cardsPlayed,
      basePoints,
      bonusType: "none",
      bonusPoints: 0,
      totalPoints: basePoints,
    };
  }

  return {
    cardsPlayed,
    basePoints,
    bonusType: bonusTypeForCategory(bestCategory),
    bonusPoints,
    totalPoints: basePoints + bonusPoints,
  };
}

export function calculateRoundPoints(params: {
  cardsPlayed: number;
  patternId?: WinPattern | string;
  patternLabel?: string;
  patternIds?: string[];
  won?: boolean;
}): number {
  return computeGameScore({ ...params, won: params.won ?? true }).totalPoints;
}

/** Points for a completed round without a bingo win (cards played only). */
export function calculateParticipationPoints(cardsPlayed: number): number {
  return computeGameScore({ cardsPlayed, won: false }).totalPoints;
}
