import { useEffect, useState } from "react";

import { LanguageToggle } from "./LanguageToggle";
import { HeaderAdSlider } from "./HeaderAdSlider";
import { JackpotProgressBanner } from "./JackpotProgressBanner";
import { ProfileAvatar } from "./ProfileAvatar";
import { VoiceThemeControls } from "./VoiceThemeControls";
import { useHeaderAds } from "../hooks/useHeaderAds";
import { useTelegram } from "../hooks/useTelegram";
import { useLanguage } from "../i18n/LanguageContext";
import type { JackpotStatus } from "../lib/jackpotApi";
import { cn } from "../lib/utils";

const TITLE_INITIAL_DELAY_MS = 30_000;
const TITLE_SHOW_MS = 2000;
const TITLE_HIDE_MS = 30_000;

interface AppHeaderProps {
  connected?: boolean;
  showStatus?: boolean;
  showThemeToggle?: boolean;
  jackpotStatus?: JackpotStatus | null;
  onProfileClick?: () => void;
  profileActive?: boolean;
}

export function AppHeader({
  onProfileClick,
  profileActive = false,
  showThemeToggle = false,
  jackpotStatus = null,
}: AppHeaderProps) {
  const { t } = useLanguage();
  const { user, displayName } = useTelegram();
  const { config: headerAds, visible: headerAdsVisible } = useHeaderAds();
  const [titleVisible, setTitleVisible] = useState(false);

  useEffect(() => {
    let showTimer: ReturnType<typeof setTimeout>;
    let hideTimer: ReturnType<typeof setTimeout>;

    const startShowCycle = () => {
      setTitleVisible(true);
      hideTimer = setTimeout(() => {
        setTitleVisible(false);
        showTimer = setTimeout(startShowCycle, TITLE_HIDE_MS);
      }, TITLE_SHOW_MS);
    };

    const initialTimer = setTimeout(startShowCycle, TITLE_INITIAL_DELAY_MS);
    return () => {
      clearTimeout(initialTimer);
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  const avatar = (
    <div className="header-glass p-0.5">
      <ProfileAvatar
        name={displayName}
        photoUrl={user?.photoUrl}
        active={profileActive}
      />
    </div>
  );

  const showJackpotInHeader = Boolean(jackpotStatus?.enabled);

  return (
    <header className="sticky top-0 z-30 border-b border-border-faint bg-surface/95 backdrop-blur-md supports-[backdrop-filter]:bg-surface/80">
      {headerAdsVisible && (
        <div className="header-ad-shell relative isolate border-b border-white/10">
          <HeaderAdSlider
            key={headerAds.slides.map((s) => s.id).join(",")}
            config={headerAds}
          />
        </div>
      )}

      <div className="relative flex items-center gap-2 px-[var(--content-gutter)] py-2.5 sm:gap-2.5 sm:py-3">
        <div className="flex shrink-0 items-center gap-2.5">
          {onProfileClick ? (
            <button
              type="button"
              onClick={onProfileClick}
              aria-label={t("navProfile")}
              aria-pressed={profileActive}
              className="shrink-0 rounded-xl transition active:scale-95"
            >
              {avatar}
            </button>
          ) : (
            avatar
          )}
          {!showJackpotInHeader && (
            <div
              className={cn(
                "header-glass min-w-0 overflow-hidden transition-all duration-500 ease-in-out",
                titleVisible
                  ? "max-w-[11rem] translate-x-0 px-3 py-1.5 opacity-100"
                  : "max-w-0 -translate-x-1 px-0 py-1.5 opacity-0"
              )}
              aria-hidden={!titleVisible}
            >
              <p className="header-glass-text truncate text-base font-black tracking-tight text-heading">
                {t("appName")}
              </p>
            </div>
          )}
        </div>

        {showJackpotInHeader && (
          <JackpotProgressBanner status={jackpotStatus} variant="header" className="min-w-0 flex-1" />
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <VoiceThemeControls size="sm" showTheme={showThemeToggle} />
          <LanguageToggle variant="header" />
        </div>
      </div>
    </header>
  );
}
