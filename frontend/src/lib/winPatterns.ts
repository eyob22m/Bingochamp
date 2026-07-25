import type { BingoCard, BingoCell } from "../types";

export type WinPatternKind =
  | "row"
  | "col"
  | "diag-main"
  | "diag-anti"
  | "four-corners"
  | "double-line"
  | "full-card"
  | "custom";

export interface PublicWinPattern {
  id: string;
  labelEn: string;
  labelAm: string;
  kind: WinPatternKind;
  lineIndex: number | null;
  cells: [number, number][];
}

interface WinPatternDefinition extends PublicWinPattern {
  enabled: boolean;
  sortOrder: number;
}

interface WinPatternsConfig {
  patterns: WinPatternDefinition[];
}

const COLUMN_LETTERS = ["B", "I", "N", "G", "O"] as const;

function isMarked(cell: BingoCell, calledNumbers: number[]): boolean {
  if (cell === "FREE") return true;
  return calledNumbers.includes(cell);
}

function rowComplete(card: BingoCard, row: number, calledNumbers: number[]): boolean {
  return card[row].every((cell) => isMarked(cell, calledNumbers));
}

function colComplete(card: BingoCard, col: number, calledNumbers: number[]): boolean {
  return card.every((row) => isMarked(row[col], calledNumbers));
}

function countCompleteLines(card: BingoCard, calledNumbers: number[]): number {
  let count = 0;
  for (let row = 0; row < 5; row++) {
    if (rowComplete(card, row, calledNumbers)) count++;
  }
  for (let col = 0; col < 5; col++) {
    if (colComplete(card, col, calledNumbers)) count++;
  }
  if ([0, 1, 2, 3, 4].every((i) => isMarked(card[i][i], calledNumbers))) count++;
  if ([0, 1, 2, 3, 4].every((i) => isMarked(card[i][4 - i], calledNumbers))) count++;
  return count;
}

function cellsComplete(card: BingoCard, cells: [number, number][], calledNumbers: number[]): boolean {
  if (cells.length === 0) return false;
  return cells.every(([row, col]) => isMarked(card[row][col], calledNumbers));
}

function patternMatches(card: BingoCard, calledNumbers: number[], def: WinPatternDefinition): boolean {
  switch (def.kind) {
    case "row":
      if (def.lineIndex !== null) return rowComplete(card, def.lineIndex, calledNumbers);
      return [0, 1, 2, 3, 4].some((row) => rowComplete(card, row, calledNumbers));
    case "col":
      if (def.lineIndex !== null) return colComplete(card, def.lineIndex, calledNumbers);
      return [0, 1, 2, 3, 4].some((col) => colComplete(card, col, calledNumbers));
    case "diag-main":
      return [0, 1, 2, 3, 4].every((i) => isMarked(card[i][i], calledNumbers));
    case "diag-anti":
      return [0, 1, 2, 3, 4].every((i) => isMarked(card[i][4 - i], calledNumbers));
    case "four-corners":
      return cellsComplete(
        card,
        def.cells.length
          ? def.cells
          : [
              [0, 0],
              [0, 4],
              [4, 0],
              [4, 4],
            ],
        calledNumbers
      );
    case "double-line":
      return countCompleteLines(card, calledNumbers) >= 2;
    case "full-card":
      return card.every((row) => row.every((cell) => isMarked(cell, calledNumbers)));
    case "custom":
      return cellsComplete(card, def.cells, calledNumbers);
    default:
      return false;
  }
}

function defaultPublicWinPatterns(): PublicWinPattern[] {
  const patterns: PublicWinPattern[] = [];
  for (let i = 0; i < 5; i++) {
    patterns.push({
      id: `row-${i}`,
      labelEn: `Row ${i + 1}`,
      labelAm: `ረድፍ ${i + 1}`,
      kind: "row",
      lineIndex: i,
      cells: [],
    });
  }
  for (let i = 0; i < 5; i++) {
    patterns.push({
      id: `col-${i}`,
      labelEn: `Column ${COLUMN_LETTERS[i]}`,
      labelAm: `ኮላም ${COLUMN_LETTERS[i]}`,
      kind: "col",
      lineIndex: i,
      cells: [],
    });
  }
  patterns.push(
    {
      id: "diag-main",
      labelEn: "Diagonal ↘",
      labelAm: "ዋና አልምኮር",
      kind: "diag-main",
      lineIndex: null,
      cells: [],
    },
    {
      id: "diag-anti",
      labelEn: "Diagonal ↙",
      labelAm: "ተቃራኒ አልምኮር",
      kind: "diag-anti",
      lineIndex: null,
      cells: [],
    }
  );
  return patterns;
}

