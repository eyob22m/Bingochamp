import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../lib/theme";
import { useVoicePreference } from "../lib/voicePreference";
import { cn } from "../lib/utils";

interface VoiceThemeControlsProps {
  className?: string;
  buttonClassName?: string;
  size?: "sm" | "md";
  showTheme?: boolean;
}

export function VoiceThemeControls({
  className,
  buttonClassName,
  size = "md",
  showTheme = true,
}: VoiceThemeControlsProps) {
  const { t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { voiceEnabled, toggleVoice } = useVoicePreference();

  const dim = size === "sm" ? "h-8 w-8" : "h-9 w-9";
  const icon = size === "sm" ? 15 : 17;

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <button
        type="button"
        onClick={toggleVoice}
        aria-label={voiceEnabled ? t("voiceOff") : t("voiceOn")}
        aria-pressed={voiceEnabled}
        title={voiceEnabled ? t("voiceOff") : t("voiceOn")}
        className={cn(
          "header-glass-pill flex items-center justify-center text-heading transition hover:bg-white/20 active:scale-95",
          dim,
          buttonClassName
        )}
      >
        {voiceEnabled ? (
          <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none" aria-hidden className="drop-shadow-sm">
            <path
              d="M11 5L6 9H3v6h3l5 4V5z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none" aria-hidden className="drop-shadow-sm">
            <path
              d="M11 5L6 9H3v6h3l5 4V5z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M22 9l-6 6M16 9l6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        )}
      </button>
      {showTheme && (
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className={cn(
            "header-glass-pill flex items-center justify-center text-heading transition hover:bg-white/20 active:scale-95",
            dim,
            buttonClassName
          )}
        >
          {theme === "dark" ? (
            <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none" aria-hidden className="drop-shadow-sm">
              <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="2" />
              <path
                d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none" aria-hidden className="drop-shadow-sm">
              <path
                d="M21 14.5A7.5 7.5 0 1114.5 3a5.5 5.5 0 007.5 11.5z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}
