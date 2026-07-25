/**
 * Monte Carlo audit of createBingoCallOrder (CSPRNG Fisher–Yates).
 *
 * Usage:
 *   npx tsx scripts/audit-ball-draw.ts
 *   npx tsx scripts/audit-ball-draw.ts --rounds=1000000
 *
 * Writes JSON summary to scripts/audit-ball-draw-results.json
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BINGO_COLUMNS,
  bingoColumnIndex,
  createBingoCallOrder,
  isValidBingoCallOrder,
} from "../src/cryptoRandom.js";

const ROUNDS = (() => {
  const arg = process.argv.find((a) => a.startsWith("--rounds="));
  const n = arg ? Number(arg.slice("--rounds=".length)) : 1_000_000;
  if (!Number.isInteger(n) || n < 1) throw new Error("invalid --rounds");
  return n;
})();

const N = 75;
const COLS = 5;

function chiSquare(observed: number[], expectedEach: number): number {
  let sum = 0;
  for (const o of observed) {
    const d = o - expectedEach;
    sum += (d * d) / expectedEach;
  }
  return sum;
}

/** Approximate upper-tail p for chi-square via Wilson–Hilferty (df large OK). */
function chiSquarePValue(chi: number, df: number): number {
  if (df <= 0) return 1;
  const h = 1 - 2 / (9 * df);
  const z = (Math.cbrt(chi / df) - h) / Math.sqrt(2 / (9 * df));
  // 1 - Φ(z) with Abramowitz–Stegun erfc-ish approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.319381530 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? p : 1 - p;
}

const started = Date.now();

// position × number counts (row-major: pos * N + (num-1))
const posNum = new Float64Array(N * N);
// position × column
const posCol = new Float64Array(N * COLS);
// first-draw number histogram (position 0)
const firstBall = new Float64Array(N);
// overall column hits across all positions (should be ~equal * 15)
let invalidRounds = 0;
let duplicateBallEvents = 0;

for (let r = 0; r < ROUNDS; r++) {
  const order = createBingoCallOrder(N);
  if (!isValidBingoCallOrder(order, N)) {
    invalidRounds++;
    continue;
  }
  const seen = new Uint8Array(N + 1);
  for (let pos = 0; pos < N; pos++) {
    const ball = order[pos]!;
    if (seen[ball]) duplicateBallEvents++;
    seen[ball] = 1;
    posNum[pos * N + (ball - 1)]! += 1;
    posCol[pos * COLS + bingoColumnIndex(ball)]! += 1;
    if (pos === 0) firstBall[ball - 1]! += 1;
  }
}

const elapsedMs = Date.now() - started;
const expectedPosNum = ROUNDS / N;
const expectedPosCol = ROUNDS / COLS;
const expectedFirst = ROUNDS / N;

// Per-position number chi-square (df = 74)
const posNumChi: number[] = [];
const posNumP: number[] = [];
for (let pos = 0; pos < N; pos++) {
  const obs = Array.from({ length: N }, (_, i) => posNum[pos * N + i]!);
  const chi = chiSquare(obs, expectedPosNum);
  posNumChi.push(chi);
  posNumP.push(chiSquarePValue(chi, N - 1));
}

// Per-position column chi-square (df = 4)
const posColChi: number[] = [];
const posColP: number[] = [];
for (let pos = 0; pos < N; pos++) {
  const obs = Array.from({ length: COLS }, (_, i) => posCol[pos * COLS + i]!);
  const chi = chiSquare(obs, expectedPosCol);
  posColChi.push(chi);
  posColP.push(chiSquarePValue(chi, COLS - 1));
}

const firstChi = chiSquare(Array.from(firstBall), expectedFirst);
const firstP = chiSquarePValue(firstChi, N - 1);

const colTotals = Array.from({ length: COLS }, (_, c) => {
  let s = 0;
  for (let pos = 0; pos < N; pos++) s += posCol[pos * COLS + c]!;
  return s;
});
const expectedColTotal = (ROUNDS * N) / COLS;
const colTotalChi = chiSquare(colTotals, expectedColTotal);
const colTotalP = chiSquarePValue(colTotalChi, COLS - 1);

function extremes(counts: Float64Array, expected: number) {
  let min = Infinity;
  let max = -Infinity;
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 0; i < counts.length; i++) {
    const v = counts[i]!;
    if (v < min) {
      min = v;
      minIdx = i;
    }
    if (v > max) {
      max = v;
      maxIdx = i;
    }
  }
  return {
    min,
    max,
    minLabel: minIdx + 1,
    maxLabel: maxIdx + 1,
    minDeltaPct: ((min - expected) / expected) * 100,
    maxDeltaPct: ((max - expected) / expected) * 100,
  };
}

