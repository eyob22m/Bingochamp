import type { BingoCard, BingoCell } from "../types";

/** Classic Bingo-75 column ranges (B I N G O). */
export const COLUMN_RANGES: [number, number][] = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
];

/**
 * Permanent deck size — one fixed layout per card ID 1..N.
 * Must match backend/src/permanentCards.ts (covers room maxPlayers up to 1000).
 * IDs 1..600 keep the original pack; 601..1000 are appended uniquely.
 */
export const PERMANENT_CARD_COUNT = 1000;
const BASE_PACK_SIZE = 600;

/** Must match backend/src/permanentCards.ts exactly. */
const PACK_SEED = 0xb1_76_0c_75;

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(min: number, max: number): number[] {
  const values: number[] = [];
  for (let i = min; i <= max; i++) values.push(i);
  return values;
}

function shuffleSeeded<T>(items: T[], rand: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function cardFingerprint(card: BingoCard): string {
  return card
    .map((row) => row.map((c) => (c === "FREE" ? "F" : String(c))).join(","))
    .join("|");
}

function buildColumnPicksExact(
  col: number,
  packSize: number,
  rand: () => number,
): number[][] {
  const [min, max] = COLUMN_RANGES[col];
  const numbers = range(min, max);
  const numsPerCard = col === 2 ? 4 : 5;
  const appearances = (packSize * numsPerCard) / numbers.length;

  for (let attempt = 0; attempt < 2_000; attempt++) {
    const attemptRand = mulberry32((PACK_SEED ^ ((col + 1) * 0x9e3779b9) ^ (attempt * 0x85ebca6b)) >>> 0);
    const picks: number[][] = Array.from({ length: packSize }, () => []);
    const order = shuffleSeeded(numbers, attemptRand);
    let failed = false;

    for (const n of order) {
      const candidates: number[] = [];
      for (let cardIdx = 0; cardIdx < packSize; cardIdx++) {
        const slot = picks[cardIdx];
        if (slot.length < numsPerCard && !slot.includes(n)) {
          candidates.push(cardIdx);
        }
      }
      if (candidates.length < appearances) {
        failed = true;
        break;
      }
      const ranked = shuffleSeeded(candidates, attemptRand).sort(
        (a, b) => picks[a].length - picks[b].length,
      );
      for (let i = 0; i < appearances; i++) {
        picks[ranked[i]].push(n);
      }
    }

    if (!failed && picks.every((p) => p.length === numsPerCard)) {
      return picks.map((p) => shuffleSeeded(p, rand));
    }
  }

  throw new Error(`Cannot place column ${col} evenly after retries`);
}

function assembleCards(columnPicks: number[][][], packSize: number): BingoCard[] {
  const pack: BingoCard[] = [];
  const seen = new Set<string>();
  for (let cardIdx = 0; cardIdx < packSize; cardIdx++) {
    const card: BingoCard = Array.from({ length: 5 }, () => Array(5).fill(0) as BingoCell[]);
    for (let col = 0; col < 5; col++) {
      let poolIndex = 0;
      for (let row = 0; row < 5; row++) {
        if (row === 2 && col === 2) {
          card[row][col] = "FREE";
        } else {
          card[row][col] = columnPicks[col][cardIdx][poolIndex++];
        }
      }
    }
    const fp = cardFingerprint(card);
    if (seen.has(fp)) {
      throw new Error(`Duplicate permanent card at index ${cardIdx + 1}`);
    }
    seen.add(fp);
    pack.push(card);
  }
  return pack;
}

function generateSingleCard(rand: () => number): BingoCard {
  const card: BingoCard = Array.from({ length: 5 }, () => Array(5).fill(0) as BingoCell[]);
  for (let col = 0; col < 5; col++) {
    const [min, max] = COLUMN_RANGES[col];
    const needed = col === 2 ? 4 : 5;
    const pool = shuffleSeeded(range(min, max), rand).slice(0, needed);
    let poolIndex = 0;
    for (let row = 0; row < 5; row++) {
      if (row === 2 && col === 2) {
        card[row][col] = "FREE";
      } else {
        card[row][col] = pool[poolIndex++];
      }
    }
  }
  return card;
}

function buildPermanentPack(): BingoCard[] {
  const rand = mulberry32(PACK_SEED);
  const baseColumns = COLUMN_RANGES.map((_, col) => buildColumnPicksExact(col, BASE_PACK_SIZE, rand));
  const pack = assembleCards(baseColumns, BASE_PACK_SIZE);
  const seen = new Set(pack.map(cardFingerprint));

  for (let id = BASE_PACK_SIZE + 1; id <= PERMANENT_CARD_COUNT; id++) {
    let placed = false;
    for (let attempt = 0; attempt < 20_000; attempt++) {
      const attemptRand = mulberry32((PACK_SEED ^ (id * 0x9e3779b9) ^ (attempt * 0x85ebca6b)) >>> 0);
      const card = generateSingleCard(attemptRand);
      const fp = cardFingerprint(card);
      if (seen.has(fp)) continue;
      seen.add(fp);
      pack.push(card);
      placed = true;
      break;
    }
    if (!placed) {
      throw new Error(`Cannot generate unique permanent card ${id}`);
    }
  }

  return pack;
}

const PERMANENT_PACK: BingoCard[] = buildPermanentPack();

/** Deep copy of the permanent layout for card ID (1-based). Lobby preview == live card. */
export function getPermanentCard(cardId: number): BingoCard {
  if (!Number.isInteger(cardId) || cardId < 1 || cardId > PERMANENT_CARD_COUNT) {
    throw new RangeError(`Card ID must be an integer 1..${PERMANENT_CARD_COUNT}, got ${cardId}`);
  }
  return PERMANENT_PACK[cardId - 1].map((row) => [...row]);
}

/** @deprecated Use getPermanentCard — same permanent layout. */
export function generatePreviewCard(luckyNumber: number): BingoCard {
  return getPermanentCard(luckyNumber);
}
