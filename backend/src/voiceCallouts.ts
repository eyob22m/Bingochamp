import type {
  VoiceCalloutsSettings,
  VoiceGender,
  VoiceProfileSettings,
  VoiceSource,
  VoiceStylePreset,
} from "./admin/types.js";
import { canonicalHumanStem, humanVoiceStatus } from "./voice/humanVoicePack.js";

/** Presets are labels only — rate/pitch stay 0 so clips play at natural speed. */
export const STYLE_PRESETS: Record<
  Exclude<VoiceStylePreset, "custom">,
  { rate: number; pitch: number; label: string; hint: string }
> = {
  natural: { rate: 0, pitch: 0, label: "Natural", hint: "Natural recorded speed" },
  warm: { rate: 0, pitch: 0, label: "Warm", hint: "Natural recorded speed" },
  clear: { rate: 0, pitch: 0, label: "Clear", hint: "Natural recorded speed" },
  hall: { rate: 0, pitch: 0, label: "Hall caller", hint: "Natural recorded speed" },
  energetic: { rate: 0, pitch: 0, label: "Energetic", hint: "Natural recorded speed" },
};

/** Human mic recordings only — male and female packs under /audio/human/. */
export const HUMAN_VOICE_PROFILES: VoiceProfileSettings[] = [
  {
    id: "human-male",
    label: "Human — Male",
    voiceId: "human:male",
    gender: "male",
    audioFolder: "male",
    rate: 0,
    pitch: 0,
    volume: 100,
    stylePreset: "natural",
  },
  {
    id: "human-female",
    label: "Human — Female",
    voiceId: "human:female",
    gender: "female",
    audioFolder: "female",
    rate: 0,
    pitch: 0,
    volume: 100,
    stylePreset: "natural",
  },
];

/** @deprecated AI voices removed — kept as alias for migration. */
export const DEFAULT_AI_VOICES = HUMAN_VOICE_PROFILES;

function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function applyStylePreset(
  profile: VoiceProfileSettings,
  preset: VoiceStylePreset
): VoiceProfileSettings {
  if (preset === "custom" || !STYLE_PRESETS[preset]) {
    return { ...profile, stylePreset: "custom" };
  }
  const s = STYLE_PRESETS[preset];
  return {
    ...profile,
    stylePreset: preset,
    rate: s.rate,
    pitch: s.pitch,
  };
}

function normalizeProfile(
  input: Partial<VoiceProfileSettings> | undefined,
  fallback: VoiceProfileSettings
): VoiceProfileSettings {
  const stylePreset = (
    ["natural", "warm", "clear", "hall", "energetic", "custom"] as const
  ).includes(input?.stylePreset as VoiceStylePreset)
    ? (input!.stylePreset as VoiceStylePreset)
    : fallback.stylePreset;

  let profile: VoiceProfileSettings = {
    id: typeof input?.id === "string" && input.id.trim() ? input.id.trim() : fallback.id,
    label: typeof input?.label === "string" && input.label.trim() ? input.label.trim() : fallback.label,
    voiceId:
      typeof input?.voiceId === "string" && input.voiceId.trim()
        ? input.voiceId.trim()
        : fallback.voiceId,
    gender: input?.gender === "female" ? "female" : input?.gender === "male" ? "male" : fallback.gender,
    audioFolder:
      typeof input?.audioFolder === "string" && input.audioFolder.trim()
        ? input.audioFolder.trim().replace(/[^a-z0-9_-]/gi, "")
        : fallback.audioFolder,
    rate: clamp(typeof input?.rate === "number" ? input.rate : fallback.rate, -50, 50),
    pitch: clamp(typeof input?.pitch === "number" ? input.pitch : fallback.pitch, -20, 20),
    volume: clamp(typeof input?.volume === "number" ? input.volume : fallback.volume, 0, 100),
    stylePreset,
  };

  // Re-apply preset rates unless custom (admin moved sliders)
  if (stylePreset !== "custom") {
    profile = applyStylePreset(profile, stylePreset);
    // Allow explicit rate/pitch override when provided with custom intent
    if (typeof input?.rate === "number" && typeof input?.pitch === "number") {
      const presetRates = STYLE_PRESETS[stylePreset];
      if (input.rate !== presetRates.rate || input.pitch !== presetRates.pitch) {
        profile = {
          ...profile,
          rate: clamp(input.rate, -50, 50),
          pitch: clamp(input.pitch, -20, 20),
          stylePreset: "custom",
        };
      }
    }
  }

  // Never stretch pre-rendered packs in the browser.
  profile = { ...profile, rate: 0, pitch: 0 };

  return profile;
}

function normalizeVoices(
  _input: Partial<VoiceCalloutsSettings> | null | undefined
): VoiceProfileSettings[] {
  return HUMAN_VOICE_PROFILES.map((base) => normalizeProfile(base, base));
}

