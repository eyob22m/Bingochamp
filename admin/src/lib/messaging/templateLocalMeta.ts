export interface TemplateVersionSnapshot {
  title: string;
  titleEn: string;
  titleAm: string;
  bodyEn: string;
  bodyAm: string;
  placeholders: string[];
}

export interface TemplateVersionEntry {
  id: string;
  templateId: string;
  version: number;
  snapshot: TemplateVersionSnapshot;
  savedAt: number;
  note?: string;
}

const FAVORITES_KEY = "bc-template-favorites";
const TAGS_KEY = "bc-template-tags";
const VERSIONS_KEY = "bc-template-versions";
const USAGE_KEY = "bc-template-usage";

export function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveFavorites(ids: Set<string>): void {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify([...ids]));
}

export function toggleFavorite(id: string): boolean {
  const fav = loadFavorites();
  if (fav.has(id)) fav.delete(id);
  else fav.add(id);
  saveFavorites(fav);
  return fav.has(id);
}

export function loadTags(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(TAGS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

export function setTemplateTags(templateId: string, tags: string[]): void {
  const all = loadTags();
  if (tags.length) all[templateId] = tags;
  else delete all[templateId];
  localStorage.setItem(TAGS_KEY, JSON.stringify(all));
}

export function loadVersionHistory(templateId: string): TemplateVersionEntry[] {
  try {
    const raw = localStorage.getItem(VERSIONS_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, TemplateVersionEntry[]>) : {};
    return all[templateId] ?? [];
  } catch {
    return [];
  }
}

export function recordVersion(templateId: string, snapshot: TemplateVersionSnapshot, note?: string): TemplateVersionEntry[] {
  const raw = localStorage.getItem(VERSIONS_KEY);
  const all = raw ? (JSON.parse(raw) as Record<string, TemplateVersionEntry[]>) : {};
  const prev = all[templateId] ?? [];
  const entry: TemplateVersionEntry = {
    id: `ver_${Date.now()}`,
    templateId,
    version: prev.length + 1,
    snapshot,
    savedAt: Date.now(),
    note,
  };
  all[templateId] = [...prev.slice(-19), entry];
  localStorage.setItem(VERSIONS_KEY, JSON.stringify(all));
  return all[templateId];
}

export function incrementTemplateUsage(templateId: string): void {
  const raw = localStorage.getItem(USAGE_KEY);
  const all = raw ? (JSON.parse(raw) as Record<string, number>) : {};
  all[templateId] = (all[templateId] ?? 0) + 1;
  localStorage.setItem(USAGE_KEY, JSON.stringify(all));
}

export function loadLocalUsage(): Record<string, number> {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}
