import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useLanguage } from "../i18n/LanguageContext";
import { prefersReducedMotion } from "../lib/network";
import {
  HEADER_AD_FONT_STACKS,
  HEADER_AD_GRADIENT_CLASSES,
  type PublicHeaderAdsConfig,
  type PublicHeaderAdSlide,
} from "../lib/platformApi";
import { cn } from "../lib/utils";

const TRANSITION_MS = 650;

function headerAdTypographyStyle(config: PublicHeaderAdsConfig): CSSProperties {
  const fontSizePx = config.fontSizePx ?? 13;
  const fontFamily = HEADER_AD_FONT_STACKS[config.fontFamily ?? "plus-jakarta"];
  return {
    "--header-ad-font-size": `${fontSizePx}px`,
    "--header-ad-font-family": fontFamily,
    "--header-ad-icon-size": `${Math.round(fontSizePx * 1.25)}px`,
  } as CSSProperties;
}

function HeaderAdIcon({ children }: { children: ReactNode }) {
  return <span className="header-ad-icon shrink-0 leading-none">{children}</span>;
}

type SlideItem = PublicHeaderAdSlide & { text: string; gradientClass: string };

function toSlideItems(slides: PublicHeaderAdSlide[], lang: "en" | "am"): SlideItem[] {
  return slides
    .map((slide) => ({
      ...slide,
      text: (lang === "am" ? slide.textAm : slide.textEn) || slide.textEn || slide.textAm,
      gradientClass: HEADER_AD_GRADIENT_CLASSES[slide.gradient] ?? HEADER_AD_GRADIENT_CLASSES.cyan,
    }))
    .filter((slide) => slide.text.trim().length > 0);
}

function SlideCopy({ slide, ticker = false }: { slide: SlideItem; ticker?: boolean }) {
  return (
    <span
      className={cn(
        "header-ad-copy inline-flex shrink-0 items-center gap-2",
        ticker ? "px-6" : "max-w-full justify-center px-1"
      )}
    >
      <HeaderAdIcon>{slide.icon}</HeaderAdIcon>
      <span className={ticker ? "whitespace-nowrap" : "line-clamp-2 text-center sm:line-clamp-1"}>
        {slide.text}
      </span>
    </span>
  );
}

function HeaderAdBackground({
  slide,
  className,
}: {
  slide: SlideItem;
  className?: string;
}) {
  return (
    <div
      className={cn("absolute inset-0 bg-gradient-to-r", slide.gradientClass, className)}
      aria-hidden
    />
  );
}

function HeaderAdDots({ count, index }: { count: number; index: number }) {
  if (count <= 1) return null;
  return (
    <div className="pointer-events-none absolute bottom-1 left-1/2 z-[2] flex -translate-x-1/2 gap-1">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1 rounded-full transition-all duration-500 ease-out",
            i === index ? "w-3.5 bg-white/90" : "w-1 bg-white/40"
          )}
        />
      ))}
    </div>
  );
}

