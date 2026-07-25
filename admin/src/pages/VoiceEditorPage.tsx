import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Mic2,
  Play,
  Search,
  Save,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { getApiBase } from "../lib/apiBase";
import { useToast } from "../lib/toast";
import { useConfirm } from "../lib/confirm";
import { usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Label,
  LoadingPage,
  PageHeader,
  Select,
} from "../components/ui";

type VoiceGender = "male" | "female";
type VoiceCallStyle = "letter-number" | "number-only";
type VoiceSource = "human";
type VoiceStylePreset = "natural" | "warm" | "clear" | "hall" | "energetic" | "custom";
type EditorTab = "human" | "playback";

interface VoiceProfileSettings {
  id: string;
  label: string;
  voiceId: string;
  gender: VoiceGender;
  audioFolder: string;
  rate: number;
  pitch: number;
  volume: number;
  stylePreset: VoiceStylePreset;
}

interface VoiceCalloutsSettings {
  enabled: boolean;
  voiceSource: VoiceSource;
  activeVoiceId: string;
  activeGender: VoiceGender;
  callStyle: VoiceCallStyle;
  announceBingo: boolean;
  announceOut: boolean;
  voices: VoiceProfileSettings[];
  male: VoiceProfileSettings;
  female: VoiceProfileSettings;
}

interface HumanStatus {
  total: number;
  presentCount: number;
  missingCount: number;
  complete: boolean;
  present: { stem: string; file: string; script: string }[];
  missing: { stem: string; script: string }[];
  audioBasePath: string;
  revision?: number;
}

const DEFAULT_VOICES: VoiceProfileSettings[] = [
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

const DEFAULT_SETTINGS: VoiceCalloutsSettings = {
  enabled: true,
  voiceSource: "human",
  activeVoiceId: "human-male",
  activeGender: "male",
  callStyle: "letter-number",
  announceBingo: true,
  announceOut: true,
  voices: DEFAULT_VOICES,
  male: DEFAULT_VOICES.find((v) => v.id === "human-male")!,
  female: DEFAULT_VOICES.find((v) => v.id === "human-female")!,
};

function pickRecorderMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder !== "undefined") {
    if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
      return { mimeType: "audio/webm;codecs=opus", ext: "webm" };
    }
    if (MediaRecorder.isTypeSupported("audio/webm")) {
      return { mimeType: "audio/webm", ext: "webm" };
    }
    if (MediaRecorder.isTypeSupported("audio/mp4")) {
      return { mimeType: "audio/mp4", ext: "m4a" };
    }
  }
  return { mimeType: "", ext: "webm" };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

const HUMAN_CLIP_EXTS = ["mp3", "wav", "ogg", "webm", "m4a"] as const;

function normalizeClipStem(raw: string): string {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "bingo" || lower === "out") return lower;
  return trimmed.replace(/\s/g, "").replace(/-/g, "").toUpperCase();
}

function mediaOrigin(): string {
  return getApiBase() || (typeof window !== "undefined" ? window.location.origin : "");
}

async function buildPlaybackUrls(
  gender: VoiceGender,
  stem: string,
  file: string | undefined,
  cacheQ: string
): Promise<string[]> {
  const normalizedStem = normalizeClipStem(stem);
  const origin = mediaOrigin();
  const seen = new Set<string>();
  const urls: string[] = [];

  const pushPath = (path: string) => {
    const abs = path.startsWith("http") ? path : `${origin}${path.startsWith("/") ? path : `/${path}`}`;
    const withQ = abs.includes("?") ? abs : `${abs}${cacheQ}`;
    if (seen.has(withQ)) return;
    seen.add(withQ);
    urls.push(withQ);
  };

  try {
    const resolved = await api.resolveVoiceClip(gender, normalizedStem);
    console.log(
      `[voice-play] resolve stem=${normalizedStem} file=${resolved.file ?? "none"} url=${resolved.url ?? "none"} path=${resolved.path}`
    );
    if (resolved.url) pushPath(resolved.url);
    for (const tried of resolved.triedUrls ?? []) pushPath(tried);
    if (resolved.file) pushPath(`/audio/human/${gender}/${resolved.file}`);
  } catch (err) {
    console.warn(`[voice-play] resolve failed stem=${normalizedStem}`, err);
  }

  for (const ext of HUMAN_CLIP_EXTS) {
    pushPath(`/audio/human/${gender}/${normalizedStem}.${ext}`);
  }
  if (file) {
    pushPath(`/audio/human/${gender}/${file}`);
    const ext = file.includes(".") ? file.split(".").pop() : "mp3";
    pushPath(`/audio/human/${gender}/${normalizedStem}.${ext}`);
  }

  return urls;
}

