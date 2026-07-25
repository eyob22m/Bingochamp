import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isMaintenanceBypassAllowed,
  normalizeMaintenanceAllowEntry,
  normalizeMaintenanceAllowlist,
  playerMatchesMaintenanceAllowlist,
} from "./maintenance.js";

describe("normalizeMaintenanceAllowEntry", () => {
  it("trims, strips @, and lowercases", () => {
    assert.equal(normalizeMaintenanceAllowEntry("  @Alice  "), "alice");
  });
});

describe("normalizeMaintenanceAllowlist", () => {
  it("dedupes case-insensitively and drops empties", () => {
    assert.deepEqual(normalizeMaintenanceAllowlist([" tg_1 ", "@TG_1", "", "Bob"]), [
      "tg_1",
      "Bob",
    ]);
  });

  it("returns [] for non-arrays", () => {
    assert.deepEqual(normalizeMaintenanceAllowlist(null), []);
    assert.deepEqual(normalizeMaintenanceAllowlist("x"), []);
  });
});

describe("playerMatchesMaintenanceAllowlist", () => {
  it("matches telegram id with or without tg_ prefix", () => {
    assert.equal(
      playerMatchesMaintenanceAllowlist({
        playerId: "tg_8921832268",
        allowlist: ["8921832268"],
      }),
      true,
    );
    assert.equal(
      playerMatchesMaintenanceAllowlist({
        playerId: "tg_8921832268",
        allowlist: ["tg_8921832268"],
      }),
      true,
    );
  });

  it("matches username and display name", () => {
    assert.equal(
      playerMatchesMaintenanceAllowlist({
        playerId: "tg_1",
        username: "Wanos",
        allowlist: ["@wanos"],
      }),
      true,
    );
    assert.equal(
      playerMatchesMaintenanceAllowlist({
        playerId: "tg_1",
        firstName: "Abebe",
        lastName: "Kebede",
        allowlist: ["abebe kebede"],
      }),
      true,
    );
  });

  it("matches phone last-9 digits", () => {
    assert.equal(
      playerMatchesMaintenanceAllowlist({
        playerId: "tg_1",
        phone: "+251911223344",
        allowlist: ["911223344"],
      }),
      true,
    );
  });

  it("returns false when empty allowlist", () => {
    assert.equal(
      playerMatchesMaintenanceAllowlist({ playerId: "tg_1", allowlist: [] }),
      false,
    );
  });
});

describe("isMaintenanceBypassAllowed", () => {
  it("allows everyone when maintenance is off", () => {
    assert.equal(
      isMaintenanceBypassAllowed(
        { maintenanceMode: false, maintenanceAllowlist: [] },
        { playerId: "tg_1" },
      ),
      true,
    );
  });

  it("requires allowlist match when maintenance is on", () => {
    assert.equal(
      isMaintenanceBypassAllowed(
        { maintenanceMode: true, maintenanceAllowlist: ["tg_ok"], featureFlags: { maintenanceAllowlist: true, optimisticWalletDebit: true, lobbyBillingStaleKeyRecovery: true } },
        { playerId: "tg_other" },
      ),
      false,
    );
    assert.equal(
      isMaintenanceBypassAllowed(
        { maintenanceMode: true, maintenanceAllowlist: ["tg_ok"], featureFlags: { maintenanceAllowlist: true, optimisticWalletDebit: true, lobbyBillingStaleKeyRecovery: true } },
        { playerId: "tg_ok" },
      ),
      true,
    );
  });

  it("blocks everyone when allowlist feature flag is off", () => {
    assert.equal(
      isMaintenanceBypassAllowed(
        {
          maintenanceMode: true,
          maintenanceAllowlist: ["tg_ok"],
          featureFlags: {
            maintenanceAllowlist: false,
            optimisticWalletDebit: true,
            lobbyBillingStaleKeyRecovery: true,
          },
        },
        { playerId: "tg_ok" },
      ),
      false,
    );
  });
});
