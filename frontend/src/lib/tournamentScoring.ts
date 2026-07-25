export interface TournamentPlayerInput {
  id: string;
  username: string;
  cardsPlayed: number;
  singleLineWins: number;
  fourCornerWins: number;
  doubleLineWins: number;
}

export interface TournamentPlayer extends TournamentPlayerInput {
  rank: number;
  totalPoints: number;
}

export const SCORE_WEIGHTS = {
  cardsPlayed: 1,
  singleLineWins: 10,
  fourCornerWins: 15,
  doubleLineWins: 20,
} as const;

export type TournamentMetric = keyof typeof SCORE_WEIGHTS;
export type WinScoreCategory = "single" | "fourCorners" | "double";

export function classifyPatternId(patternId: string): WinScoreCategory {
  const id = patternId.toLowerCase();
  if (id.includes("four-corners") || id.includes("four_corners")) return "fourCorners";
  if (id.includes("double-line") || id.includes("double_line") || id.includes("full-card")) {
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

export function calculateRoundPoints(params: {
  cardsPlayed: number;
  patternId?: string;
  patternLabel?: string;
}): number {
  const cards = Math.max(1, Math.round(params.cardsPlayed));
  const category = params.patternId
    ? classifyPatternId(params.patternId)
    : classifyPatternLabel(params.patternLabel ?? "");
  return cards * SCORE_WEIGHTS.cardsPlayed + patternPointsForCategory(category);
}

export function pointsForWinnerRecord(winner: {
  tournamentPoints?: number;
  cardsPlayed?: number;
  patternIds?: string[];
  pattern: string;
  winningCardNumbers?: number[];
}): number {
  if (typeof winner.tournamentPoints === "number") return winner.tournamentPoints;
  return calculateRoundPoints({
    cardsPlayed: winner.cardsPlayed ?? winner.winningCardNumbers?.length ?? 1,
    patternId: winner.patternIds?.[0] ?? winner.pattern,
    patternLabel: winner.pattern,
  });
}

export function calculateTotalPoints(player: TournamentPlayerInput): number {
  return (
    player.cardsPlayed * SCORE_WEIGHTS.cardsPlayed +
    player.singleLineWins * SCORE_WEIGHTS.singleLineWins +
    player.fourCornerWins * SCORE_WEIGHTS.fourCornerWins +
    player.doubleLineWins * SCORE_WEIGHTS.doubleLineWins
  );
}

export function sortAndRankPlayers(players: TournamentPlayerInput[]): TournamentPlayer[] {
  const ranked = players
    .map((player) => ({
      ...player,
      totalPoints: calculateTotalPoints(player),
      rank: 0,
    }))
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return b.cardsPlayed - a.cardsPlayed;
    });

  return ranked.map((player, index) => ({ ...player, rank: index + 1 }));
}

export const DEFAULT_TOURNAMENT_PLAYERS: TournamentPlayerInput[] = [
  {
    id: "p1",
    username: "Selam_Bingo",
    cardsPlayed: 18,
    singleLineWins: 4,
    fourCornerWins: 2,
    doubleLineWins: 1,
  },
  {
    id: "p2",
    username: "AddisKing",
    cardsPlayed: 22,
    singleLineWins: 2,
    fourCornerWins: 3,
    doubleLineWins: 0,
  },
  {
    id: "p3",
    username: "HabeshaQueen",
    cardsPlayed: 15,
    singleLineWins: 5,
    fourCornerWins: 1,
    doubleLineWins: 2,
  },
  {
    id: "p4",
    username: "BoleRunner",
    cardsPlayed: 20,
    singleLineWins: 3,
    fourCornerWins: 2,
    doubleLineWins: 1,
  },
  {
    id: "p5",
    username: "GhionStar",
    cardsPlayed: 12,
    singleLineWins: 6,
    fourCornerWins: 0,
    doubleLineWins: 0,
  },
];
