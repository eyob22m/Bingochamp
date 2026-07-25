import type { PlatformSettings } from "../admin/types.js";
import { SettingsMissingError, SettingsValidationError } from "./errors.js";
import { SettingsDb } from "./SettingsDb.js";
import { normalizePaymentVerificationSettings } from "../payments/verification-engine/types.js";
import {
  SETTINGS_TOP_LEVEL_KEYS,
  type SettingsTopLevelKey,
  getAtPath,
  parseCliValue,
  setAtPath,
  validatePlatformSettings,
  validateTopLevelSection,
} from "./schema.js";
import { buildDefaultPlatformSettings } from "./defaultPlatformSettings.js";
import { normalizeJackpotConfig } from "../jackpot/types.js";
import { normalizeVoiceCalloutsSettings } from "../voiceCallouts.js";
import { defaultMiniAppContent, normalizeMiniAppContent } from "../miniAppContent/normalize.js";
import { normalizeMaintenanceAllowlist } from "../maintenance.js";
import { normalizeFeatureFlags } from "../featureFlags.js";


export interface SettingsChange {
  id: number;
  settingKey: string;
  path: string;
  oldValue: unknown;
  newValue: unknown;
  actor: string;
  source: string;
  createdAt: number;
}

type SettingsErrorReporter = (message: string) => void;

function normalizePayoutRules(
  rules: PlatformSettings["payoutRules"]
): PlatformSettings["payoutRules"] {
  return {
    ...rules,
    depositsEnabled: rules.depositsEnabled !== false,
    withdrawalsEnabled: rules.withdrawalsEnabled !== false,
    minDepositToUnlock:
      typeof rules.minDepositToUnlock === "number" && Number.isFinite(rules.minDepositToUnlock)
        ? Math.max(0, Math.round(rules.minDepositToUnlock))
        : 100,
    autoPayoutEnabled: false,
    autoPayoutMaxEtb: 0,
  };
}

export class SettingsService {
  private readonly db: SettingsDb;
  private errorReporter?: SettingsErrorReporter;

  constructor(dataDir: string) {
    this.db = new SettingsDb(dataDir);
  }

  setErrorReporter(reporter: SettingsErrorReporter | undefined): void {
    this.errorReporter = reporter;
  }

  reportError(message: string): void {
    this.errorReporter?.(message);
  }

  /** Seed production defaults on first boot when no settings exist yet. */
  seedDefaultsIfEmpty(): number {
    if (this.db.countSettings() > 0) return 0;
    const defaults = buildDefaultPlatformSettings();
    for (const key of SETTINGS_TOP_LEVEL_KEYS) {
      this.db.upsert(key, defaults[key], "bootstrap");
    }
    return SETTINGS_TOP_LEVEL_KEYS.length;
  }

  /** Fill any newly added top-level keys with defaults (safe for existing DBs). */
  seedMissingDefaults(): number {
    const defaults = buildDefaultPlatformSettings();
    let seeded = 0;
    for (const key of SETTINGS_TOP_LEVEL_KEYS) {
      if (this.db.get(key) !== undefined) continue;
      validateTopLevelSection(key, defaults[key]);
      this.db.upsert(key, defaults[key], "bootstrap_missing");
      seeded += 1;
    }
    return seeded;
  }


  /** One-time import from legacy admin-store.json — not used as runtime defaults. */
  migrateLegacyIfEmpty(legacy: Partial<PlatformSettings> | undefined): number {
    if (this.db.countSettings() > 0 || !legacy) return 0;
    let imported = 0;
    for (const key of SETTINGS_TOP_LEVEL_KEYS) {
      const value = legacy[key];
      if (value === undefined) continue;
      const section =
        key === "paymentVerification" ? normalizePaymentVerificationSettings(value) : value;
      validateTopLevelSection(key, section);
      this.db.upsert(key, section, "legacy_migration");
      imported += 1;
    }
    return imported;
  }

  getMissingKeys(): SettingsTopLevelKey[] {
    return SETTINGS_TOP_LEVEL_KEYS.filter((key) => this.db.get(key) === undefined);
  }

  assertComplete(): PlatformSettings {
    const missing = this.getMissingKeys();
    if (missing.length > 0) {
      const err = new SettingsMissingError(missing);
      this.reportError(err.message);
      throw err;
    }
    return this.assemble();
  }