function resolveActiveVoice(
  voices: VoiceProfileSettings[],
  activeVoiceId: string | undefined,
  activeGender: VoiceGender | undefined
): VoiceProfileSettings {
  if (activeVoiceId === "human-female" || activeVoiceId === "human-male") {
    const exact = voices.find((v) => v.id === activeVoiceId);
    if (exact) return exact;
  }
  const byGender = voices.find((v) => v.gender === (activeGender === "female" ? "female" : "male"));
  return byGender ?? voices[0] ?? HUMAN_VOICE_PROFILES[0];
}

export const DEFAULT_VOICE_CALLOUTS: VoiceCalloutsSettings = {
  enabled: true,
  voiceSource: "human",
  activeVoiceId: "human-male",
  activeGender: "male",
  callStyle: "letter-number",
  announceBingo: true,
  announceOut: true,
  voices: HUMAN_VOICE_PROFILES.map((v) => ({ ...v })),
  male: HUMAN_VOICE_PROFILES.find((v) => v.id === "human-male")!,
  female: HUMAN_VOICE_PROFILES.find((v) => v.id === "human-female")!,
};

export function normalizeVoiceCalloutsSettings(
  input: Partial<VoiceCalloutsSettings> | null | undefined
): VoiceCalloutsSettings {
  const voices = normalizeVoices(input);
  const activeGender =
    input?.activeGender === "female" || input?.activeVoiceId === "human-female"
      ? "female"
      : "male";
  const active = resolveActiveVoice(voices, input?.activeVoiceId, activeGender);
  const male =
    voices.find((v) => v.gender === "male") ?? DEFAULT_VOICE_CALLOUTS.male;
  const female =
    voices.find((v) => v.gender === "female") ?? DEFAULT_VOICE_CALLOUTS.female;

  return {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : DEFAULT_VOICE_CALLOUTS.enabled,
    voiceSource: "human",
    activeVoiceId: active.id,
    activeGender: active.gender,
    callStyle: input?.callStyle === "number-only" ? "number-only" : "letter-number",
    announceBingo:
      typeof input?.announceBingo === "boolean" ? input.announceBingo : DEFAULT_VOICE_CALLOUTS.announceBingo,
    announceOut:
      typeof input?.announceOut === "boolean" ? input.announceOut : DEFAULT_VOICE_CALLOUTS.announceOut,
    voices,
    male: normalizeProfile(input?.male ?? male, male),
    female: normalizeProfile(input?.female ?? female, female),
  };
}

function voiceAudioBasePath(gender: VoiceGender): string {
  const cdn = process.env.AUDIO_CDN_BASE?.trim().replace(/\/$/, "");
  if (cdn) return `${cdn}/audio/human/${gender}`;
  return `/audio/human/${gender}`;
}

export function amharicAudioBasePath(gender: VoiceGender): string {
  const cdn = process.env.AUDIO_CDN_BASE?.trim().replace(/\/$/, "");
  if (cdn) return `${cdn}/audio/amharic/${gender}`;
  return `/audio/amharic/${gender}`;
}

export function toPublicVoiceCallouts(settings: VoiceCalloutsSettings) {
  const normalized = normalizeVoiceCalloutsSettings(settings);
  const active =
    normalized.voices.find((v) => v.id === normalized.activeVoiceId) ?? normalized.voices[0];
  const human = humanVoiceStatus(active.gender, normalized.callStyle);
  const audioBasePath = voiceAudioBasePath(active.gender);

  return {
    enabled: normalized.enabled,
    voiceSource: "human" as const,
    voiceSourceMode: "human" as const,
    activeVoiceId: active.id,
    activeGender: active.gender,
    callStyle: normalized.callStyle,
    announceBingo: normalized.announceBingo,
    announceOut: normalized.announceOut,
    rate: active.rate,
    pitch: active.pitch,
    volume: active.volume,
    stylePreset: active.stylePreset,
    voiceLabel: active.label,
    audioBasePath,
    amharicAudioBasePath: amharicAudioBasePath(active.gender),
    humanPackComplete: human.complete,
    humanPresentCount: human.presentCount,
    humanTotalCount: human.total,
    humanClipVersion: human.revision,
    voices: normalized.voices.map((v) => ({
      id: v.id,
      label: v.label,
      voiceId: v.voiceId,
      gender: v.gender,
      audioFolder: v.audioFolder,
      stylePreset: v.stylePreset,
    })),
  };
}

export function bingoLetterForNumber(n: number): "B" | "I" | "N" | "G" | "O" {
  if (n >= 1 && n <= 15) return "B";
  if (n >= 16 && n <= 30) return "I";
  if (n >= 31 && n <= 45) return "N";
  if (n >= 46 && n <= 60) return "G";
  return "O";
}

export function calloutFileName(
  number: number,
  callStyle: VoiceCalloutsSettings["callStyle"],
  opts?: { lite?: boolean; ext?: string }
): string {
  const ext = (opts?.ext ?? "mp3").replace(/^\./, "").toLowerCase();
  const lite = opts?.lite ? "_lite" : "";
  const base =
    callStyle === "number-only"
      ? String(number)
      : `${bingoLetterForNumber(number)}${number}`;
  return `${canonicalHumanStem(base)}${lite}.${ext}`;
}
