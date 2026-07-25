import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_FEATURE_FLAGS,
  isFeatureEnabled,
  normalizeFeatureFlags,
} from "./featureFlags.js";

describe("normalizeFeatureFlags", () => {
  it("fills defaults for missing / invalid input", () => {
    assert.deepEqual(normalizeFeatureFlags(undefined), DEFAULT_FEATURE_FLAGS);
    assert.deepEqual(normalizeFeatureFlags(null), DEFAULT_FEATURE_FLAGS);
    assert.deepEqual(normalizeFeatureFlags("x"), DEFAULT_FEATURE_FLAGS);
  });

  it("merges known boolean keys only", () => {
    const flags = normalizeFeatureFlags({
      optimisticWalletDebit: false,
      unknownFlag: true,
      maintenanceAllowlist: "yes",
    });
    assert.equal(flags.optimisticWalletDebit, false);
    assert.equal(flags.maintenanceAllowlist, true);
    assert.equal(flags.lobbyBillingStaleKeyRecovery, true);
    assert.equal("unknownFlag" in flags, false);
  });
});

describe("isFeatureEnabled", () => {
  it("falls back to defaults", () => {
    assert.equal(isFeatureEnabled(null, "optimisticWalletDebit"), true);
    assert.equal(
      isFeatureEnabled({ optimisticWalletDebit: false }, "optimisticWalletDebit"),
      false,
    );
  });
});