  getSettings(): PlatformSettings {
    return this.assertComplete();
  }

  tryGetSettings(): PlatformSettings | null {
    const missing = this.getMissingKeys();
    if (missing.length > 0) return null;
    return this.assemble();
  }

  private assemble(): PlatformSettings {
    const partial: Record<string, unknown> = {};
    for (const key of SETTINGS_TOP_LEVEL_KEYS) {
      const value = this.db.get(key);
      if (value === undefined) {
        throw new SettingsMissingError([key]);
      }
      partial[key] = value;
    }
    const settings = partial as unknown as PlatformSettings;
    const defaults = buildDefaultPlatformSettings();
    settings.platform = { ...defaults.platform, ...settings.platform };
    settings.payoutRules = normalizePayoutRules({ ...defaults.payoutRules, ...settings.payoutRules });
    settings.paymentVerification = normalizePaymentVerificationSettings(settings.paymentVerification);
    const smsGatewayConfigured = Boolean(process.env.SMS_GATEWAY_SECRET?.trim());
    if (smsGatewayConfigured) {
      if (!settings.paymentVerification.enabled) {
        settings.paymentVerification.enabled = true;
      }
      if (!settings.paymentVerification.autoApproveEnabled) {
        settings.paymentVerification.autoApproveEnabled = true;
      }
    }
    settings.voiceCallouts = normalizeVoiceCalloutsSettings(settings.voiceCallouts);
    settings.miniAppContent = normalizeMiniAppContent(settings.miniAppContent ?? defaultMiniAppContent());
    settings.jackpot = normalizeJackpotConfig(settings.jackpot);
    settings.maintenanceAllowlist = normalizeMaintenanceAllowlist(settings.maintenanceAllowlist);
    settings.featureFlags = normalizeFeatureFlags(settings.featureFlags);
    validatePlatformSettings(settings);
    return settings;
  }

  getPath(path: string): unknown {
    const top = path.split(".")[0] as SettingsTopLevelKey;
    if (!SETTINGS_TOP_LEVEL_KEYS.includes(top)) {
      throw new SettingsValidationError(`Unknown settings path: ${path}`);
    }
    const section = this.db.get(top);
    if (section === undefined) {
      const err = new SettingsMissingError([top]);
      this.reportError(err.message);
      throw err;
    }
    if (!path.includes(".")) return section;
    const value = getAtPath(section, path.slice(top.length + 1));
    if (value === undefined) {
      throw new SettingsValidationError(`Path not found: ${path}`);
    }
    return value;
  }

  setPath(path: string, rawValue: string, actor: string, source: "admin" | "telegram"): PlatformSettings {
    const parts = path.split(".").filter(Boolean);
    if (parts.length === 0) throw new SettingsValidationError("Path required");
    const top = parts[0] as SettingsTopLevelKey;
    if (!SETTINGS_TOP_LEVEL_KEYS.includes(top)) {
      throw new SettingsValidationError(`Unknown settings key: ${top}`);
    }

    const parsed = parseCliValue(rawValue);
    const existing = this.db.get(top);

    let nextSection: unknown;
    if (parts.length === 1) {
      nextSection = parsed;
    } else {
      if (existing === undefined) {
        const err = new SettingsMissingError([top]);
        this.reportError(err.message);
        throw err;
      }
      if (typeof existing !== "object" || existing === null || Array.isArray(existing)) {
        throw new SettingsValidationError(`${top} is not an object`);
      }
      const clone = structuredClone(existing) as Record<string, unknown>;
      setAtPath(clone, parts.slice(1).join("."), parsed);
      nextSection = clone;
    }

    validateTopLevelSection(top, nextSection);
    const oldJson = existing === undefined ? null : JSON.stringify(existing);
    const newJson = JSON.stringify(nextSection);
    this.db.upsert(top, nextSection, actor);
    this.db.appendChangelog({
      setting_key: top,
      path,
      old_value_json: oldJson,
      new_value_json: newJson,
      actor,
      source,
      created_at: Date.now(),
    });
    return this.assertComplete();
  }

