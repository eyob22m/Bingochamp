import { useMemo } from "react";
import { usePlatformStatus } from "../lib/PlatformStatusContext";
import {
  DEFAULT_PUBLIC_WIN_PATTERNS,
  type PublicWinPattern,
} from "../lib/winPatterns";

export function useWinPatterns(): PublicWinPattern[] {
  const { status } = usePlatformStatus();
  return useMemo(
    () =>
      status.winPatterns?.length ? status.winPatterns : DEFAULT_PUBLIC_WIN_PATTERNS,
    [status.winPatterns]
  );
}
