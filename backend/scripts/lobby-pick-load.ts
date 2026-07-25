/**
 * Concurrent lobby pick stress test (engine-level).
 * Usage: npx tsx scripts/lobby-pick-load.ts [players=500] [board=600]
 */
import { BingoEngine } from "../src/BingoEngine.js";
import { buildDefaultPlatformSettings } from "../src/settings/defaultPlatformSettings.js";

function makeEngine(maxPlayers: number): BingoEngine {
  const settings = buildDefaultPlatformSettings();
  const engine = new BingoEngine();
  engine.setSettingsProvider(() => ({
    defaultRoomConfig: {
      ...settings.defaultRoomConfig,
      minPlayers: 1,
      maxPlayers,
      lobbySeconds: 3_600,
      lockSeconds: 3_600,
      endedResetSeconds: 3_600,
    },
    gameTimers: { callIntervalMs: 3_600_000, tickIntervalMs: 3_600_000 },
    maxCardsPerPlayer: settings.platform.maxCardsPerPlayer,
    winPatterns: settings.winPatterns,
  }));
  engine.setWalletHooks({ getBalance: () => 1_000_000 });
  return engine;
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

async function main() {
  const players = Number(process.argv[2] ?? 500);
  const board = Number(process.argv[3] ?? Math.max(players, 600));
  const roomId = `pick-load-${Date.now()}`;
  const engine = makeEngine(board);
  engine.createRoom(roomId);

  const tJoin = process.hrtime.bigint();
  for (let i = 0; i < players; i += 1) {
    engine.joinRoom(roomId, `p_${i}`, `Player ${i}`);
  }
  const joinMs = Number(process.hrtime.bigint() - tJoin) / 1e6;

  // Wave 1: each player claims a unique number (no conflicts).
  const tPick = process.hrtime.bigint();
  let okUnique = 0;
  for (let i = 0; i < players; i += 1) {
    const n = (i % board) + 1;
    const result = engine.setLuckyNumbers(roomId, `p_${i}`, [n], { emitPhase: false });
    if (result.ok) {
      engine.setPlayerPaidCardCount(roomId, `p_${i}`, 1);
      okUnique += 1;
    }
  }
  const uniquePickMs = Number(process.hrtime.bigint() - tPick) / 1e6;

  // Wave 2: rapid replace — each player flips to next number (atomic full replace).
  const tReplace = process.hrtime.bigint();
  let okReplace = 0;
  for (let i = 0; i < players; i += 1) {
    const n = ((i + 17) % board) + 1;
    const result = engine.setLuckyNumbers(roomId, `p_${i}`, [n], { emitPhase: false });
    if (result.ok) {
      engine.setPlayerPaidCardCount(roomId, `p_${i}`, 1);
      okReplace += 1;
    }
  }
  const replaceMs = Number(process.hrtime.bigint() - tReplace) / 1e6;

  // Wave 3: conflict storm — many players fight for the same few numbers.
  const contested = [1, 2, 3, 4];
  const tConflict = process.hrtime.bigint();
  let conflictWins = 0;
  let conflictRejects = 0;
  for (let i = 0; i < players; i += 1) {
    // Clear prior seat ownership by emptying first (simulates deselect) then grab contested.
    engine.setLuckyNumbers(roomId, `p_${i}`, [], { emitPhase: false });
    engine.setPlayerPaidCardCount(roomId, `p_${i}`, 0);
  }
  for (let i = 0; i < players; i += 1) {
    const pick = contested[i % contested.length]!;
    const result = engine.setLuckyNumbers(roomId, `p_${i}`, [pick], { emitPhase: false });
    if (result.ok) {
      engine.setPlayerPaidCardCount(roomId, `p_${i}`, 1);
      conflictWins += 1;
    } else {
      conflictRejects += 1;
    }
  }
  const conflictMs = Number(process.hrtime.bigint() - tConflict) / 1e6;

  const snap = engine.getSnapshot(roomId);
  const taken = new Set(snap.takenNumbers);
  assert(taken.size === conflictWins, `taken (${taken.size}) must equal conflict winners (${conflictWins})`);
  assert(conflictWins === contested.length, `exactly ${contested.length} winners expected, got ${conflictWins}`);
  assert(conflictWins + conflictRejects === players, "every pick attempt must resolve");

  // Multi-card atomicity: player adds 4 cards without losing earlier picks.
  const hero = "p_0";
  engine.setLuckyNumbers(roomId, hero, [], { emitPhase: false });
  engine.setPlayerPaidCardCount(roomId, hero, 0);
  // Free a block of numbers for hero by clearing a few losers' empty seats already cleared.
  const freeBlock: number[] = [];
  for (let n = 10; n <= board && freeBlock.length < 4; n += 1) {
    if (!taken.has(n)) freeBlock.push(n);
  }
  // Clear winners briefly to free contested for this check if needed.
  if (freeBlock.length < 4) {
    for (const id of [`p_1`, `p_2`, `p_3`, `p_4`]) {
      engine.setLuckyNumbers(roomId, id, [], { emitPhase: false });
      engine.setPlayerPaidCardCount(roomId, id, 0);
    }
    freeBlock.length = 0;
    freeBlock.push(1, 2, 3, 4);
  }
  const multi = engine.setLuckyNumbers(roomId, hero, freeBlock, { emitPhase: false });
  assert(multi.ok, `multi-card pick failed: ${multi.message}`);
  engine.setPlayerPaidCardCount(roomId, hero, freeBlock.length);
  const heroNums = engine.getPlayerLuckyNumbers(roomId, hero);
  assert(
    heroNums.length === freeBlock.length && freeBlock.every((n) => heroNums.includes(n)),
    "multi-card pick must be atomic full set"
  );

  // Wave 4: ownership uniqueness — no number owned by two players.
  const owners = new Map<number, string>();
  for (let i = 0; i < players; i += 1) {
    const id = `p_${i}`;
    for (const n of engine.getPlayerLuckyNumbers(roomId, id)) {
      assert(!owners.has(n), `number ${n} owned by both ${owners.get(n)} and ${id}`);
      owners.set(n, id);
    }
  }

  // Wave 5: rapid multi-tap simulation — 4 sequential full replaces must end on last set.
  const rapid = "p_rapid";
  engine.joinRoom(roomId, rapid, "Rapid");
  const sets = [
    [50, 51],
    [50, 51, 52],
    [51, 52, 53],
    [52, 53, 54, 55],
  ];
  for (const nums of sets) {
    // Free targets
    for (const n of nums) {
      const owner = owners.get(n);
      if (owner) {
        engine.setLuckyNumbers(roomId, owner, [], { emitPhase: false });
        engine.setPlayerPaidCardCount(roomId, owner, 0);
        owners.delete(n);
      }
    }
    const result = engine.setLuckyNumbers(roomId, rapid, nums, { emitPhase: false });
    assert(result.ok, `rapid replace failed: ${result.message}`);
    engine.setPlayerPaidCardCount(roomId, rapid, nums.length);
  }
  const rapidFinal = engine.getPlayerLuckyNumbers(roomId, rapid);
  assert(
    rapidFinal.length === 4 && sets[3]!.every((n) => rapidFinal.includes(n)),
    "rapid full-replace must keep last authoritative set"
  );

  const finalSnap = engine.getSnapshot(roomId);
  console.log(
    JSON.stringify({
      players,
      board,
      joinMs: Number(joinMs.toFixed(2)),
      uniquePickMs: Number(uniquePickMs.toFixed(2)),
      replaceMs: Number(replaceMs.toFixed(2)),
      conflictMs: Number(conflictMs.toFixed(2)),
      okUnique,
      okReplace,
      conflictWins,
      conflictRejects,
      takenCount: finalSnap.takenNumbers.length,
      playerCount: finalSnap.playerCount,
      heapUsedMb: Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)),
      snapshotBytes: Buffer.byteLength(JSON.stringify(finalSnap), "utf8"),
      ok: true,
    })
  );

  engine.stopRoom(roomId);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
