import type { PlatformStatus } from "./platformApi";
import { fetchWithRetry, isSlowNetwork, isVerySlowNetwork } from "./network";

export type VoiceSource = "human";

export type VoiceStylePreset =
  | "natural"
  | "warm"
  | "clear"
  | "hall"
  | "energetic"
  | "custom";

export interface PublicVoiceCallouts {
  enabled: boolean;
  voiceSource?: VoiceSource;
  voiceSourceMode?: VoiceSource;
  activeVoiceId?: string;
  activeGender: "male" | "female";
  callStyle: "letter-number" | "number-only";
  announceBingo?: boolean;
  announceOut?: boolean;
  rate: number;
  pitch: number;
  volume: number;
  stylePreset?: VoiceStylePreset;
  voiceLabel?: string;
  audioBasePath: string;
  amharicAudioBasePath?: string;
  humanPackComplete?: boolean;
  humanPresentCount?: number;
  humanTotalCount?: number;
  humanClipVersion?: number;
}

export type VoiceEventId = "bingo" | "out";

const VOICE_CONFIG_CACHE_KEY = "bingo-champ-voice-callouts";
const VOICE_USER_PREF_KEY = "bingo-voice-enabled";
const HUMAN_AUDIO_EXTS = ["mp3", "m4a", "ogg", "wav"] as const;
const AUDIO_LOAD_TIMEOUT_MS = 2_000;
const AUDIO_FAILOVER_TIMEOUT_MS = 2_000;
const AUDIO_FETCH_RETRIES = 2;
const BUFFER_CACHE_MAX = 40;
const ARRAY_BUFFER_CACHE_MAX = 60;
const PRELOAD_AHEAD_COUNT = 5;
const IDB_NAME = "bingo-champ-voice-v2";
const IDB_STORE = "clips";

function loadCachedVoiceConfig(): PublicVoiceCallouts | null {
  try {
    const raw = localStorage.getItem(VOICE_CONFIG_CACHE_KEY) ?? sessionStorage.getItem(VOICE_CONFIG_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PublicVoiceCallouts;
  } catch {
    return null;
  }
}

function saveCachedVoiceConfig(config: PublicVoiceCallouts): void {
  try {
    const json = JSON.stringify(config);
    localStorage.setItem(VOICE_CONFIG_CACHE_KEY, json);
    sessionStorage.setItem(VOICE_CONFIG_CACHE_KEY, json);
  } catch {
    /* quota / private mode */
  }
}

export const DEFAULT_VOICE_CALLOUTS: PublicVoiceCallouts = {
  enabled: true,
  voiceSource: "human",
  voiceSourceMode: "human",
  activeVoiceId: "human-male",
  activeGender: "male",
  callStyle: "letter-number",
  announceBingo: true,
  announceOut: true,
  rate: 0,
  pitch: 0,
  volume: 100,
  stylePreset: "natural",
  voiceLabel: "Human — Male",
  audioBasePath: "/audio/human/male",
};

export function letterForNumber(n: number): "B" | "I" | "N" | "G" | "O" {
  if (n >= 1 && n <= 15) return "B";
  if (n >= 16 && n <= 30) return "I";
  if (n >= 31 && n <= 45) return "N";
  if (n >= 46 && n <= 60) return "G";
  return "O";
}

function canonicalStem(stem: string): string {
  const s = stem.trim().replace(/^([A-Za-z])-(\d+)$/i, "$1$2");
  const ln = s.match(/^([A-Za-z])(\d+)$/);
  if (ln) return `${ln[1].toUpperCase()}${ln[2]}`;
  if (/^\d+$/.test(s)) return String(Number(s));
  return s;
}

function stemVariantsForNumber(config: PublicVoiceCallouts, number: number): string[] {
  const primary = stemForNumber(config, number);
  const letter = letterForNumber(number);
  const variants = new Set<string>([
    canonicalStem(primary),
    `${letter.toLowerCase()}${number}`,
    `${letter}-${number}`,
    `${letter.toLowerCase()}-${number}`,
  ]);
  if (config.callStyle !== "number-only") {
    variants.add(String(number));
  }
  return [...variants];
}

function stemForNumber(config: PublicVoiceCallouts, number: number): string {
  return config.callStyle === "number-only"
    ? String(number)
    : `${letterForNumber(number)}${number}`;
}

function urlsForStemExact(
  basePath: string,
  stem: string,
  exts: readonly string[],
  cacheBust?: number,
  opts?: { lite?: boolean }
): string[] {
  const base = basePath.replace(/\/$/, "");
  const q = cacheBust ? `?v=${cacheBust}` : "";
  const lite = opts?.lite ? "_lite" : "";
  const canon = canonicalStem(stem);
  return exts.map((ext) => `${base}/${canon}${lite}.${ext}${q}`);
}

function audioExtPreference(lite: boolean): readonly string[] {
  return lite ? ["m4a", "ogg", "mp3", "wav"] : HUMAN_AUDIO_EXTS;
}

function amharicBaseForConfig(config: PublicVoiceCallouts): string {
  return (config.amharicAudioBasePath || `/audio/amharic/${config.activeGender}`).replace(/\/$/, "");
}

function urlsForCallout(
  config: PublicVoiceCallouts,
  stem: string,
  opts?: { lite?: boolean }
): string[] {
  const preferLite = opts?.lite ?? isSlowNetwork();
  const bases = [config.audioBasePath.replace(/\/$/, ""), amharicBaseForConfig(config)];
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const base of bases) {
    const full = urlsForStemExact(base, stem, audioExtPreference(false), config.humanClipVersion);
    if (!preferLite) {
      for (const u of full) {
        if (!seen.has(u)) {
          seen.add(u);
          urls.push(u);
        }
      }
      continue;
    }
    const lite = urlsForStemExact(base, stem, audioExtPreference(true), config.humanClipVersion, { lite: true });
    for (const u of [...lite, ...full]) {
      if (!seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    }
  }
  return urls;
}

export function calloutUrls(config: PublicVoiceCallouts, number: number): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const stem of stemVariantsForNumber(config, number)) {
    for (const url of urlsForCallout(config, stem)) {
      if (!seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    }
  }
  return urls;
}