  setPatch(patch: Partial<PlatformSettings>, actor: string, source: "admin"): PlatformSettings {
    const current = this.tryGetSettings();
    if (!current) {
      const err = new SettingsMissingError(this.getMissingKeys());
      this.reportError(err.message);
      throw err;
    }

    const merged: PlatformSettings = {
      ...current,
      ...patch,
      defaultRoomConfig: patch.defaultRoomConfig
        ? { ...current.defaultRoomConfig, ...patch.defaultRoomConfig }
        : current.defaultRoomConfig,
      gameTimers: patch.gameTimers ? { ...current.gameTimers, ...patch.gameTimers } : current.gameTimers,
      payoutRules: normalizePayoutRules(
        patch.payoutRules ? { ...current.payoutRules, ...patch.payoutRules } : current.payoutRules
      ),
      platform: patch.platform ? { ...current.platform, ...patch.platform } : current.platform,
      notifications: patch.notifications
        ? { ...current.notifications, ...patch.notifications }
        : current.notifications,
      emailNotifications: patch.emailNotifications
        ? { ...current.emailNotifications, ...patch.emailNotifications }
        : current.emailNotifications,
      paymentVerification: patch.paymentVerification
        ? normalizePaymentVerificationSettings({
            ...current.paymentVerification,
            ...patch.paymentVerification,
          })
        : current.paymentVerification,
      headerAds: patch.headerAds ? { ...current.headerAds, ...patch.headerAds } : current.headerAds,
      jackpot: patch.jackpot ? { ...current.jackpot, ...patch.jackpot } : current.jackpot,
      leaderboardRewards: patch.leaderboardRewards
        ? { ...current.leaderboardRewards, ...patch.leaderboardRewards }
        : current.leaderboardRewards,
      winPatterns: patch.winPatterns ? { ...current.winPatterns, ...patch.winPatterns } : current.winPatterns,
      voiceCallouts: patch.voiceCallouts
        ? normalizeVoiceCalloutsSettings({
            ...current.voiceCallouts,
            ...patch.voiceCallouts,
            voices: patch.voiceCallouts.voices ?? current.voiceCallouts.voices,
            male: { ...current.voiceCallouts.male, ...patch.voiceCallouts.male },
            female: { ...current.voiceCallouts.female, ...patch.voiceCallouts.female },
          })
        : current.voiceCallouts,
      miniAppContent: patch.miniAppContent
        ? normalizeMiniAppContent({
            updatedAt: Date.now(),
            rulesEnabled:
              patch.miniAppContent.rulesEnabled ?? current.miniAppContent?.rulesEnabled ?? true,
            overrides: {
              ...current.miniAppContent?.overrides,
              ...patch.miniAppContent.overrides,
            },
          })
        : current.miniAppContent ?? defaultMiniAppContent(),
      paymentAccounts: patch.paymentAccounts ?? current.paymentAccounts,
      maintenanceAllowlist:
        patch.maintenanceAllowlist !== undefined
          ? normalizeMaintenanceAllowlist(patch.maintenanceAllowlist)
          : normalizeMaintenanceAllowlist(current.maintenanceAllowlist),
      featureFlags: normalizeFeatureFlags(
        patch.featureFlags
          ? { ...current.featureFlags, ...patch.featureFlags }
          : current.featureFlags,
      ),
    };

    validatePlatformSettings(merged);

    for (const key of SETTINGS_TOP_LEVEL_KEYS) {
      const next = merged[key];
      const prev = this.db.get(key);
      const prevJson = prev === undefined ? null : JSON.stringify(prev);
      const nextJson = JSON.stringify(next);
      if (prevJson === nextJson) continue;
      this.db.upsert(key, next, actor);
      this.db.appendChangelog({
        setting_key: key,
        path: key,
        old_value_json: prevJson,
        new_value_json: nextJson,
        actor,
        source,
        created_at: Date.now(),
      });
    }

    return merged;
  }

  listChangelog(limit = 100, offset = 0): SettingsChange[] {
    return this.db.listChangelog(limit, offset).map((row) => ({
      id: row.id,
      settingKey: row.setting_key,
      path: row.path,
      oldValue: row.old_value_json ? (JSON.parse(row.old_value_json) as unknown) : null,
      newValue: JSON.parse(row.new_value_json) as unknown,
      actor: row.actor,
      source: row.source,
      createdAt: row.created_at,
    }));
  }

  changelogCount(): number {
    return this.db.countChangelog();
  }
}
