import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { stopNumberCallout, unlockVoiceAudio } from "./voiceCallouts";

interface VoicePreferenceValue {
  voiceEnabled: boolean;
  setVoiceEnabled: (on: boolean) => void;
  toggleVoice: () => void;
}

const VoicePreferenceContext = createContext<VoicePreferenceValue | null>(null);
const STORAGE_KEY = "bingo-voice-enabled";

function resolveInitialVoiceEnabled(): boolean {
  if (typeof window === "undefined") return true;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "0" || stored === "false") return false;
  if (stored === "1" || stored === "true") return true;
  return true;
}

export function VoicePreferenceProvider({ children }: { children: ReactNode }) {
  const [voiceEnabled, setVoiceEnabledState] = useState(resolveInitialVoiceEnabled);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, voiceEnabled ? "1" : "0");
    if (!voiceEnabled) stopNumberCallout();
  }, [voiceEnabled]);

  const setVoiceEnabled = useCallback((on: boolean) => {
    if (on) void unlockVoiceAudio();
    setVoiceEnabledState(on);
  }, []);
  const toggleVoice = useCallback(() => {
    setVoiceEnabledState((on) => {
      if (!on) void unlockVoiceAudio();
      return !on;
    });
  }, []);

  const value = useMemo(
    () => ({ voiceEnabled, setVoiceEnabled, toggleVoice }),
    [voiceEnabled, setVoiceEnabled, toggleVoice]
  );

  return (
    <VoicePreferenceContext.Provider value={value}>{children}</VoicePreferenceContext.Provider>
  );
}

export function useVoicePreference() {
  const ctx = useContext(VoicePreferenceContext);
  if (!ctx) throw new Error("useVoicePreference outside VoicePreferenceProvider");
  return ctx;
}