export function eventCalloutUrls(config: PublicVoiceCallouts, eventId: VoiceEventId): string[] {
  return urlsForCallout(config, eventId);
}

// ── IndexedDB clip cache ──────────────────────────────────────────────────────

let idbPromise: Promise<IDBDatabase> | null = null;

function openIdb(): Promise<IDBDatabase> {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
    req.onsuccess = () => resolve(req.result);
  });
  return idbPromise;
}

async function idbGet(url: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(url);
      req.onsuccess = () => resolve((req.result as ArrayBuffer | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbPut(url: string, data: ArrayBuffer): Promise<void> {
  try {
    const db = await openIdb();
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(data, url);
  } catch {
    /* quota */
  }
}

// ── Web Audio playback engine ─────────────────────────────────────────────────

type QueueItem =
  | { kind: "number"; number: number; config: PublicVoiceCallouts; userEnabled: boolean }
  | { kind: "event"; eventId: VoiceEventId; config: PublicVoiceCallouts; userEnabled: boolean };

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let currentHtml5: HTMLAudioElement | null = null;
let playGeneration = 0;
let queueProcessing = false;
let audioUnlocked = false;
const playQueue: QueueItem[] = [];
const bufferCache = new Map<string, AudioBuffer>();
const arrayBufferCache = new Map<string, ArrayBuffer>();
const fetchInFlight = new Map<string, Promise<ArrayBuffer | null>>();

export type VoicePlaybackState =
  | { state: "idle"; number: null }
  | { state: "loading" | "fallback" | "silent"; number: number };

const voiceStatusListeners = new Set<(status: VoicePlaybackState) => void>();
let voiceStatusTimer: number | null = null;

function emitVoiceStatus(status: VoicePlaybackState): void {
  if (typeof window !== "undefined" && voiceStatusTimer !== null) {
    window.clearTimeout(voiceStatusTimer);
    voiceStatusTimer = null;
  }
  for (const listener of voiceStatusListeners) listener(status);
  if (typeof window !== "undefined" && status.state !== "loading") {
    voiceStatusTimer = window.setTimeout(() => {
      for (const listener of voiceStatusListeners) listener({ state: "idle", number: null });
      voiceStatusTimer = null;
    }, status.state === "silent" ? 1_600 : 900);
  }
}

export function subscribeVoicePlayback(
  listener: (status: VoicePlaybackState) => void
): () => void {
  voiceStatusListeners.add(listener);
  return () => voiceStatusListeners.delete(listener);
}

function isCancelled(gen: number): boolean {
  return gen !== playGeneration;
}

function isUserVoiceEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = localStorage.getItem(VOICE_USER_PREF_KEY);
    if (stored === "0" || stored === "false") return false;
    if (stored === "1" || stored === "true") return true;
    return true;
  } catch {
    return true;
  }
}

function logVoiceAccess(url: string, phase: string, detail?: string): void {
  console.log(`[voice] ${phase} url=${url}${detail ? ` ${detail}` : ""}`);
}

function logVoiceError(message: string, detail?: unknown): void {
  if (detail !== undefined) console.error(`[voice] ${message}`, detail);
  else console.error(`[voice] ${message}`);
}

/** Unlock Web Audio on mobile (iOS/Android require a user gesture). */
export async function unlockVoiceAudio(): Promise<boolean> {
  if (audioUnlocked) return true;
  const ctx = await getAudioContext();
  if (!ctx) {
    logVoiceError("Web Audio API unavailable on this device");
    return false;
  }
  try {
    if (ctx.state === "suspended") await ctx.resume();
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    source.stop(ctx.currentTime + 0.01);
    audioUnlocked = ctx.state === "running";
    if (!audioUnlocked) {
      logVoiceError(`AudioContext not running after unlock (state=${ctx.state})`);
    } else {
      logVoiceAccess("unlock", "audio-context-ready");
    }
    return audioUnlocked;
  } catch (err) {
    logVoiceError("AudioContext unlock failed", err);
    return false;
  }
}

async function resolveServerClipUrls(
  config: PublicVoiceCallouts,
  stem: string
): Promise<string[]> {
  const local = urlsForCallout(config, stem);
  try {
    const res = await fetch(
      `/api/voice/resolve/${config.activeGender}/${encodeURIComponent(stem)}`
    );
    if (!res.ok) return local;
    const data = (await res.json()) as {
      file?: string | null;
      url?: string | null;
      fallbackAmharicUrl?: string | null;
    };
    return dedupeUrls([data.url, data.fallbackAmharicUrl, ...local]);
  } catch {
    return local;
  }
}

/** Fast URL list — primary mp3 paths first, avoid dozens of dead extension probes. */
function primaryUrlsForNumber(config: PublicVoiceCallouts, number: number): string[] {
  const stem = canonicalStem(stemForNumber(config, number));
  const humanBase = config.audioBasePath.replace(/\/$/, "");
  const amharicBase = amharicBaseForConfig(config);
  const v = config.humanClipVersion ? `?v=${config.humanClipVersion}` : "";
  return dedupeUrls([
    `${humanBase}/${stem}.mp3${v}`,
    `${amharicBase}/${stem}.mp3${v}`,
    ...calloutUrls(config, number).slice(0, 8),
  ]);
}

async function urlsForPlayback(
  config: PublicVoiceCallouts,
  number: number
): Promise<string[]> {
  const stem = stemForNumber(config, number);
  const resolved = await resolveServerClipUrls(config, stem);
  return dedupeUrls([...resolved, ...primaryUrlsForNumber(config, number)]);
}

function dedupeUrls(urls: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

function trimCaches(): void {
  while (bufferCache.size > BUFFER_CACHE_MAX) {
    const oldest = bufferCache.keys().next().value;
    if (!oldest) break;
    bufferCache.delete(oldest);
  }
  while (arrayBufferCache.size > ARRAY_BUFFER_CACHE_MAX) {
    const oldest = arrayBufferCache.keys().next().value;
    if (!oldest) break;
    arrayBufferCache.delete(oldest);
  }
}

async function getAudioContext(): Promise<AudioContext | null> {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
    masterGain = audioCtx.createGain();
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") {
    try {
      await audioCtx.resume();
    } catch (err) {
      logVoiceError("AudioContext resume failed — tap screen or voice button", err);
    }
  }
  return audioCtx;
}

function stopCurrentSource(): void {
  if (!currentSource) return;
  try {
    currentSource.stop();
  } catch {
    /* already stopped */
  }
  currentSource.disconnect();
  currentSource = null;
}

function stopCurrentPlayback(): void {
  stopCurrentSource();
  if (currentHtml5) {
    currentHtml5.pause();
    currentHtml5.removeAttribute("src");
    currentHtml5 = null;
  }
}

async function fetchClipArrayBuffer(
  url: string,
  opts: { retries?: number; timeoutMs?: number } = {}
): Promise<ArrayBuffer | null> {
  const cached = arrayBufferCache.get(url) ?? (await idbGet(url));
  if (cached) {
    arrayBufferCache.set(url, cached);
    return cached;
  }

  const retries = opts.retries ?? AUDIO_FETCH_RETRIES;
  const timeoutMs = opts.timeoutMs ?? AUDIO_LOAD_TIMEOUT_MS;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchWithRetry(
        url,
        undefined,
        { attempts: 1, timeoutMs, backoffBaseMs: 400 }
      );
      if (!res.ok) {
        logVoiceError(`fetch failed url=${url} status=${res.status}`);
        continue;
      }
      const data = await res.arrayBuffer();
      if (data.byteLength < 100) {
        logVoiceError(`fetch empty clip url=${url} bytes=${data.byteLength}`);
        continue;
      }
      arrayBufferCache.set(url, data);
      trimCaches();
      void idbPut(url, data);
      return data;
    } catch (err) {
      logVoiceError(`fetch error url=${url} attempt=${attempt + 1}`, err);
      if (attempt < retries) {
        await new Promise((r) => window.setTimeout(r, 400 * 2 ** attempt));
      }
    }
  }
  return null;
}

