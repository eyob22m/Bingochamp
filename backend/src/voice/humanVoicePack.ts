import { mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import type { VoiceCallStyle, VoiceGender } from "../admin/types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
export const HUMAN_VOICE_ROOT = join(DATA_DIR, "voice", "human");

const ALLOWED_EXT = new Set(["mp3", "webm", "m4a", "ogg", "wav"]);

const ONES: Record<number, string> = {
  1: "አንድ",
  2: "ሁለት",
  3: "ሶስት",
  4: "አራት",
  5: "አምስት",
  6: "ስድስት",
  7: "ሰባት",
  8: "ስምንት",
  9: "ዘጠኝ",
};

const TENS: Record<number, string> = {
  10: "አስር",
  20: "ሃያ",
  30: "ሰላሳ",
  40: "አርባ",
  50: "አምሳ",
  60: "ስልሳ",
  70: "ሰባ",
};

const LETTERS: Record<string, string> = {
  B: "ቢ",
  I: "አይ",
  N: "ኤን",
  G: "ጂ",
  O: "ኦ",
};

export const EVENT_PHRASES: Record<string, string> = {
  bingo: "ቢንጎ! አሸንፈሃል!",
  out: "ከጨዋታ ወጥተዋል!",
};

function numberToAmharic(n: number): string {
  if (n < 10) return ONES[n];
  if (n === 10) return TENS[10];
  if (n >= 11 && n <= 19) return `አስራ ${ONES[n - 10]}`;
  const tens = Math.floor(n / 10) * 10;
  const ones = n % 10;
  if (ones === 0) return TENS[tens];
  return `${TENS[tens]} ${ONES[ones]}`;
}

function letterForNumber(n: number): string {
  if (n <= 15) return "B";
  if (n <= 30) return "I";
  if (n <= 45) return "N";
  if (n <= 60) return "G";
  return "O";
}

/** Normalize clip/file stems: strip spaces and hyphens, uppercase letter-number ids. */
export function normalizeNumber(fileName: string): string {
  const trimmed = fileName.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "bingo" || lower === "out") return lower;
  return trimmed.replace(/\s/g, "").replace(/-/g, "").toUpperCase();
}

export function canonicalHumanStem(stem: string): string {
  const s = normalizeNumber(stem);
  if (s === "bingo" || s === "out") return s;
  const letterNumber = s.match(/^([A-Z])(\d+)$/);
  if (letterNumber) return `${letterNumber[1]}${letterNumber[2]}`;
  if (/^\d+$/.test(s)) return String(Number(s));
  return s;
}

export interface HumanClipSpec {
  stem: string;
  script: string;
}

export function requiredHumanClips(callStyle: VoiceCallStyle): HumanClipSpec[] {
  const clips: HumanClipSpec[] = [];
  for (let n = 1; n <= 75; n++) {
    if (callStyle === "number-only") {
      clips.push({ stem: String(n), script: numberToAmharic(n) });
    } else {
      const letter = letterForNumber(n);
      clips.push({
        stem: `${letter}${n}`,
        script: `${LETTERS[letter]}፣ ${numberToAmharic(n)}`,
      });
    }
  }
  clips.push({ stem: "bingo", script: EVENT_PHRASES.bingo });
  clips.push({ stem: "out", script: EVENT_PHRASES.out });
  return clips;
}

