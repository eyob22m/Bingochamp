import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLobbyBillKey,
  decideLobbyBillingIdempotency,
  maxCardsReachedMessage,
} from "./lobbyBilling.js";

describe("buildLobbyBillKey", () => {
  it("encodes room, round, player, transition, and delta", () => {
    assert.equal(
      buildLobbyBillKey({
        roomId: "room-a",
        roundNumber: 3,
        playerId: "tg_1",
        oldPaid: 0,
        newCardCount: 1,
        delta: 10,
      }),
      "lobby:room-a:r3:tg_1:0->1:10",
    );
  });
});

describe("maxCardsReachedMessage", () => {
  it("includes the cap", () => {
    assert.match(maxCardsReachedMessage(4), /4/);
  });
});

describe("decideLobbyBillingIdempotency", () => {
  it("proceeds when no prior record", () => {
    assert.equal(
      decideLobbyBillingIdempotency({
        prior: null,
        currentPaid: 0,
        oldPaid: 0,
        newCardCount: 1,
        currentBalance: 100,
      }),
      "proceed",
    );
  });

  it("already-complete when paid count matches target", () => {
    assert.equal(
      decideLobbyBillingIdempotency({
        prior: { balanceAfter: 90 },
        currentPaid: 1,
        oldPaid: 0,
        newCardCount: 1,
        currentBalance: 90,
      }),
      "already-complete",
    );
  });

  it("crash-recover when money moved but paid count stuck", () => {
    assert.equal(
      decideLobbyBillingIdempotency({
        prior: { balanceAfter: 90 },
        currentPaid: 0,
        oldPaid: 0,
        newCardCount: 1,
        currentBalance: 90,
      }),
      "crash-recover",
    );
  });

  it("stale-reapply after select→deselect→select (balance restored)", () => {
    assert.equal(
      decideLobbyBillingIdempotency({
        prior: { balanceAfter: 90 },
        currentPaid: 0,
        oldPaid: 0,
        newCardCount: 1,
        currentBalance: 100,
      }),
      "stale-reapply",
    );
  });

  it("legacy already-complete when stale recovery flag is off", () => {
    assert.equal(
      decideLobbyBillingIdempotency({
        prior: { balanceAfter: 90 },
        currentPaid: 0,
        oldPaid: 0,
        newCardCount: 1,
        currentBalance: 100,
        staleKeyRecoveryEnabled: false,
      }),
      "already-complete",
    );
  });
});