function applyPlayback(audio: HTMLAudioElement, profile: VoiceProfileSettings) {
  audio.volume = Math.max(0, Math.min(1, profile.volume / 100));
  // Always natural speed — never stretch pre-rendered clips.
  audio.playbackRate = 1;
}

function mergeSettings(raw?: Partial<VoiceCalloutsSettings>): VoiceCalloutsSettings {
  const activeVoiceId =
    raw?.activeVoiceId === "human-female" ? "human-female" : DEFAULT_SETTINGS.activeVoiceId;
  const active = DEFAULT_VOICES.find((v) => v.id === activeVoiceId) ?? DEFAULT_VOICES[0];
  return {
    ...DEFAULT_SETTINGS,
    enabled: raw?.enabled ?? DEFAULT_SETTINGS.enabled,
    voiceSource: "human",
    activeVoiceId: active.id,
    activeGender: active.gender,
    callStyle:
      raw?.callStyle === "number-only" ? "number-only" : DEFAULT_SETTINGS.callStyle,
    announceBingo: raw?.announceBingo ?? DEFAULT_SETTINGS.announceBingo,
    announceOut: raw?.announceOut ?? DEFAULT_SETTINGS.announceOut,
    voices: DEFAULT_VOICES.map((base) => ({ ...base })),
    male: DEFAULT_VOICES.find((v) => v.id === "human-male")!,
    female: DEFAULT_VOICES.find((v) => v.id === "human-female")!,
  };
}