const firstExt = extremes(firstBall, expectedFirst);

// Sample positions 1, 10, 38, 75 (1-based) for reporting
const samplePositions = [0, 9, 37, 74];
const samplePosReports = samplePositions.map((pos) => {
  const nums = Array.from({ length: N }, (_, i) => posNum[pos * N + i]!);
  const cols = Array.from({ length: COLS }, (_, i) => posCol[pos * COLS + i]!);
  const numExt = extremes(Float64Array.from(nums), expectedPosNum);
  return {
    position: pos + 1,
    numberChiSquare: posNumChi[pos],
    numberPValue: posNumP[pos],
    columnCounts: Object.fromEntries(BINGO_COLUMNS.map((name, i) => [name, cols[i]])),
    columnChiSquare: posColChi[pos],
    columnPValue: posColP[pos],
    rarestNumber: numExt.minLabel,
    rarestCount: numExt.min,
    commonestNumber: numExt.maxLabel,
    commonestCount: numExt.max,
  };
});

const significantPosNum = posNumP.filter((p) => p < 0.001).length;
const significantPosCol = posColP.filter((p) => p < 0.001).length;

const passUniqueness = invalidRounds === 0 && duplicateBallEvents === 0;
const passFirstBall = firstP >= 0.001;
const passColumns = colTotalP >= 0.001;
const passPositions = significantPosNum <= 1 && significantPosCol <= 1; // allow rare false positives

const summary = {
  algorithm: "CSPRNG Fisher–Yates via node:crypto.randomInt (rejection sampling)",
  rounds: ROUNDS,
  balls: N,
  elapsedMs,
  roundsPerSec: Math.round(ROUNDS / (elapsedMs / 1000)),
  uniqueness: {
    invalidRounds,
    duplicateBallEvents,
    pass: passUniqueness,
  },
  firstBall: {
    expected: expectedFirst,
    chiSquare: firstChi,
    degreesOfFreedom: N - 1,
    pValue: firstP,
    ...firstExt,
    pass: passFirstBall,
  },
  columnTotals: {
    expectedPerColumn: expectedColTotal,
    counts: Object.fromEntries(BINGO_COLUMNS.map((name, i) => [name, colTotals[i]])),
    chiSquare: colTotalChi,
    degreesOfFreedom: COLS - 1,
    pValue: colTotalP,
    pass: passColumns,
  },
  perPosition: {
    numberChiMean: posNumChi.reduce((a, b) => a + b, 0) / N,
    columnChiMean: posColChi.reduce((a, b) => a + b, 0) / N,
    positionsWithNumberPBelow0_001: significantPosNum,
    positionsWithColumnPBelow0_001: significantPosCol,
    pass: passPositions,
  },
  samplePositions: samplePosReports,
  firstBallHistogram: Array.from(firstBall).map((count, i) => ({
    ball: i + 1,
    column: BINGO_COLUMNS[bingoColumnIndex(i + 1)],
    count,
    expected: expectedFirst,
    deltaPct: ((count - expectedFirst) / expectedFirst) * 100,
  })),
  columnByPosition: Array.from({ length: N }, (_, pos) => ({
    position: pos + 1,
    ...Object.fromEntries(
      BINGO_COLUMNS.map((name, i) => [name, posCol[pos * COLS + i]]),
    ),
  })),
  verdict: {
    pass: passUniqueness && passFirstBall && passColumns && passPositions,
    notes: [
      passUniqueness
        ? "Every round is a full permutation of 1..75 (each ball once)."
        : "FAILED uniqueness checks.",
      passFirstBall
        ? "First-draw number frequencies are consistent with uniform 1/75."
        : "FAILED first-draw uniformity (p < 0.001).",
      passColumns
        ? "Column (B/I/N/G/O) totals show no systematic bias."
        : "FAILED column uniformity.",
      passPositions
        ? "Per-position number/column tests show no systematic bias across draw slots."
        : "FAILED: too many positions with extreme chi-square p-values.",
    ],
  },
};

const outDir = dirname(fileURLToPath(import.meta.url));
const outPath = join(outDir, "audit-ball-draw-results.json");
writeFileSync(outPath, JSON.stringify(summary, null, 2));

console.log(JSON.stringify({
  rounds: summary.rounds,
  elapsedMs: summary.elapsedMs,
  uniqueness: summary.uniqueness,
  firstBall: {
    chiSquare: summary.firstBall.chiSquare,
    pValue: summary.firstBall.pValue,
    min: summary.firstBall.min,
    max: summary.firstBall.max,
    pass: summary.firstBall.pass,
  },
  columnTotals: summary.columnTotals,
  perPosition: summary.perPosition,
  verdict: summary.verdict,
  resultsFile: outPath,
}, null, 2));
