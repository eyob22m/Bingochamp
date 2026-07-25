import type { SavedAudienceSegment } from "./types";

const STORAGE_KEY = "bc-saved-audience-segments";

export function loadSavedSegments(): SavedAudienceSegment[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SavedAudienceSegment[];
  } catch {
    return [];
  }
}

export function saveSavedSegments(segments: SavedAudienceSegment[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(segments));
}

export function upsertSavedSegment(segment: SavedAudienceSegment): SavedAudienceSegment[] {
  const all = loadSavedSegments();
  const idx = all.findIndex((s) => s.id === segment.id);
  if (idx >= 0) all[idx] = segment;
  else all.push(segment);
  saveSavedSegments(all);
  return all;
}

export function deleteSavedSegment(id: string): SavedAudienceSegment[] {
  const next = loadSavedSegments().filter((s) => s.id !== id);
  saveSavedSegments(next);
  return next;
}