export const DEFAULT_PUBLIC_WIN_PATTERNS = defaultPublicWinPatterns();

function toConfig(patterns: PublicWinPattern[]): WinPatternsConfig {
  return {
    patterns: patterns.map((p, index) => ({
      ...p,
      enabled: true,
      sortOrder: index,
    })),
  };
}

export function hasAnyWinningCard(
  cards: BingoCard[],
  calledNumbers: number[],
  patterns: PublicWinPattern[]
): boolean {
  if (cards.length === 0 || calledNumbers.length === 0 || patterns.length === 0) return false;
  const config = toConfig(patterns);
  for (const card of cards) {
    for (const def of config.patterns) {
      if (patternMatches(card, calledNumbers, def)) return true;
    }
  }
  return false;
}

/** Cell keys `"r-c"` for a win pattern id (e.g. `row-2`, `diag-main`). */
export function getWinPatternCellKeys(
  patternId: string | undefined | null,
  catalog: PublicWinPattern[] = DEFAULT_PUBLIC_WIN_PATTERNS
): Set<string> {
  const keys = new Set<string>();
  if (!patternId) return keys;

  const fromCatalog = catalog.find((p) => p.id === patternId);
  const cells = fromCatalog
    ? cellsForPublicPattern(fromCatalog)
    : cellsForPatternId(patternId);

  for (const [r, c] of cells) {
    keys.add(`${r}-${c}`);
  }
  return keys;
}

function cellsForPublicPattern(def: PublicWinPattern): [number, number][] {
  switch (def.kind) {
    case "row":
      if (def.lineIndex === null) return [];
      return [0, 1, 2, 3, 4].map((c) => [def.lineIndex!, c] as [number, number]);
    case "col":
      if (def.lineIndex === null) return [];
      return [0, 1, 2, 3, 4].map((r) => [r, def.lineIndex!] as [number, number]);
    case "diag-main":
      return [0, 1, 2, 3, 4].map((i) => [i, i] as [number, number]);
    case "diag-anti":
      return [0, 1, 2, 3, 4].map((i) => [i, 4 - i] as [number, number]);
    case "four-corners":
      return def.cells.length
        ? def.cells
        : [
            [0, 0],
            [0, 4],
            [4, 0],
            [4, 4],
          ];
    case "full-card":
      return [0, 1, 2, 3, 4].flatMap((r) =>
        [0, 1, 2, 3, 4].map((c) => [r, c] as [number, number])
      );
    case "custom":
      return def.cells;
    case "double-line":
      return [];
    default:
      return [];
  }
}

function cellsForPatternId(patternId: string): [number, number][] {
  const rowMatch = /^row-(\d)$/.exec(patternId);
  if (rowMatch) {
    const row = Number(rowMatch[1]);
    return [0, 1, 2, 3, 4].map((c) => [row, c] as [number, number]);
  }
  const colMatch = /^col-(\d)$/.exec(patternId);
  if (colMatch) {
    const col = Number(colMatch[1]);
    return [0, 1, 2, 3, 4].map((r) => [r, col] as [number, number]);
  }
  if (patternId === "diag-main") {
    return [0, 1, 2, 3, 4].map((i) => [i, i] as [number, number]);
  }
  if (patternId === "diag-anti") {
    return [0, 1, 2, 3, 4].map((i) => [i, 4 - i] as [number, number]);
  }
  if (patternId === "four-corners") {
    return [
      [0, 0],
      [0, 4],
      [4, 0],
      [4, 4],
    ];
  }
  if (patternId === "full-card") {
    return [0, 1, 2, 3, 4].flatMap((r) =>
      [0, 1, 2, 3, 4].map((c) => [r, c] as [number, number])
    );
  }
  return [];
}
