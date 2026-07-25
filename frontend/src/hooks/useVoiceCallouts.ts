import { useEffect, useRef, useState } from "react";
import { usePlatformStatus } from "../lib/PlatformStatusContext";
import {
  getInitialVoiceCallouts,
  playEventCallout,
  playNumberCallout,
  preloadUpcomingClips,
  subscribeVoicePlayback,
  stopNumberCallout,
  voiceCalloutsFromStatus,
  type PublicVoiceCallouts,
  type VoicePlaybackState,
} from "../lib/voiceCallouts";
import { useVoicePreference } from "../lib/voicePreference";

type ClaimEffect = "idle" | "win" | "false";

/** Loads voice settings and plays callouts for numbers, wins, and eliminations. */
export function useVoiceCallouts(
  lastCalled: number | null,
  calledCount: number,
  claimEffect: ClaimEffect = "idle",
  options?: {
    roomId?: string | null;
    phase?: string | null;
    enabled?: boolean;
  }
) {
  const { voiceEnabled } = useVoicePreference();
  const { status } = usePlatformStatus();
  const configRef = useRef<PublicVoiceCallouts>(getInitialVoiceCallouts());
  const lastPlayedRef = useRef<string | null>(null);
  const prevCalledCountRef = useRef(0);
  const lastEffectRef = useRef<string | null>(null);
  const voiceEnabledRef = useRef(voiceEnabled);
  const roomId = options?.roomId ?? "";
  const phase = options?.phase ?? null;
  const active = options?.enabled !== false;
  const [voiceStatus, setVoiceStatus] = useState<VoicePlaybackState>({
    state: "idle",
    number: null,
  });

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  useEffect(() => {
    configRef.current = voiceCalloutsFromStatus(status);
  }, [status]);

  useEffect(() => subscribeVoicePlayback(setVoiceStatus), []);

  useEffect(() => {
    if (!active || phase === "live" || phase === "ended") return;
    prevCalledCountRef.current = 0;
    lastPlayedRef.current = null;
    stopNumberCallout();
    setVoiceStatus({ state: "idle", number: null });
  }, [active, phase, roomId]);

  useEffect(() => {
    if (!active || phase !== "live") return;
    if (lastCalled == null) return;

    const key = `${roomId}:${lastCalled}`;
    if (lastPlayedRef.current === key) return;

    // Snapshot catch-up — many numbers at once (reconnect); play only the latest.
    const countDelta = calledCount - prevCalledCountRef.current;
    if (countDelta > 1) {
      prevCalledCountRef.current = calledCount;
      lastPlayedRef.current = key;
      playNumberCallout(configRef.current, lastCalled, voiceEnabledRef.current);
      preloadUpcomingClips(configRef.current, lastCalled);
      return;
    }

    if (countDelta < 0) {
      lastPlayedRef.current = null;
    }
    prevCalledCountRef.current = calledCount;
    lastPlayedRef.current = key;
    playNumberCallout(configRef.current, lastCalled, voiceEnabledRef.current);
    preloadUpcomingClips(configRef.current, lastCalled);
  }, [active, lastCalled, calledCount, roomId, phase]);

  useEffect(() => {
    if (!active) return;

    if (claimEffect === "false") {
      const key = `${roomId}:out`;
      if (lastEffectRef.current === key) return;
      lastEffectRef.current = key;
      playEventCallout(configRef.current, "out", voiceEnabledRef.current);
      return;
    }

    // BINGO voice fires when the full winner screen appears, not during the claim window.
    if (claimEffect === "win" && phase === "ended") {
      const key = `${roomId}:bingo-ended`;
      if (lastEffectRef.current === key) return;
      lastEffectRef.current = key;
      playEventCallout(configRef.current, "bingo", voiceEnabledRef.current);
      return;
    }

    if (claimEffect === "idle") {
      lastEffectRef.current = null;
    }
  }, [active, claimEffect, phase, roomId]);

  return voiceStatus;
}
