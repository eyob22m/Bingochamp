import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { SettingsService } from "../settings/SettingsService.js";
import { readLegacyAdminStoreSettings } from "../settings/SettingsDb.js";
import type { PlatformSettings } from "../admin/types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");

let settingsServiceSingleton: SettingsService | null = null;

export function initSettingsService(): SettingsService {
  if (settingsServiceSingleton) return settingsServiceSingleton;
  const service = new SettingsService(DATA_DIR);
  const legacy = readLegacyAdminStoreSettings(DATA_DIR) as Partial<PlatformSettings> | undefined;
  service.migrateLegacyIfEmpty(legacy);
  const seeded = service.seedDefaultsIfEmpty();
  if (seeded > 0) {
    console.log(`[settings] Seeded ${seeded} default settings for first boot`);
  }
  const missingSeeded = service.seedMissingDefaults();
  if (missingSeeded > 0) {
    console.log(`[settings] Seeded ${missingSeeded} newly added settings`);
  }

  settingsServiceSingleton = service;
  return service;
}

export function getSettingsService(): SettingsService {
  if (!settingsServiceSingleton) return initSettingsService();
  return settingsServiceSingleton;
}
