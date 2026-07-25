import { useEffect, useMemo } from "react";
import {
  getAdaptivePollMs,
  isLowEndDevice,
  isPerfLiteMode,
  isSlowNetwork,
  prefersReducedMotion,
} from "../lib/network";

export function usePerformanceProfile() {
  const profile = useMemo(
    () => ({
      lite: isPerfLiteMode(),
      slowNetwork: isSlowNetwork(),
      reducedMotion: prefersReducedMotion(),
      lowEndDevice: isLowEndDevice(),
    }),
    []
  );

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("perf-lite", profile.lite);
    root.classList.toggle("motion-safe-off", profile.reducedMotion);
  }, [profile.lite, profile.reducedMotion]);

  return {
    ...profile,
    adaptivePollMs: (baseMs: number) => getAdaptivePollMs(baseMs),
  };
}
