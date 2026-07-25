import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/utils";

export function LanguageToggle({ variant = "default" }: { variant?: "default" | "header" }) {
  const { lang, toggleLang } = useLanguage();

  return (
    <button
      type="button"
      onClick={toggleLang}
      aria-label={lang === "en" ? "Switch to Amharic" : "Switch to English"}
      className={cn(
        "flex h-9 items-center gap-1.5 px-2.5 text-[10px] font-black uppercase tracking-wide transition active:scale-95",
        variant === "header"
          ? "header-glass-pill text-heading hover:bg-white/20"
          : "rounded-full border border-border bg-surface-elevated text-muted hover:border-primary/30 hover:text-primary"
      )}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
        <path
          d="M3 12h18M12 3c2.5 3 4 6 4 9s-1.5 6-4 9M12 3c-2.5 3-4 6-4 9s1.5 6 4 9"
          stroke="currentColor"
          strokeWidth="1.75"
        />
      </svg>
      <span>{lang === "en" ? "EN" : "አማ"}</span>
    </button>
  );
}
