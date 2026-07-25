import type { BingoCard, BingoCell } from "./types.js";
import {
  classifyPatternKind,
  patternPointsForCategory,
} from "./tournament/scoring.js";

export type WinPatternKind =
  | "row"
  | "col"
  | "diag-main"
  | "diag-anti"
  | "four-corners"
  | "double-line"
  | "full-card"
  | "custom";

export interface WinPatternDefinition {
  id: string;
  labelEn: string;
  labelAm: string;
  enabled: boolean;
  kind: WinPatternKind;
  /** 0–4 for a fixed row/column; null when not applicable */
  lineIndex: number | null;
  /** Required marked cells for custom patterns (row, col) */
  cells: [number, number][];
  sortOrder: number;
}

export interface WinPatternsConfig {
  patterns: WinPatternDefinition[];
}

const COLUMN_LETTERS = ["B", "I", "N", "G", "O"] as const;

const KINDS: WinPatternKind[] = [
  "row",
  "col",
  "diag-main",
  "diag-anti",
  "four-corners",
  "double-line",
  "full-card",
  "custom",
];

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
    case "row": {
      if (def.lineIndex !== null) return rowComplete(card, def.lineIndex, calledNumbers);
      return [0, 1, 2, 3, 4].some((row) => rowComplete(card, row, calledNumbers));
    }
    case "col": {
      if (def.lineIndex !== null) return colComplete(card, def.lineIndex, calledNumbers);
      return [0, 1, 2, 3, 4].some((col) => colComplete(card, col, calledNumbers));
    }
    case "diag-main":
      return [0, 1, 2, 3, 4].every((i) => isMarked(card[i][i], calledNumbers));
    case "diag-anti":
      return [0, 1, 2, 3, 4].every((i) => isMarked(card[i][4 - i], calledNumbers));
    case "four-corners":
      return cellsComplete(card, def.cells.length ? def.cells : [
        [0, 0],
        [0, 4],
        [4, 0],
        [4, 4],
      ], calledNumbers);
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

function normalizeCells(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  const cells: [number, number][] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const row = Math.min(4, Math.max(0, Math.round(Number(item[0]))));
    const col = Math.min(4, Math.max(0, Math.round(Number(item[1]))));
    if (!cells.some(([r, c]) => r === row && c === col)) cells.push([row, col]);
  }
  return cells;
}

function normalizePattern(
  raw: Partial<WinPatternDefinition>,
  fallback: WinPatternDefinition
): WinPatternDefinition {
  const kind: WinPatternKind = KINDS.includes(raw.kind as WinPatternKind)
    ? (raw.kind as WinPatternKind)
    : fallback.kind;
  const lineIndexRaw = raw.lineIndex;
  const lineIndex =
    lineIndexRaw === null || lineIndexRaw === undefined
      ? null
      : Math.min(4, Math.max(0, Math.round(Number(lineIndexRaw))));
  return {
    id: String(raw.id ?? fallback.id).trim() || fallback.id,
    labelEn: String(raw.labelEn ?? fallback.labelEn).trim() || fallback.labelEn,
    labelAm: String(raw.labelAm ?? fallback.labelAm).trim() || fallback.labelAm,
    enabled: raw.enabled !== false,
    kind,
    lineIndex: kind === "row" || kind === "col" ? lineIndex : null,
    cells: normalizeCells(raw.cells ?? fallback.cells),
    sortOrder: Math.max(0, Math.round(Number(raw.sortOrder ?? fallback.sortOrder) || 0)),
  };
}

