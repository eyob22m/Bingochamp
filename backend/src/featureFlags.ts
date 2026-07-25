/**
 * Platform feature flags — kill-switches for optional / risky behaviors.
 * Defaults are safe production values (features ON unless explicitly disabled).
 */

export const FEATURE_FLAG_KEYS = [
  "maintenanceAllowlist",
  "optimisticWalletDebit",
  "lobbyBillingStaleKeyRecovery",
] as const;

export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];

export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  /** When off, maintenance mode blocks everyone (allowlist ignored). */
  maintenanceAllowlist: true,
  /** When off, player app waits for wallet:updated instead of local debit UX. */
  optimisticWalletDebit: true,
  /** When off, stale lobby bill keys no-op (legacy); leave on in production. */
  lobbyBillingStaleKeyRecovery: true,
};

export const FEATURE_FLAG_META: Record<
  FeatureFlagKey,
  { label: string; description: string }
> = {
  maintenanceAllowlist: {
    label: "Maintenance allowlist",
    description: "Let listed players join while maintenance mode is on.",
  },
  optimisticWalletDebit: {
    label: "Optimistic wallet debit",
    description: "Instant local balance change when selecting lobby cards.",
  },
  lobbyBillingStaleKeyRecovery: {
    label: "Lobby billing stale-key recovery",
    description: "Re-charge after select→deselect→select (prevents free cards).",
  },
};

export function normalizeFeatureFlags(raw: unknown): FeatureFlags {
  const out: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  for (const key of FEATURE_FLAG_KEYS) {
    if (typeof obj[key] === "boolean") out[key] = obj[key];
  }
  return out;
}

export function isFeatureEnabled(
  flags: Partial<FeatureFlags> | null | undefined,
  key: FeatureFlagKey,
): boolean {
  if (!flags || typeof flags[key] !== "boolean") return DEFAULT_FEATURE_FLAGS[key];
  return flags[key]!;
}