function prefetchClip(url: string): void {
  if (arrayBufferCache.has(url) || bufferCache.has(url) || fetchInFlight.has(url)) return;
  const promise = fetchClipArrayBuffer(url);
  fetchInFlight.set(url, promise);
  void promise.finally(() => fetchInFlight.delete(url));
}

async function decodeClipBuffer(url: string, data: ArrayBuffer): Promise<AudioBuffer | null> {
  if (bufferCache.has(url)) return bufferCache.get(url)!;
  const ctx = await getAudioContext();
  if (!ctx) return null;
  try {
    const buffer = await ctx.decodeAudioData(data.slice(0));
    bufferCache.set(url, buffer);
    trimCaches();
    return buffer;
  } catch (err) {
    logVoiceError(`decode failed url=${url}`, err);
    return null;
  }
}

async function playHtml5Audio(
  url: string,
  volume: number,
  gen: number,
  timeoutMs = AUDIO_LOAD_TIMEOUT_MS
): Promise<boolean> {
  if (isCancelled(gen) || typeof window === "undefined") return false;
  await unlockVoiceAudio();
  stopCurrentPlayback();

  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = Math.max(0, Math.min(1, volume / 100));
    currentHtml5 = audio;

    const timer = window.setTimeout(() => {
      logVoiceError(`HTML5 playback timed out url=${url}`);
      audio.pause();
      finish(false);
    }, timeoutMs);

    const finish = (played: boolean) => {
      window.clearTimeout(timer);
      if (currentHtml5 === audio) currentHtml5 = null;
      resolve(played && !isCancelled(gen));
    };

    audio.addEventListener("ended", () => finish(true), { once: true });
    audio.addEventListener(
      "error",
      () => {
        logVoiceError(`HTML5 playback failed url=${url}`);
        finish(false);
      },
      { once: true }
    );
    audio.src = url;
    void audio.play().catch((err) => {
      logVoiceError(`HTML5 play rejected url=${url}`, err);
      finish(false);
    });
  });
}

