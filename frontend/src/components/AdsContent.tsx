import { useMemo } from "react";

import { useLanguage } from "../i18n/LanguageContext";
import { slideMatchesContext } from "../lib/contentContext";
import { useLiveGameContext } from "../lib/LiveGameContext";
import { DEFAULT_HEADER_ADS, HEADER_AD_GRADIENT_CLASSES } from "../lib/platformApi";
import { usePlatformStatus } from "../lib/PlatformStatusContext";

export function AdsContent() {
  const { t, lang } = useLanguage();
  const { status, loading, refresh } = usePlatformStatus();
  const { context, lowBalance } = useLiveGameContext();
  const profileAds = status.headerAds ?? DEFAULT_HEADER_ADS;

  const slides = useMemo(
    () =>
      profileAds.slides
        .filter((slide) => slideMatchesContext(slide, context, lowBalance))
        .map((slide) => ({
          ...slide,
          text: (lang === "am" ? slide.textAm : slide.textEn) || slide.textEn || slide.textAm,
          gradientClass: HEADER_AD_GRADIENT_CLASSES[slide.gradient],
        })),
    [context, lang, lowBalance, profileAds.slides]
  );

  const contextLabel = t(`rulesContext_${context}` as import("../i18n/translations").TranslationKey);

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-black text-heading">{t("adsTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("adsSubtitle")}</p>
          <p className="mt-2 inline-flex rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-accent">
            {contextLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="shrink-0 rounded-full bg-primary/15 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-primary ring-1 ring-primary/25 transition hover:bg-primary/25"
        >
          {t("adsRefresh")}
        </button>
      </div>

      {loading && slides.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">{t("connecting")}</p>
      ) : slides.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">{t("adsEmptyForPhase")}</p>
      ) : (
        <div className="space-y-3">
          {slides.map((slide) => (
            <article
              key={slide.id}
              className={`overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-r p-4 shadow-lg ${slide.gradientClass}`}
            >
              <div className="flex items-start gap-3">
                <span className="text-3xl leading-none" aria-hidden>
                  {slide.icon}
                </span>
                <p className="text-base font-bold leading-snug text-white drop-shadow-sm">{slide.text}</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
