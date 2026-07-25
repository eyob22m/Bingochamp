import { useMemo } from "react";
import { slideMatchesContext } from "../lib/contentContext";
import { useLiveGameContext } from "../lib/LiveGameContext";
import { DEFAULT_HEADER_ADS } from "../lib/platformApi";
import { usePlatformStatus } from "../lib/PlatformStatusContext";

export function useHeaderAds() {
  const { status, loading, refresh } = usePlatformStatus();
  const { context, lowBalance } = useLiveGameContext();
  const baseConfig = status.headerAds ?? DEFAULT_HEADER_ADS;

  const config = useMemo(() => {
    const slides = baseConfig.slides.filter((slide) =>
      slideMatchesContext(slide, context, lowBalance)
    );
    return { ...baseConfig, slides };
  }, [baseConfig, context, lowBalance]);

  const visible = useMemo(
    () =>
      config.enabled &&
      config.displayStyle !== "hidden" &&
      config.slides.length > 0,
    [config]
  );

  return { config, visible, loading, refresh, context, lowBalance };
}
