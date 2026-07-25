/** Pure lobby card billing helpers — unit-tested without socket/engine wiring. */

export function maxCardsReachedMessage(maxCards: number): string {
  return `Maximum cards reached (${maxCards}). Deselect a card to pick another.`;
}

export function buildLobbyBillKey(params: {
  roomId: string;
  roundNumber: number;
  playerId: string;
  oldPaid: number;
  newCardCount: number;
  delta: number;
}): string {
  const { roomId, roundNumber, playerId, oldPaid, newCardCount, delta } = params;
  return `lobby:${roomId}:r${roundNumber}:${playerId}:${oldPaid}->${newCardCount}:${delta}`;
}

export type LobbyIdempotencyAction =
  | "proceed"
  | "already-complete"
  | "crash-recover"
  | "stale-reapply";

/**
 * Decide how to treat an existing idempotency record for a lobby bill key.
 * - already-complete: client retry after success
 * - crash-recover: money moved but paidCardCount never advanced
 * - stale-reapply: select→deselect→select; refund restored balance — charge again
 */
export function decideLobbyBillingIdempotency(params: {
  prior: { balanceAfter: number } | null | undefined;
  currentPaid: number;
  oldPaid: number;
  newCardCount: number;
  currentBalance: number;
  staleKeyRecoveryEnabled?: boolean;
}): LobbyIdempotencyAction {
  if (!params.prior) return "proceed";

  if (params.currentPaid === params.newCardCount) return "already-complete";

  if (
    params.currentPaid === params.oldPaid &&
    Math.abs(params.currentBalance - params.prior.balanceAfter) < 0.01
  ) {
    return "crash-recover";
  }

  if (params.staleKeyRecoveryEnabled === false) {
    // Legacy: treat as done (can skip debit — leave flag ON in production).
    return "already-complete";
  }

  return "stale-reapply";
}
