export interface MiniAppContentEntryOverride {
  en?: string;
  am?: string;
  icon?: string;
  /** Game contexts where this rules/content key is shown (rules keys only). */
  contexts?: import("../contentContext.js").ContentGameContext[];
}

export interface MiniAppContentConfig {
  updatedAt: number;
  rulesEnabled: boolean;
  overrides: Record<string, MiniAppContentEntryOverride>;
}

export interface PublicMiniAppContent {
  updatedAt: number;
  rulesEnabled: boolean;
  overrides: Record<string, MiniAppContentEntryOverride>;
}

export interface MiniAppContentCatalogGroup {
  id: string;
  label: string;
  keys: string[];
}
