import { randomInt } from "node:crypto";

/**
 * Uniform integer in [0, maxExclusive) via Node's CSPRNG (`crypto.randomInt`).
 * Uses rejection sampling — no modulo bias.
 */
export function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError("maxExclusive must be a positive integer");
  }
  return randomInt(maxExclusive);
}

/**
 * Cryptographically secure Fisher–Yates shuffle (in place).
 * At each step i, j is uniform in {0..i} via CSPRNG — every permutation is equiprobable.
 */
export function secureShuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1); // [0, i] inclusive
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

/**
 * Full random permutation of bingo balls 1..maxNumber.
 * Shuffled exactly once; each number appears exactly once; no column weighting.
 */
export function createBingoCallOrder(maxNumber = 75): number[] {
  if (!Number.isInteger(maxNumber) || maxNumber < 1) {
    throw new RangeError("maxNumber must be a positive integer");
  }
  const order = Array.from({ length: maxNumber }, (_, i) => i + 1);
  secureShuffleInPlace(order);
  return order;
}

/** Bingo-75 column for ball n (1–75): B I N G O → 0..4 */
export function bingoColumnIndex(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > 75) {
    throw new RangeError("ball must be an integer 1..75");
  }
  return Math.floor((n - 1) / 15);
}

export const BINGO_COLUMNS = ["B", "I", "N", "G", "O"] as const;

/** True iff `order` is a permutation of 1..n with no duplicates. */
export function isValidBingoCallOrder(order: number[], maxNumber = 75): boolean {
  if (!Array.isArray(order) || order.length !== maxNumber) return false;
  const seen = new Uint8Array(maxNumber + 1);
  for (const n of order) {
    if (!Number.isInteger(n) || n < 1 || n > maxNumber || seen[n]) return false;
    seen[n] = 1;
  }
  return true;
}