export function VoiceEditorPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canWrite = can("*");
  const canRead = can("games.read") || can("*");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [activeStatusLoading, setActiveStatusLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<EditorTab>("human");
  const [settings, setSettings] = useState<VoiceCalloutsSettings>(DEFAULT_SETTINGS);
  const [recordingGender, setRecordingGender] = useState<VoiceGender>("male");
  const [savedSettingsSignature, setSavedSettingsSignature] = useState("");
  const [humanStatus, setHumanStatus] = useState<HumanStatus | null>(null);
  const [activeVoiceStatus, setActiveVoiceStatus] = useState<HumanStatus | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [recordingStem, setRecordingStem] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [clipQuery, setClipQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioEndedHandlerRef = useRef<((this: HTMLAudioElement, ev: Event) => void) | null>(null);
  const audioErrorHandlerRef = useRef<((this: HTMLAudioElement, ev: Event) => void) | null>(null);
  const playingKeyRef = useRef<string | null>(null);
  const playTokenRef = useRef(0);
  const playInFlightRef = useRef<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const discardRecordingRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadStemRef = useRef<string | null>(null);
  const statusRequestRef = useRef(0);

  const activeVoice = useMemo(
    () => settings.voices.find((v) => v.id === settings.activeVoiceId) ?? settings.voices[0],
    [settings]
  );

  const settingsSignature = useMemo(
    () =>
      JSON.stringify({
        enabled: settings.enabled,
        activeVoiceId: settings.activeVoiceId,
        callStyle: settings.callStyle,
        announceBingo: settings.announceBingo,
        announceOut: settings.announceOut,
      }),
    [settings]
  );
  const isDirty = savedSettingsSignature !== "" && settingsSignature !== savedSettingsSignature;

  const loadHumanStatus = useCallback(async (gender: VoiceGender, callStyle: VoiceCallStyle) => {
    const requestId = ++statusRequestRef.current;
    setStatusLoading(true);
    try {
      const status = await api.humanVoiceStatus(gender, callStyle);
      if (requestId === statusRequestRef.current) {
        setHumanStatus(status as HumanStatus);
      }
    } finally {
      if (requestId === statusRequestRef.current) setStatusLoading(false);
    }
  }, []);

  const loadActiveVoiceStatus = useCallback(async (gender: VoiceGender, callStyle: VoiceCallStyle) => {
    setActiveStatusLoading(true);
    try {
      const status = await api.humanVoiceStatus(gender, callStyle);
      setActiveVoiceStatus(status as HumanStatus);
    } finally {
      setActiveStatusLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.voiceSettings();
      const next = mergeSettings(data.voiceCallouts as VoiceCalloutsSettings | undefined);
      setSettings(next);
      setRecordingGender(next.activeGender);
      setSavedSettingsSignature(
        JSON.stringify({
          enabled: next.enabled,
          activeVoiceId: next.activeVoiceId,
          callStyle: next.callStyle,
          announceBingo: next.announceBingo,
          announceOut: next.announceOut,
        })
      );
      await Promise.all([
        loadHumanStatus(next.activeGender, next.callStyle),
        loadActiveVoiceStatus(next.activeGender, next.callStyle),
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load voice settings";
      setLoadError(message);
      push("error", message);
    } finally {
      setLoading(false);
    }
  }, [loadActiveVoiceStatus, loadHumanStatus, push]);

  useEffect(() => {
    void load();
    return () => {
      audioRef.current?.pause();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        discardRecordingRef.current = true;
        recorder.stop();
      }
    };
  }, [load]);

  useEffect(() => {
    void loadHumanStatus(recordingGender, settings.callStyle).catch(() => undefined);
  }, [recordingGender, settings.callStyle, loadHumanStatus]);

  useEffect(() => {
    void loadActiveVoiceStatus(activeVoice.gender, settings.callStyle).catch(() => undefined);
  }, [activeVoice.gender, settings.callStyle, loadActiveVoiceStatus]);

  useEffect(() => {
    if (!recordingStem) {
      setRecordingSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const id = window.setInterval(
      () => setRecordingSeconds(Math.max(1, Math.floor((Date.now() - startedAt) / 1000))),
      250
    );
    return () => window.clearInterval(id);
  }, [recordingStem]);

  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const selectVoice = (id: string) => {
    setSettings((prev) => {
      const active = prev.voices.find((v) => v.id === id) ?? prev.voices[0];
      return { ...prev, activeVoiceId: active.id, activeGender: active.gender };
    });
  };

  const unbindAudioHandlers = (audio: HTMLAudioElement) => {
    if (audioEndedHandlerRef.current) {
      audio.removeEventListener("ended", audioEndedHandlerRef.current);
      audioEndedHandlerRef.current = null;
    }
    if (audioErrorHandlerRef.current) {
      audio.removeEventListener("error", audioErrorHandlerRef.current);
      audioErrorHandlerRef.current = null;
    }
  };

  const resetAudioElement = (audio: HTMLAudioElement) => {
    audio.pause();
    audio.currentTime = 0;
  };

  const stopAudio = () => {
    playTokenRef.current += 1;
    const audio = audioRef.current;
    if (audio) {
      unbindAudioHandlers(audio);
      resetAudioElement(audio);
    }
    playingKeyRef.current = null;
    playInFlightRef.current = null;
    setPlayingKey(null);
  };

  const playHumanClip = async (stem: string, file?: string, gender = recordingGender) => {
    const normalizedStem = normalizeClipStem(stem);
    const key = `human-${gender}-${normalizedStem}`;
    const audio = audioRef.current;
    if (playingKeyRef.current === key && audio && !audio.paused && !audio.ended) {
      return;
    }
    if (playInFlightRef.current === key) {
      return;
    }
    playInFlightRef.current = key;
    stopAudio();
    const token = playTokenRef.current;
    const revision =
      (gender === recordingGender ? humanStatus?.revision : activeVoiceStatus?.revision) ??
      humanStatus?.revision;
    const cacheQ = revision ? `?v=${revision}` : `?t=${Date.now()}`;
    let urls: string[] = [];
    try {
      urls = await buildPlaybackUrls(gender, normalizedStem, file, cacheQ);
    } finally {
      if (playInFlightRef.current === key) playInFlightRef.current = null;
    }
    if (token !== playTokenRef.current) return;
    console.log(`[voice-play] stem=${normalizedStem} gender=${gender} urls=${urls.join(" | ")}`);
    playingKeyRef.current = key;
    setPlayingKey(key);
    let index = 0;
    const tryPlay = async () => {
      if (token !== playTokenRef.current) return;
      if (index >= urls.length) {
        stopAudio();
        push("error", `Missing recording: ${normalizedStem}`);
        return;
      }
      let player = audioRef.current;
      if (!player) {
        player = new Audio();
        audioRef.current = player;
      } else {
        unbindAudioHandlers(player);
        resetAudioElement(player);
      }
      applyPlayback(player, activeVoice);
      player.src = urls[index];
      player.load();
      const onEnded = () => {
        if (token !== playTokenRef.current) return;
        stopAudio();
      };
      const onError = () => {
        if (token !== playTokenRef.current) return;
        console.warn(`[voice-play] failed url=${urls[index]}`);
        unbindAudioHandlers(player);
        resetAudioElement(player);
        index += 1;
        void tryPlay();
      };
      audioEndedHandlerRef.current = onEnded;
      audioErrorHandlerRef.current = onError;
      player.addEventListener("ended", onEnded);
      player.addEventListener("error", onError);
      try {
        await player.play();
      } catch {
        if (token !== playTokenRef.current) return;
        console.warn(`[voice-play] play() rejected url=${urls[index]}`);
        unbindAudioHandlers(player);
        resetAudioElement(player);
        index += 1;
        void tryPlay();
      }
    };
    await tryPlay();
  };

  const saveClip = async (stem: string, blob: Blob, ext: string) => {
    setUploading(true);
    try {
      const audioBase64 = await blobToBase64(blob);
      const normalizedStem = normalizeClipStem(stem);
      const res = await api.uploadHumanVoice(recordingGender, normalizedStem, {
        ext,
        audioBase64,
        callStyle: settings.callStyle,
      });
      setHumanStatus(res.status as unknown as HumanStatus);
      const savedLabel = res.publicUrl ?? res.file ?? normalizedStem;
      push("success", `Saved ${normalizedStem} as ${res.file} → ${savedLabel}`);
      await playHumanClip(normalizedStem, res.file, recordingGender);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const testClipResolve = async (stem: string, gender = recordingGender) => {
    try {
      const normalizedStem = normalizeClipStem(stem);
      const resolved = await api.resolveVoiceClip(gender, normalizedStem);
      if (!resolved.file || !resolved.url) {
        push("error", `No file found for ${normalizedStem} (tried: ${resolved.triedStems.join(", ")})`);
        return;
      }
      push("info", `${normalizedStem} → ${resolved.url}`);
      await playHumanClip(normalizedStem, resolved.file.replace(/^.*\//, ""), gender);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Resolve test failed");
    }
  };

  const startRecording = async (stem: string) => {
    if (!canWrite) return;
    stopAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { mimeType, ext } = pickRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          chunksRef.current = [];
          setRecordingStem(null);
          return;
        }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setRecordingStem(null);
        void saveClip(stem, blob, ext);
      };
      mediaRecorderRef.current = recorder;
      discardRecordingRef.current = false;
      recorder.start();
      setRecordingStem(stem);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Microphone permission denied");
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    mediaRecorderRef.current = null;
  };

  const cancelRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    discardRecordingRef.current = true;
    recorder.stop();
    mediaRecorderRef.current = null;
  };

  const deleteClip = async (stem: string) => {
    if (!canWrite) return;
    const ok = await confirm({
      title: "Delete voice recording",
      message: `Delete ${stem} from the ${activeVoice.label} pack? Players will fall back or hear no clip until it is replaced.`,
      confirmLabel: "Delete recording",
      variant: "danger",
    });
    if (!ok) return;
    try {
      const res = await api.deleteHumanVoice(recordingGender, stem, settings.callStyle);
      setHumanStatus(res.status as unknown as HumanStatus);
      push("success", `Deleted ${stem}`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Delete failed");
    }
  };

  const onPickFile = (stem: string) => {
    uploadStemRef.current = stem;
    fileInputRef.current?.click();
  };

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const stem = uploadStemRef.current;
    e.target.value = "";
    if (!file || !stem) return;
    const ext = (file.name.split(".").pop() || "mp3").toLowerCase();
    if (!["mp3", "webm", "m4a", "ogg", "wav"].includes(ext)) {
      push("error", "Use MP3, WAV, WebM, M4A, or OGG audio");
      return;
    }
    const nameStem = normalizeClipStem(file.name.replace(/\.[^.]+$/, ""));
    const uploadStem = normalizeClipStem(stem);
    if (nameStem !== uploadStem && nameStem.length >= 2) {
      push("info", `Uploading as ${uploadStem} (file named ${file.name})`);
    }
    if (file.size < 100 || file.size > 6_000_000) {
      push("error", "Audio must be between 100 bytes and 6 MB");
      return;
    }
    await saveClip(stem, file, ext);
  };

  const save = async () => {
    if (!canWrite) return;
    setSaving(true);
    try {
      await api.updateSettings({
        voiceCallouts: {
          ...settings,
          voiceSource: "human",
          activeVoiceId:
            settings.activeVoiceId === "human-female" ? "human-female" : "human-male",
          activeGender: settings.activeVoiceId === "human-female" ? "female" : "male",
          voices: DEFAULT_VOICES,
          male: DEFAULT_VOICES.find((v) => v.id === "human-male")!,
          female: DEFAULT_VOICES.find((v) => v.id === "human-female")!,
        },
      });
      setSavedSettingsSignature(settingsSignature);
      push("success", "Voice settings saved");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const nextMissing = humanStatus?.missing[0] ?? null;
  const progressPct = humanStatus?.total
    ? Math.round((humanStatus.presentCount / humanStatus.total) * 100)
    : 0;
  const requiredMissing = useMemo(
    () =>
      (activeVoiceStatus?.missing ?? []).filter(
        (clip) =>
          (clip.stem !== "bingo" || settings.announceBingo) &&
          (clip.stem !== "out" || settings.announceOut)
      ),
    [activeVoiceStatus, settings.announceBingo, settings.announceOut]
  );
  const activePackReady =
    !settings.enabled || (!activeStatusLoading && activeVoiceStatus !== null && requiredMissing.length === 0);
  const canSave = canWrite && isDirty && !saving && activePackReady;
  const filteredPresent = useMemo(() => {
    const q = clipQuery.trim().toLowerCase();
    if (!q) return humanStatus?.present ?? [];
    return (humanStatus?.present ?? []).filter(
      (clip) => clip.stem.toLowerCase().includes(q) || clip.script.toLowerCase().includes(q)
    );
  }, [clipQuery, humanStatus]);

  if (loading) return <LoadingPage />;
  if (loadError && !humanStatus) return <ErrorState message={loadError} onRetry={() => void load()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voice studio"
        description="Record and manage human voice callouts for numbers, bingo, and out announcements"
        action={
          canWrite ? (
            <Button onClick={() => void save()} disabled={!canSave}>
              <Save className="h-4 w-4" />
              {saving
                ? "Saving…"
                : !isDirty
                  ? "Settings saved"
                  : !activePackReady
                    ? "Pack incomplete"
                    : "Save settings"}
            </Button>
          ) : undefined
        }
      />

      {loadError && humanStatus && (
        <div className="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-fg">
          Refresh error: {loadError}
          <Button size="sm" variant="ghost" className="ml-2" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.webm,.m4a,.ogg,.wav"
        className="hidden"
        onChange={(e) => void onFileSelected(e)}
      />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["human", "Human recordings"],
            ["playback", "Playback"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={tab === id ? "primary" : "secondary"}
            onClick={() => setTab(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge variant={settings.enabled ? "success" : "default"}>
          {settings.enabled ? "Callouts on" : "Callouts off"}
        </Badge>
        <Badge variant="info">{activeVoice.label}</Badge>
        <Badge variant="info">ID: {activeVoice.id}</Badge>
        <Badge variant="info">{activeVoice.voiceId}</Badge>
        {humanStatus && (
          <Badge variant={humanStatus.complete ? "success" : "warning"}>
            {statusLoading ? "Checking pack…" : `Human pack ${humanStatus.presentCount}/${humanStatus.total}`}
          </Badge>
        )}
      </div>

      {settings.enabled && !statusLoading && requiredMissing.length > 0 && (
        <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-fg">
          <p className="font-semibold text-error">Active voice pack is incomplete</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {requiredMissing.length} required clip{requiredMissing.length === 1 ? " is" : "s are"} missing for{" "}
            {activeVoice.label} · {settings.callStyle === "letter-number" ? "letter + number" : "number only"}.
            Saving this active configuration is blocked until the clips are recorded, or the affected callouts are disabled.
          </p>
        </div>
      )}

      {tab === "human" && (
      <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Human pack" subtitle={`Recordings for ${recordingGender} voice`}>
            <div className="mb-3 flex flex-wrap gap-2">
              {DEFAULT_VOICES.map((v) => (
                <Button
                  key={v.id}
                  size="sm"
                  variant={recordingGender === v.gender ? "primary" : "secondary"}
                  disabled={!canRead || uploading || recordingStem !== null}
                  onClick={() => setRecordingGender(v.gender)}
                >
                  {v.label}
                </Button>
              ))}
            </div>
            <div className="mb-3">
              <div className="mb-1 flex justify-between text-xs text-muted">
                <span>Progress</span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
            <p className="text-xs text-muted">
              These recordings are used for every in-game callout, including bingo and out.
            </p>
          </Card>

          <Card className="lg:col-span-2" title="Record next clip" subtitle="Real microphone only">
            {nextMissing ? (
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  Next · {nextMissing.stem}
                </p>
                <p className="mt-2 text-2xl font-black text-fg">{nextMissing.script}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {recordingStem === nextMissing.stem ? (
                    <>
                      <Button variant="primary" onClick={stopRecording} disabled={uploading}>
                        <Square className="h-3.5 w-3.5" />
                        Stop & save · {recordingSeconds}s
                      </Button>
                      <Button variant="ghost" onClick={cancelRecording}>
                        <X className="h-3.5 w-3.5" />
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="primary"
                      disabled={!canWrite || uploading || recordingStem !== null}
                      onClick={() => void startRecording(nextMissing.stem)}
                    >
                      <Mic2 className="h-3.5 w-3.5" />
                      Record with mic
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={!canWrite || uploading}
                    onClick={() => onPickFile(nextMissing.stem)}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload file
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm font-medium text-emerald-600">Human pack complete for this gender.</p>
            )}

            {(humanStatus?.missing.length ?? 0) > 1 && (
              <div className="mt-4 rounded-xl border border-border bg-surface-muted/30 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  All missing clips ({humanStatus?.missing.length})
                </p>
                <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
                  {humanStatus?.missing.map((clip) => (
                    <div key={clip.stem} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{clip.stem}</p>
                        <p className="truncate text-[11px] text-muted">{clip.script}</p>
                      </div>
                      {canWrite && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={uploading || recordingStem !== null}
                          onClick={() => void startRecording(clip.stem)}
                          aria-label={`Record ${clip.stem}`}
                        >
                          <Mic2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4">
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <Input
                  value={clipQuery}
                  onChange={(e) => setClipQuery(e.target.value)}
                  placeholder="Find a recorded clip…"
                  className="pl-9"
                />
              </div>
              <div className="grid max-h-80 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredPresent.map((clip) => (
                <div
                  key={clip.stem}
                  className="flex items-center gap-2 rounded-xl border border-border px-3 py-2"
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={playingKey === `human-${recordingGender}-${clip.stem}` ? `Stop ${clip.stem}` : `Play ${clip.stem}`}
                    title={playingKey === `human-${recordingGender}-${clip.stem}` ? `Stop ${clip.stem}` : `Play ${clip.stem}`}
                    onClick={() => void playHumanClip(clip.stem, clip.file, recordingGender)}
                  >
                    {playingKey === `human-${recordingGender}-${clip.stem}` ? (
                      <Square className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold">{clip.stem}</p>
                    <p className="truncate text-[11px] text-muted">{clip.file}</p>
                    <p className="truncate text-[11px] text-subtle">{clip.script}</p>
                  </div>
                  {canWrite && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Test resolve ${clip.stem}`}
                      title={`Test resolve ${clip.stem}`}
                      disabled={uploading || recordingStem !== null}
                      onClick={() => void testClipResolve(clip.stem, recordingGender)}
                    >
                      Test
                    </Button>
                  )}
                  {canWrite && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${clip.stem}`}
                      title={`Delete ${clip.stem}`}
                      disabled={uploading || recordingStem !== null}
                      onClick={() => void deleteClip(clip.stem)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
              {filteredPresent.length === 0 && (
                <p className="py-8 text-center text-sm text-muted sm:col-span-2">No recorded clips match this search.</p>
              )}
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === "playback" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Live game source" subtitle="What players hear in production">
          <div className="space-y-4">
              <div>
                <Label>Active live voice</Label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {DEFAULT_VOICES.map((v) => (
                    <Button
                      key={v.id}
                      size="sm"
                      variant={settings.activeVoiceId === v.id ? "primary" : "secondary"}
                      disabled={!canWrite}
                      onClick={() => selectVoice(v.id)}
                    >
                      {v.label}
                    </Button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-muted">
                  Separate from the recording pack you edit on the Human tab.
                </p>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
                <span className="text-sm font-medium">Enable callouts</span>
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={settings.enabled}
                disabled={!canWrite}
                onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
              />
            </label>

            <div>
                <Label>Voice source</Label>
              <Select value="human" disabled>
                  <option value="human">Human recordings only</option>
              </Select>
            </div>

            <div>
              <Label>Call style</Label>
              <Select
                value={settings.callStyle}
                disabled={!canWrite}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    callStyle: e.target.value as VoiceCallStyle,
                  }))
                }
              >
                <option value="letter-number">Letter + number (B 12)</option>
                <option value="number-only">Number only (12)</option>
              </Select>
            </div>
          </div>
        </Card>

          <Card title="Event voices" subtitle="Win and out-of-play announcements">
            <div className="space-y-3">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
                <span className="text-sm font-medium">Announce bingo win</span>
              <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={settings.announceBingo}
                disabled={!canWrite}
                  onChange={(e) => setSettings((s) => ({ ...s, announceBingo: e.target.checked }))}
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
                <span className="text-sm font-medium">Announce out of play</span>
              <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={settings.announceOut}
                disabled={!canWrite}
                  onChange={(e) => setSettings((s) => ({ ...s, announceOut: e.target.checked }))}
                />
              </label>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={activeVoiceStatus?.missing.some((clip) => clip.stem === "bingo")}
                  onClick={() => void playHumanClip("bingo", undefined, activeVoice.gender)}
                >
                  Preview bingo
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={activeVoiceStatus?.missing.some((clip) => clip.stem === "out")}
                  onClick={() => void playHumanClip("out", undefined, activeVoice.gender)}
                >
                  Preview out
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
