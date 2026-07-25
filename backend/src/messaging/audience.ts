import type { RegisteredPlayer } from "../players/PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { AudienceSegment } from "./types.js";

export function resolveAudiencePlayerIds(
  players: RegisteredPlayer[],
  segment: AudienceSegment,
  wallet?: WalletStore
): string[] {
  const humanPlayers = players.filter((p) => !p.isBot);
  const now = Date.now();
  const day = 86_400_000;

  switch (segment) {
    case "has_balance":
      if (!wallet) return humanPlayers.map((p) => p.playerId);
      return humanPlayers.filter((p) => wallet.getBalance(p.playerId) > 0).map((p) => p.playerId);
    case "active_30d": {
      if (!wallet) return humanPlayers.map((p) => p.playerId);
      const activeIds = new Set(
        wallet
          .listPlayers()
          .filter((p) => p.lastActivity >= now - 30 * day)
          .map((p) => p.playerId)
      );
      return humanPlayers.filter((p) => activeIds.has(p.playerId)).map((p) => p.playerId);
    }
    case "registered_7d":
      return humanPlayers.filter((p) => p.registeredAt >= now - 7 * day).map((p) => p.playerId);
    case "all":
    default:
      return humanPlayers.map((p) => p.playerId);
  }
}

export function audienceSizeForSegment(
  players: RegisteredPlayer[],
  segment: AudienceSegment,
  wallet?: WalletStore
): number {
  return resolveAudiencePlayerIds(players, segment, wallet).length;
}
