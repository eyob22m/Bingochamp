import type { RegisteredPlayer } from "../players/PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";

export function buildPlayerTemplateVars(
  player: RegisteredPlayer,
  wallet?: WalletStore
): Record<string, string> {
  const balance = wallet?.getBalance(player.playerId) ?? 0;
  const pending = wallet?.getSnapshot(player.playerId).pendingDeposits.length ?? 0;
  const pendingDeposits = pending > 0 ? `\nPending deposits: ${pending}` : "";

  return {
    username: player.username ? `@${player.username}` : player.firstName,
    phone: player.phone,
    balance: String(balance),
    player_name: player.firstName,
    amount: "0",
    jackpot: "0",
    rank: "—",
    game_status: "—",
    firstName: player.firstName,
    playerName: player.firstName,
    pendingDeposits,
    registered: "yes",
    channel: "Telegram",
  };
}