async function playWebAudioClip(
  url: string,
  volume: number,
  gen: number,
  opts: { retries?: number; timeoutMs?: number } = {}
): Promise<boolean> {
  if (isCancelled(gen)) return false;
  const inflight = fetchInFlight.get(url);
  const cached = arrayBufferCache.get(url) ?? (await idbGet(url));
  const data =
    cached ??
    (inflight
      ? await Promise.race([
          inflight,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), opts.timeoutMs ?? AUDIO_LOAD_TIMEOUT_MS)),
        ])
      : await fetchClipArrayBuffer(url, opts));
  if (!data || isCancelled(gen)) return false;

  const buffer = bufferCache.get(url) ?? (await decodeClipBuffer(url, data));
  if (!buffer || isCancelled(gen)) return false;

  const ctx = await getAudioContext();
  if (!ctx || !masterGain) return false;
  await unlockVoiceAudio();
  if (isCancelled(gen)) return false;

  stopCurrentSource();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(masterGain);
  masterGain.gain.value = Math.max(0, Math.min(1, volume / 100));
  currentSource = source;

  return new Promise((resolve) => {
    const finish = (played: boolean) => {
      if (currentSource === source) currentSource = null;
      resolve(played && !isCancelled(gen));
    };
    source.addEventListener("ended", () => finish(true), { once: true });
    try {
      source.start(0);
    } catch (err) {
      logVoiceError(`Web Audio start failed url=${url}`, err);
      finish(false);
    }
  });
}