export function defaultWinPatterns(): WinPatternsConfig {
  const patterns: WinPatternDefinition[] = [];
  for (let i = 0; i < 5; i++) {
    patterns.push({
      id: `row-${i}`,
      labelEn: `Row ${i + 1}`,
      labelAm: `ረድፍ ${i + 1}`,
      enabled: true,
      kind: "row",
      lineIndex: i,
      cells: [],
      sortOrder: i,
    });
  }
  for (let i = 0; i < 5; i++) {
    patterns.push({
      id: `col-${i}`,
      labelEn: `Column ${COLUMN_LETTERS[i]}`,
      labelAm: `ኮላም ${COLUMN_LETTERS[i]}`,
      enabled: true,
      kind: "col",
      lineIndex: i,
      cells: [],
      sortOrder: 10 + i,
    });
  }
  patterns.push(
    {
      id: "diag-main",
      labelEn: "Diagonal ↘",
      labelAm: "ዋና አልምኮር",
      enabled: true,
      kind: "diag-main",
      lineIndex: null,
      cells: [],
      sortOrder: 20,
    },
    {
      id: "diag-anti",
      labelEn: "Diagonal ↙",
      labelAm: "ተቃራኒ አልምኮር",
      enabled: true,
      kind: "diag-anti",
      lineIndex: null,
      cells: [],
      sortOrder: 21,
    },
    {
      id: "four-corners",
      labelEn: "Four corners",
      labelAm: "አራት ማዕዘን",
      enabled: false,
      kind: "four-corners",
      lineIndex: null,
      cells: [
        [0, 0],
        [0, 4],
        [4, 0],
        [4, 4],
      ],
      sortOrder: 22,
    },
    {
      id: "double-line",
      labelEn: "Double line",
      labelAm: "ሁለት መስመር",
      enabled: false,
      kind: "double-line",
      lineIndex: null,
      cells: [],
      sortOrder: 23,
    },
    {
      id: "full-card",
      labelEn: "Full card",
      labelAm: "ሙሉ ካርድ",
      enabled: false,
      kind: "full-card",
      lineIndex: null,
      cells: [],
      sortOrder: 24,
    }
  );
  return { patterns };
}

export function normalizeWinPatterns(raw: Partial<WinPatternsConfig> | undefined): WinPatternsConfig {
  const base = defaultWinPatterns();
  if (!raw?.patterns?.length) return base;

  const defaultsById = new Map(base.patterns.map((p) => [p.id, p]));
  const normalized = raw.patterns
    .map((rawPattern, index) => {
      const id = String(rawPattern?.id ?? "").trim();
      if (!id) return null;
      const fallback =
        defaultsById.get(id) ??
        ({
          id,
          labelEn: id,
          labelAm: id,
          enabled: true,
          kind: "custom",
          lineIndex: null,
          cells: [],
          sortOrder: 100 + index,
        } satisfies WinPatternDefinition);
      return normalizePattern(rawPattern ?? {}, fallback);
    })
    .filter((p): p is WinPatternDefinition => Boolean(p));

  if (!normalized.some((p) => p.enabled)) {
    return base;
  }

  return { patterns: normalized.sort((a, b) => a.sortOrder - b.sortOrder) };
}

export function findWinningPattern(
  card: BingoCard,
  calledNumbers: number[],
  config: WinPatternsConfig
): string | null {
  const enabled = config.patterns.filter((p) => p.enabled);
  let best: { id: string; points: number; sortOrder: number } | null = null;

  for (const def of enabled) {
    if (!patternMatches(card, calledNumbers, def)) continue;
    const points = patternPointsForCategory(classifyPatternKind(def.kind));
    if (
      !best ||
      points > best.points ||
      (points === best.points && def.sortOrder < best.sortOrder)
    ) {
      best = { id: def.id, points, sortOrder: def.sortOrder };
    }
  }

  return best?.id ?? null;
}

export function findAllWinningCards(
  cards: BingoCard[],
  calledNumbers: number[],
  config: WinPatternsConfig
): { index: number; pattern: string }[] {
  const wins: { index: number; pattern: string }[] = [];
  for (let i = 0; i < cards.length; i++) {
    const pattern = findWinningPattern(cards[i], calledNumbers, config);
    if (pattern) wins.push({ index: i, pattern });
  }
  return wins;
}

export function labelForPattern(
  patternId: string,
  config: WinPatternsConfig,
  lang: "en" | "am" = "en"
): string {
  const row = config.patterns.find((p) => p.id === patternId);
  if (!row) return patternId;
  return lang === "am" ? row.labelAm || row.labelEn : row.labelEn;
}

export function toPublicWinPatterns(config: WinPatternsConfig) {
  return config.patterns
    .filter((p) => p.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((p) => ({
      id: p.id,
      labelEn: p.labelEn,
      labelAm: p.labelAm,
      kind: p.kind,
      lineIndex: p.lineIndex,
      cells: p.cells,
    }));
}
