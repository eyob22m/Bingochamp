import { useLanguage } from "../i18n/LanguageContext";

const items = [
  { key: "featureRealtime" as const, tone: "text-secondary" },
  { key: "featureFair" as const, tone: "text-primary" },
  { key: "featureSecure" as const, tone: "text-accent" },
  { key: "featureCommunity" as const, tone: "text-secondary" },
];

export function FeatureHighlights() {
  const { t, icon } = useLanguage();

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(({ key, tone }) => {
        const glyph = icon(key);
        return (
          <div key={key} className="app-card-muted flex flex-col items-center px-2 py-3 text-center">
            {glyph ? <span className={`mb-1.5 text-lg ${tone}`}>{glyph}</span> : null}
            <p className="text-[10px] font-semibold leading-snug text-fg">{t(key)}</p>
          </div>
        );
      })}
    </div>
  );
}
