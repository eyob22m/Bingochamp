import { BingoEngine } from "../src/BingoEngine.js";
import { buildDefaultPlatformSettings } from "../src/settings/defaultPlatformSettings.js";
import type { GameSnapshot } from "../src/types.js";

type BenchResult = {
  players: number;
  joinMs: number;
  pickMs: number;
  lockAndDealMs: number;
  liveFirstCallMs: number;
  claimMs: number;
  heapUsedMb: number;
  snapshotBytes: number;
  playerCount: number;
};

function ms(start: bigint): number {
  return Number((Number(process.hrtime.bigint() - start) / 1e6).toFixed(2));
}

function snapshotBytes(snapshot: GameSnapshot): number {
  return Buffer.byteLength(JSON.stringify(snapshot), "utf8");
}

function makeEngine(maxPlayers: number): BingoEngine {
  const settings = buildDefaultPlatformSettings();
  const engine = new BingoEngine();
  engine.setSettingsProvider(() => ({
    defaultRoomConfig: {
      ...settings.defaultRoomConfig,
      minPlayers: 1,
      maxPlayers: maxPlayers + 10,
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

async function bench(players: number): Promise<BenchResult> {
  const roomId = `load-${players}-${Date.now()}`;
  const engine = makeEngine(players);
  engine.createRoom(roomId);

  let t = process.hrtime.bigint();
  for (let i = 0; i < players; i += 1) {
    engine.joinRoom(roomId, `load_${players}_${i}`, `Load ${i}`);
  }
  const joinMs = ms(t);

  t = process.hrtime.bigint();
  for (let i = 0; i < players; i += 1) {
    const playerId = `load_${players}_${i}`;
    engine.setLuckyNumbers(roomId, playerId, [i + 1], { emitPhase: false });
    engine.setPlayerPaidCardCount(roomId, playerId, 1);
  }
  const pickMs = ms(t);

  t = process.hrtime.bigint();
  const locked = engine.adminForcePhase(roomId, "locked");
  const lockAndDealMs = ms(t);

  t = process.hrtime.bigint();
  engine.adminForcePhase(roomId, "live");
  const liveFirstCallMs = ms(t);

  t = process.hrtime.bigint();
  engine.claimBingo(roomId, `load_${players}_0`);
  const claimMs = ms(t);

  const heapUsedMb = Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2));
  engine.stopRoom(roomId);
  return {
    players,
    joinMs,
    pickMs,
    lockAndDealMs,
    liveFirstCallMs,
    claimMs,
    heapUsedMb,
    snapshotBytes: snapshotBytes(locked),
    playerCount: locked.playerCount,
  };
}

const targets = (process.argv.slice(2).length ? process.argv.slice(2) : ["1000", "5000", "10000"])
  .map((n) => Number(n))
  .filter((n) => Number.isInteger(n) && n > 0);

for (const target of targets) {
  const result = await bench(target);
  console.log(JSON.stringify(result));
}

process.exit(0);