function speakTtsAndWait(
  config: PublicVoiceCallouts,
  number: number,
  userEnabled: boolean,
  gen: number
): Promise<boolean> {
  if (!userEnabled || !isUserVoiceEnabled() || !config.enabled) return Promise.resolve(false);
  if (typeof window === "undefined" || !window.speechSynthesis) {
    logVoiceError("TTS unavailable");
    return Promise.resolve(false);
  }
  const letter = letterForNumber(number);
  const text =
    config.callStyle === "number-only" ? String(number) : `${letter} ${number}`;
  logVoiceAccess(`tts:${text}`, "tts-fallback");
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.volume = Math.max(0, Math.min(1, (config.volume ?? 100) / 100));
  utterance.rate = 1;
  return new Promise((resolve) => {
    let settled = false;
    const done = (played: boolean) => {
      if (settled) return;
      settled = true;
      resolve(played && !isCancelled(gen));
    };
    utterance.onend = () => done(true);
    utterance.onerror = (ev) => {
      logVoiceError(`TTS failed text=${text}`, ev);
      done(false);
    };
    window.speechSynthesis.speak(utterance);
    window.setTimeout(() => done(true), 3_000);
  });
}

async function tryPlayUrls(
  config: PublicVoiceCallouts,
  urls: string[],
  userEnabled: boolean,
  gen: number,
  numberForTts?: number
): Promise<boolean> {
  if (!userEnabled || !config.enabled || !isUserVoiceEnabled() || urls.length === 0) return false;

  if (isVerySlowNetwork() && numberForTts != null) {
    emitVoiceStatus({ state: "fallback", number: numberForTts });
    return speakTtsAndWait(config, numberForTts, userEnabled, gen);
  }

  await unlockVoiceAudio();
  const volume = config.volume ?? 100;
  const failures: string[] = [];
  const startedAt = performance.now();
  if (numberForTts != null) emitVoiceStatus({ state: "loading", number: numberForTts });

  for (const url of urls) {
    if (isCancelled(gen)) return false;
    const remainingMs = AUDIO_FAILOVER_TIMEOUT_MS - (performance.now() - startedAt);
    if (numberForTts != null && remainingMs <= 0) break;
    logVoiceAccess(url, "play");

    if (
      await playWebAudioClip(url, volume, gen, {
        retries: 0,
        timeoutMs: Math.max(250, Math.floor(remainingMs || AUDIO_LOAD_TIMEOUT_MS)),
      })
    ) {
      if (numberForTts != null) emitVoiceStatus({ state: "idle", number: null });
      return true;
    }
    failures.push(`${url} (web-audio)`);

    if (numberForTts != null && performance.now() - startedAt >= AUDIO_FAILOVER_TIMEOUT_MS) break;

    if (await playHtml5Audio(url, volume, gen, Math.max(250, AUDIO_FAILOVER_TIMEOUT_MS - (performance.now() - startedAt)))) {
      if (numberForTts != null) emitVoiceStatus({ state: "idle", number: null });
      return true;
    }
    failures.push(`${url} (html5)`);
  }

  if (numberForTts != null) {
    emitVoiceStatus({ state: "fallback", number: numberForTts });
    if (await speakTtsAndWait(config, numberForTts, userEnabled, gen)) return true;
    failures.push("tts");
    emitVoiceStatus({ state: "silent", number: numberForTts });
  }

  logVoiceError(`playback failed number=${numberForTts ?? "?"}: ${failures.join(" | ")}`);
  return false;
}

function preloadAheadWhilePlaying(config: PublicVoiceCallouts, currentNumber: number): void {
  for (let i = 1; i <= PRELOAD_AHEAD_COUNT; i++) {
    const n = currentNumber + i;
    if (n > 75) break;
    const url = primaryUrlsForNumber(config, n)[0];
    if (url) prefetchClip(url);
  }
}

async function processQueue(): Promise<void> {
  if (queueProcessing) return;
  queueProcessing = true;
  const gen = playGeneration;

  while (playQueue.length > 0 && !isCancelled(gen)) {
    const item = playQueue.shift()!;
    if (!item.userEnabled || !item.config.enabled || !isUserVoiceEnabled()) continue;

    await unlockVoiceAudio();

    if (item.kind === "number") {
      preloadAheadWhilePlaying(item.config, item.number);
      const urls = await urlsForPlayback(item.config, item.number);
      logVoiceAccess(
        urls[0] ?? `number:${item.number}`,
        "call",
        `number=${item.number} urls=${urls.length}`
      );
      await tryPlayUrls(item.config, urls, item.userEnabled, gen, item.number);
      continue;
    }

    const urls = eventCalloutUrls(item.config, item.eventId);
    await tryPlayUrls(item.config, urls, item.userEnabled, gen);
  }

  queueProcessing = false;
  if (playQueue.length > 0 && !isCancelled(gen)) void processQueue();
}

