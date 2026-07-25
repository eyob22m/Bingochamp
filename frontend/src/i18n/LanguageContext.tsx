import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePlatformStatus } from "../lib/PlatformStatusContext";
import { resolveContentIcon } from "./contentIcons";
import {
  t as translate,
  type Lang,
  type TranslationKey,
} from "./translations";

const STORAGE_KEY = "bingo-champ-lang";

interface LanguageContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  /** Resolves bundled keys and admin-added override keys from the database. */
  t: (key: TranslationKey | string, vars?: Record<string, string | number>) => string;
  icon: (key: string) => string | null;
  contentUpdatedAt: number;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function loadLang(): Lang {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "am" || stored === "en") return stored;
  localStorage.setItem(STORAGE_KEY, "am");
  return "am";
}

function applyVars(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  let out = text;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(`{${k}}`, String(v));
  }
  return out;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { status } = usePlatformStatus();
  const [lang, setLangState] = useState<Lang>(loadLang);
  const overrides = status.miniAppContent?.overrides ?? {};
  const contentUpdatedAt = status.miniAppContent?.updatedAt ?? 0;

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    localStorage.setItem(STORAGE_KEY, next);
    document.documentElement.lang = next === "am" ? "am" : "en";
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "am" ? "am" : "en";
  }, [lang]);

  const toggleLang = useCallback(() => {
    setLang(lang === "en" ? "am" : "en");
  }, [lang, setLang]);

  const t = useCallback(
    (key: TranslationKey | string, vars?: Record<string, string | number>) => {
      // 1) Prefer admin override for the *active* language only.
      const custom = lang === "am" ? overrides[key]?.am : overrides[key]?.en;
      if (custom?.trim()) return applyVars(custom, vars);

      // 2) Bundled UI strings for the active language (never borrow the other lang first).
      const bundled = translate(lang, key, vars);
      const enBundled = translate("en", key, vars);
      if (bundled !== key) return bundled;

      // 3) Admin-only keys (no bundled entry): allow the other language as last resort.
      const other = lang === "am" ? overrides[key]?.en : overrides[key]?.am;
      if (other?.trim()) return applyVars(other, vars);

      return enBundled !== key ? enBundled : key;
    },
    [lang, overrides]
  );

  const icon = useCallback(
    (key: string) => resolveContentIcon(key, overrides),
    [overrides]
  );

  const value = useMemo(
    () => ({ lang, setLang, toggleLang, t, icon, contentUpdatedAt }),
    [lang, setLang, toggleLang, t, icon, contentUpdatedAt]
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used within LanguageProvider");
  return ctx;
}
