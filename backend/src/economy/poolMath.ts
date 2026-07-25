/**
 * Canonical stake → rake → prize pool math.
 *
 * Example: 5 cards × 10 ETB, 30% rake
 *   totalStakes = 50
 *   totalRake   = 15
 *   prizePool   = 35
 */

export function roundEtb(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface PoolBreakdown {
  totalStakes: number;
  totalRake: number;
  prizePool: number;
  rakePercent: number;
}

/** prizePool = totalStakes − (totalStakes × rakePercent), both rounded to 0.01 ETB. */
export function computePool(totalStakes: number, rakePercent: number): PoolBreakdown {
  const stakes = roundEtb(Math.max(0, totalStakes));
  const pct = Math.min(1, Math.max(0, rakePercent));
  const totalRake = roundEtb(stakes * pct);
  const prizePool = roundEtb(stakes - totalRake);
  return { totalStakes: stakes, totalRake, prizePool, rakePercent: pct };
}

/** Split totalRake across stake weights so the parts sum exactly to totalRake. */
export function allocateRakeShares(
  stakeWeights: number[],
  totalRake: number
): number[] {
  const rake = roundEtb(totalRake);
  if (stakeWeights.length === 0) return [];
  const totalWeight = stakeWeights.reduce((s, w) => s + Math.max(0, w), 0);
  if (totalWeight <= 0 || rake <= 0) return stakeWeights.map(() => 0);

  const shares: number[] = [];
  let allocated = 0;
  for (let i = 0; i < stakeWeights.length; i += 1) {
    if (i === stakeWeights.length - 1) {
      shares.push(roundEtb(rake - allocated));
      break;
    }
    const share = roundEtb((Math.max(0, stakeWeights[i]) / totalWeight) * rake);
    shares.push(share);
    allocated = roundEtb(allocated + share);
  }
  return shares;
}

/** Split prizePool across winners so shares sum exactly to prizePool (remainder to first). */
export function allocatePrizeShares(prizePool: number, winnerCount: number): number[] {
  const pool = roundEtb(prizePool);
  const n = Math.max(0, Math.floor(winnerCount));
  if (n <= 0) return [];
  const base = Math.floor(pool / n);
  const remainder = roundEtb(pool - base * n);
  return Array.from({ length: n }, (_, i) => roundEtb(base + (i === 0 ? remainder : 0)));
}

/**
 * Split prize pool by winning-card counts (not equally per player).
 * Example: cards [2, 1], pool 300 → [200, 100].
 * Shares always sum exactly to prizePool (remainder on last winner).
 */
export function allocatePrizeSharesByCards(
  prizePool: number,
  winningCardCounts: number[]
): number[] {
  return allocateRakeShares(
    winningCardCounts.map((n) => Math.max(0, Math.floor(n))),
    prizePool
  );
}