function enqueueItem(item: QueueItem, priority = false): void {
  if (priority) playQueue.unshift(item);
  else playQueue.push(item);
  void processQueue();
}

/** Warm cache for a single number's primary clip (background fetch, no playback side effects). */
export function warmCalloutClip(config: PublicVoiceCallouts, number: number): void {
  if (!config.enabled || number < 1 || number > 75) return;
  const url = primaryUrlsForNumber(config, number)[0];
  if (url) prefetchClip(url);
}

/** Preload the next N likely numbers after the last call. */
export function preloadUpcomingClips(config: PublicVoiceCallouts, lastCalled: number | null): void {
  if (!config.enabled) return;
  const start = lastCalled != null ? lastCalled + 1 : 1;
  const schedule =
    typeof requestIdleCallback === "function"
      ? (fn: () => void) => requestIdleCallback(fn, { timeout: 2000 })
      : (fn: () => void) => window.setTimeout(fn, 0);

  schedule(() => {
    for (let i = 0; i < PRELOAD_AHEAD_COUNT; i++) {
      const n = ((start - 1 + i) % 75) + 1;
      warmCalloutClip(config, n);
    }
    if (!isSlowNetwork()) {
      for (const eventId of ["bingo", "out"] as const) {
        const url = eventCalloutUrls(config, eventId)[0];
        if (url) prefetchClip(url);
      }
    }
  });
}

export function stopNumberCallout(): void {
  playGeneration += 1;
  playQueue.length = 0;
  queueProcessing = false;
  stopCurrentPlayback();
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

export function playNumberCallout(
  config: PublicVoiceCallouts | null | undefined,
  number: number,
  userEnabled = true
): void {
  if (!config || !number || !userEnabled || !config.enabled || !isUserVoiceEnabled()) return;
  void unlockVoiceAudio();
  enqueueItem({ kind: "number", number, config, userEnabled });
}

export function playEventCallout(
  config: PublicVoiceCallouts | null | undefined,
  eventId: VoiceEventId,
  userEnabled = true
): void {
  if (!config?.enabled || !userEnabled || !isUserVoiceEnabled()) return;
  if (eventId === "bingo" && config.announceBingo === false) return;
  if (eventId === "out" && config.announceOut === false) return;
  enqueueItem({ kind: "event", eventId, config, userEnabled }, true);
}

export function voiceCalloutsFromStatus(
  status: Pick<PlatformStatus, "voiceCallouts"> | null | undefined
): PublicVoiceCallouts {
  const v = status?.voiceCallouts;
  if (!v) return loadCachedVoiceConfig() ?? DEFAULT_VOICE_CALLOUTS;
  const gender = v.activeGender === "female" ? "female" : "male";
  const config: PublicVoiceCallouts = {
    ...DEFAULT_VOICE_CALLOUTS,
    ...v,
    voiceSource: "human",
    voiceSourceMode: "human",
    activeGender: gender,
    activeVoiceId: gender === "female" ? "human-female" : "human-male",
    announceBingo: v.announceBingo !== false,
    announceOut: v.announceOut !== false,
    audioBasePath: v.audioBasePath || `/audio/human/${gender}`,
    amharicAudioBasePath: v.amharicAudioBasePath || `/audio/amharic/${gender}`,
  };
  saveCachedVoiceConfig(config);
  return config;
}

export function getInitialVoiceCallouts(): PublicVoiceCallouts {
  return loadCachedVoiceConfig() ?? DEFAULT_VOICE_CALLOUTS;
}

/** Dev/test helper — call from console: `testNumberCallout(49)` for G49. */
export function testNumberCallout(number = 49): void {
  const config = getInitialVoiceCallouts();
  console.log(`[voice] test call number=${number} urls=`, calloutUrls(config, number));
  playNumberCallout(config, number, true);
}

if (typeof window !== "undefined") {
  (window as Window & { testNumberCallout?: typeof testNumberCallout }).testNumberCallout =
    testNumberCallout;
  const unlockOnce = () => {
    void unlockVoiceAudio();
  };
  document.addEventListener("pointerdown", unlockOnce, { once: true, passive: true });
  document.addEventListener("touchstart", unlockOnce, { once: true, passive: true });
}