function HeaderAdCarousel({
  slides,
  slideIntervalMs,
  fade,
  style,
}: {
  slides: SlideItem[];
  slideIntervalMs: number;
  fade: boolean;
  style: CSSProperties;
}) {
  const [index, setIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState(0);
  const [animating, setAnimating] = useState(false);
  const indexRef = useRef(0);

  const advance = useCallback(() => {
    if (slides.length <= 1) return;
    const cur = indexRef.current;
    const next = (cur + 1) % slides.length;
    indexRef.current = next;
    setPrevIndex(cur);
    setIndex(next);
    setAnimating(true);
  }, [slides.length]);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  useEffect(() => {
    if (slides.length <= 1) return;
    const id = window.setInterval(advance, slideIntervalMs);
    return () => window.clearInterval(id);
  }, [advance, slideIntervalMs, slides.length]);

  useEffect(() => {
    if (!animating) return;
    const id = window.setTimeout(() => setAnimating(false), TRANSITION_MS);
    return () => window.clearTimeout(id);
  }, [animating, index]);

  return (
    <div className="header-ad-banner relative h-full w-full overflow-hidden" style={style} aria-live="polite">
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        {fade ? (
          slides.map((slide, i) => (
            <div
              key={slide.id}
              className={cn(
                "absolute inset-0 bg-gradient-to-r transition-opacity duration-700 ease-out",
                slide.gradientClass,
                i === index ? "opacity-100" : "opacity-0"
              )}
            />
          ))
        ) : (
          slides.map((slide, i) => {
            const isActive = i === index;
            const isLeaving = animating && i === prevIndex && prevIndex !== index;
            const isEntering = animating && isActive && prevIndex !== index;
            return (
              <div
                key={slide.id}
                className={cn(
                  "absolute inset-0 bg-gradient-to-r",
                  slide.gradientClass,
                  isActive && !isEntering && "translate-x-0 opacity-100",
                  isEntering && "animate-header-ad-in",
                  isLeaving && "animate-header-ad-out",
                  !isActive && !isLeaving && "translate-x-full opacity-0"
                )}
              />
            );
          })
        )}
        <div className="header-ad-shine absolute inset-0" aria-hidden />
        {!fade && <HeaderAdDots count={slides.length} index={index} />}
      </div>

      <div className="header-ad-text-track relative z-[1] flex h-full items-center justify-center px-[var(--header-ad-pad-x)]">
        {fade ? (
          slides.map((slide, i) => (
            <div
              key={slide.id}
              className={cn(
                "absolute inset-x-[var(--header-ad-pad-x)] inset-y-0 flex items-center justify-center transition-opacity duration-700 ease-out",
                i === index ? "opacity-100" : "opacity-0"
              )}
            >
              <SlideCopy slide={slide} />
            </div>
          ))
        ) : (
          slides.map((slide, i) => {
            const isActive = i === index;
            const isLeaving = animating && i === prevIndex && prevIndex !== index;
            if (!isActive && !isLeaving) return null;
            return (
              <div
                key={slide.id}
                className={cn(
                  "absolute inset-x-[var(--header-ad-pad-x)] inset-y-0 flex items-center justify-center",
                  isActive && !animating && "translate-x-0 opacity-100",
                  isActive && animating && prevIndex !== index && "animate-header-ad-text-in",
                  isLeaving && "animate-header-ad-text-out"
                )}
              >
                <SlideCopy slide={slide} />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function HeaderAdTicker({ slides, style }: { slides: SlideItem[]; style: CSSProperties }) {
  const primary = slides[0];
  const items = [...slides, ...slides];

  return (
    <div className="header-ad-banner relative h-full w-full overflow-hidden" style={style}>
      <HeaderAdBackground slide={primary} />
      <div className="header-ad-shine absolute inset-0" aria-hidden />
      <div className="header-ad-text-track relative z-[1] flex h-full items-center overflow-hidden">
        <div className="header-ad-ticker flex w-max items-center animate-header-ad-marquee">
          {items.map((slide, i) => (
            <SlideCopy key={`${slide.id}-${i}`} slide={slide} ticker />
          ))}
        </div>
      </div>
    </div>
  );
}

function HeaderAdSingle({ slide, scroll, style }: { slide: SlideItem; scroll: boolean; style: CSSProperties }) {
  return (
    <div className="header-ad-banner relative h-full w-full overflow-hidden" style={style}>
      <HeaderAdBackground slide={slide} />
      <div className="header-ad-shine absolute inset-0" aria-hidden />
      <div className="header-ad-text-track relative z-[1] flex h-full items-center overflow-hidden px-[var(--header-ad-pad-x)]">
        {scroll ? (
          <div className="header-ad-ticker flex w-max items-center animate-header-ad-marquee">
            <SlideCopy slide={slide} ticker />
            <SlideCopy slide={slide} ticker />
          </div>
        ) : (
          <div className="flex w-full items-center justify-center">
            <SlideCopy slide={slide} />
          </div>
        )}
      </div>
    </div>
  );
}

interface HeaderAdSliderProps {
  config: PublicHeaderAdsConfig;
}

export function HeaderAdSlider({ config }: HeaderAdSliderProps) {
  const { lang } = useLanguage();
  const typoStyle = headerAdTypographyStyle(config);
  const reducedMotion = prefersReducedMotion();

  const slides = useMemo(() => toSlideItems(config.slides, lang), [config.slides, lang]);

  if (!config.enabled || config.displayStyle === "hidden" || slides.length === 0) {
    return null;
  }

  const intervalMs = Math.max(2500, config.slideIntervalMs || 4500);
  const useFade = config.displayStyle === "fade" || reducedMotion;
  const useTicker = config.displayStyle === "marquee" && slides.length > 1 && !reducedMotion;
  const shouldRotate =
    slides.length > 1 &&
    config.displayStyle !== "static" &&
    !useTicker;

  if (useTicker) {
    return <HeaderAdTicker slides={slides} style={typoStyle} />;
  }

  if (shouldRotate) {
    return (
      <HeaderAdCarousel
        slides={slides}
        slideIntervalMs={intervalMs}
        fade={useFade}
        style={typoStyle}
      />
    );
  }

  const scrollLongText =
    config.displayStyle === "marquee" ||
    slides[0].text.length > 42 ||
    (config.fontSizePx ?? 13) >= 16;

  return <HeaderAdSingle slide={slides[0]} scroll={scrollLongText && !reducedMotion} style={typoStyle} />;
}