export function genderDir(gender: VoiceGender): string {
  const dir = join(HUMAN_VOICE_ROOT, gender);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function parseClipName(filename: string): { stem: string; ext: string; lite: boolean } | null {
  const m = filename.match(/^([A-Za-z0-9]+(?:-[0-9]+)?)(_lite)?\.([A-Za-z0-9]+)$/i);
  if (!m) return null;
  const stem = canonicalHumanStem(m[1]);
  const ext = m[3].toLowerCase();
  if (!ALLOWED_EXT.has(ext)) return null;
  return { stem, ext, lite: Boolean(m[2]) };
}

/** Alternate stems for letter-number packs (G49 ↔ g49 ↔ G-49 ↔ 49). */
export function clipStemVariants(stem: string): string[] {
  const canon = canonicalHumanStem(stem);
  const variants = new Set<string>([canon]);
  const letterNumber = canon.match(/^([A-Z])(\d+)$/);
  if (letterNumber) {
    variants.add(`${letterNumber[1].toLowerCase()}${letterNumber[2]}`);
    variants.add(`${letterNumber[1]}-${letterNumber[2]}`);
    variants.add(`${letterNumber[1].toLowerCase()}-${letterNumber[2]}`);
    variants.add(letterNumber[2]);
  } else if (/^\d+$/.test(canon)) {
    const n = Number(canon);
    if (n >= 1 && n <= 75) {
      const letter = letterForNumber(n);
      variants.add(`${letter}${n}`);
      variants.add(`${letter}-${n}`);
    }
  }
  return [...variants];
}

function stemsMatch(a: string, b: string): boolean {
  return canonicalHumanStem(a).toLowerCase() === canonicalHumanStem(b).toLowerCase();
}

function deleteAllStemFiles(dir: string, stem: string): number {
  const variants = clipStemVariants(stem);
  let removed = 0;
  for (const existing of readdirSync(dir)) {
    const parsed = parseClipName(existing);
    if (!parsed || !variants.some((v) => stemsMatch(parsed.stem, v))) continue;
    unlinkSync(join(dir, existing));
    removed += 1;
  }
  return removed;
}

export interface ClipResolveResult {
  file: string | null;
  resolvedPath: string;
  triedStems: string[];
  triedUrls: string[];
  fallbackAmharicUrl: string | null;
  ttsFallback: string | null;
  gender: VoiceGender;
}

const PRIMARY_AUDIO_EXTS = ["mp3", "wav"] as const;

const AUDIO_EXTS = ["mp3", "wav", "webm", "m4a", "ogg"] as const;

function buildClipUrls(gender: VoiceGender, stem: string): string[] {
  const canon = canonicalHumanStem(stem);
  const urls: string[] = [];
  for (const ext of AUDIO_EXTS) {
    urls.push(`/audio/human/${gender}/${canon}.${ext}`);
    urls.push(`/audio/amharic/${gender}/${canon}.${ext}`);
  }
  return urls;
}

function canonicalClipFilename(stem: string, ext: string): string {
  return `${canonicalHumanStem(stem)}.${ext.toLowerCase().replace(/^\./, "")}`;
}

/** TTS phrase when clip file is missing (e.g. G49 → "G 49"). */
export function ttsFallbackForStem(stem: string): string | null {
  const canon = canonicalHumanStem(stem);
  if (canon === "bingo" || canon === "out") return canon;
  const letterNumber = canon.match(/^([A-Z])(\d+)$/);
  if (letterNumber) return `${letterNumber[1]} ${letterNumber[2]}`;
  if (/^\d+$/.test(canon)) return canon;
  return null;
}

function ensureCanonicalFilename(dir: string, filename: string): string {
  const parsed = parseClipName(filename);
  if (!parsed) return filename;
  const canonical = canonicalClipFilename(parsed.stem, parsed.ext);
  if (filename === canonical) return filename;
  const from = join(dir, filename);
  const to = join(dir, canonical);
  if (existsSync(to)) {
    unlinkSync(from);
    console.info(`[voice] removed duplicate ${from} (canonical ${to} exists)`);
    return canonical;
  }
  renameSync(from, to);
  console.info(`[voice] renamed ${from} → ${to}`);
  return canonical;
}

function findClipByExtensions(dir: string, stem: string): string | null {
  for (const variant of clipStemVariants(stem)) {
    const norm = canonicalHumanStem(variant);
    for (const ext of PRIMARY_AUDIO_EXTS) {
      const filename = `${norm}.${ext}`;
      const full = join(dir, filename);
      if (existsSync(full)) return filename;
    }
  }

  const variants = clipStemVariants(stem).map((v) => canonicalHumanStem(v).toLowerCase());
  for (const existing of readdirSync(dir)) {
    const parsed = parseClipName(existing);
    if (!parsed) continue;
    if (!variants.includes(canonicalHumanStem(parsed.stem).toLowerCase())) continue;
    if (!PRIMARY_AUDIO_EXTS.includes(parsed.ext as (typeof PRIMARY_AUDIO_EXTS)[number])) continue;
    return ensureCanonicalFilename(dir, existing);
  }

  for (const ext of AUDIO_EXTS) {
    if (PRIMARY_AUDIO_EXTS.includes(ext as (typeof PRIMARY_AUDIO_EXTS)[number])) continue;
    for (const variant of clipStemVariants(stem)) {
      const norm = canonicalHumanStem(variant);
      const filename = `${norm}.${ext}`;
      if (existsSync(join(dir, filename))) return filename;
    }
  }
  return null;
}

export function resolveClipFile(gender: VoiceGender, stem: string): ClipResolveResult {
  const triedStems = clipStemVariants(stem);
  const dir = genderDir(gender);
  let found: string | null = findClipByExtensions(dir, stem);
  let foundMtime = found ? statSync(join(dir, found)).mtimeMs : 0;
  let foundLite = found?.includes("_lite") ?? false;

  for (const existing of readdirSync(dir)) {
    const parsed = parseClipName(existing);
    if (!parsed || !triedStems.some((v) => stemsMatch(parsed.stem, v))) continue;
    const mtime = statSync(join(dir, existing)).mtimeMs;
    const prefer =
      !found ||
      (foundLite && !parsed.lite) ||
      (!foundLite && parsed.lite === foundLite && mtime > foundMtime) ||
      (parsed.lite === foundLite && mtime > foundMtime);
    if (prefer) {
      found = ensureCanonicalFilename(dir, existing);
      foundMtime = mtime;
      foundLite = parsed.lite;
    }
  }

  const canon = canonicalHumanStem(stem);
  const resolvedPath = found ? join(dir, found) : join(dir, `${canon}.mp3`);
  const triedUrls = triedStems.flatMap((s) => buildClipUrls(gender, s));
  const fallbackAmharicUrl = `/audio/amharic/${gender}/${canon}.mp3`;
  const ttsFallback = found ? null : ttsFallbackForStem(stem);

  if (!found) {
    console.error(
      `[voice] clip missing gender=${gender} stem=${stem} canon=${canon} dir=${dir} tried=${triedStems.join(",")} paths=${PRIMARY_AUDIO_EXTS.map((e) => join(dir, `${canon}.${e}`)).join(",")} ttsFallback=${ttsFallback ?? "none"}`
    );
  } else {
    console.log(
      `[voice] clip resolved gender=${gender} stem=${stem} file=${found} path=${resolvedPath} fallback=${fallbackAmharicUrl}`
    );
  }

  return { file: found, resolvedPath, triedStems, triedUrls, fallbackAmharicUrl, ttsFallback, gender };
}

export function findClipFile(gender: VoiceGender, stem: string): string | null {
  return resolveClipFile(gender, stem).file;
}

/** Max file mtime for a gender pack — used as a cache-bust version for clients. */
export function humanPackRevision(gender: VoiceGender): number {
  const dir = genderDir(gender);
  let max = 0;
  for (const existing of readdirSync(dir)) {
    if (!parseClipName(existing)) continue;
    try {
      max = Math.max(max, statSync(join(dir, existing)).mtimeMs);
    } catch {
      /* ignore */
    }
  }
  return Math.floor(max);
}

export function humanVoiceStatus(gender: VoiceGender, callStyle: VoiceCallStyle) {
  const required = requiredHumanClips(callStyle);
  const present: { stem: string; file: string; script: string }[] = [];
  const missing: { stem: string; script: string }[] = [];

  for (const clip of required) {
    const file = findClipFile(gender, clip.stem);
    if (file) present.push({ stem: clip.stem, file, script: clip.script });
    else missing.push({ stem: clip.stem, script: clip.script });
  }

  return {
    gender,
    callStyle,
    total: required.length,
    presentCount: present.length,
    missingCount: missing.length,
    complete: missing.length === 0,
    present,
    missing,
    audioBasePath: `/audio/human/${gender}`,
    revision: humanPackRevision(gender),
  };
}

export function saveHumanClip(
  gender: VoiceGender,
  stem: string,
  ext: string,
  data: Buffer
): string {
  const cleanStem = canonicalHumanStem(stem);
  const cleanExt = ext.toLowerCase().replace(/^\./, "");
  if (!/^[A-Za-z0-9]+$/.test(cleanStem) && cleanStem !== "bingo" && cleanStem !== "out") {
    throw new Error("Invalid clip name");
  }
  if (!ALLOWED_EXT.has(cleanExt)) {
    throw new Error("Unsupported audio format");
  }
  if (data.length < 100 || data.length > 6_000_000) {
    throw new Error("Audio file size out of range");
  }

  const dir = genderDir(gender);
  deleteAllStemFiles(dir, cleanStem);

  const filename = canonicalClipFilename(cleanStem, cleanExt);
  const fullPath = join(dir, filename);
  if (!fullPath.startsWith(HUMAN_VOICE_ROOT)) {
    throw new Error("Invalid voice clip save path");
  }
  writeFileSync(fullPath, data);
  const publicUrl = `/audio/human/${gender}/${filename}`;
  console.info(
    `[voice] upload saved gender=${gender} stem=${cleanStem} file=${filename} path=${fullPath} url=${publicUrl} bytes=${data.length}`
  );
  return filename;
}

export function deleteHumanClip(gender: VoiceGender, stem: string): boolean {
  const dir = genderDir(gender);
  const removed = deleteAllStemFiles(dir, stem);
  return removed > 0;
}

export function ensureHumanVoiceDirs(): void {
  mkdirSync(join(HUMAN_VOICE_ROOT, "male"), { recursive: true });
  mkdirSync(join(HUMAN_VOICE_ROOT, "female"), { recursive: true });
}
