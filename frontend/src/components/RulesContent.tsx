import { useMemo, type ReactNode } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import type { TranslationKey } from "../i18n/translations";
import { usePlatformStatus } from "../lib/PlatformStatusContext";

const CUSTOM_RULE_PREFIX = "rulesCustom_";

function isRuleVisible(
  key: string,
  overrides: Record<string, { hidden?: boolean; en?: string; am?: string }>
): boolean {
  return overrides[key]?.hidden !== true;
}

interface RuleBullet {
  key: TranslationKey;
  highlight?: boolean;
}

function RulesList({
  items,
  overrides,
}: {
  items: readonly RuleBullet[];
  overrides: Record<string, { hidden?: boolean }>;
}) {
  const { t } = useLanguage();
  const visibleItems = items.filter((item) => isRuleVisible(item.key, overrides));
  if (visibleItems.length === 0) return null;
  return (
    <ul className="mt-3 space-y-3">
      {visibleItems.map((item) => (
        <li key={item.key} className="flex gap-3 text-sm leading-relaxed text-heading">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
          {item.highlight ? <strong>{t(item.key)}</strong> : <span>{t(item.key)}</span>}
        </li>
      ))}
    </ul>
  );
}

function CustomRulesList({
  keys,
  overrides,
}: {
  keys: readonly string[];
  overrides: Record<string, { hidden?: boolean; en?: string; am?: string }>;
}) {
  const { t } = useLanguage();
  const visibleKeys = keys.filter((key) => isRuleVisible(key, overrides));
  if (visibleKeys.length === 0) return null;
  return (
    <ul className="mt-3 space-y-3">
      {visibleKeys.map((key) => (
        <li key={key} className="flex gap-3 text-sm leading-relaxed text-heading">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
          <span>{t(key as TranslationKey)}</span>
        </li>
      ))}
    </ul>
  );
}

function customRuleKeys(
  category: "lobby" | "after" | "jackpot" | "leaderboard",
  overrides: Record<string, { contexts?: import("../lib/contentContext").ContentGameContext[]; en?: string; am?: string; hidden?: boolean }>
): string[] {
  const prefix = `${CUSTOM_RULE_PREFIX}${category}_`;
  return Object.entries(overrides)
    .filter(([key, entry]) => {
      if (!key.startsWith(prefix)) return false;
      if (entry.hidden) return false;
      if (!entry.en?.trim() && !entry.am?.trim()) return false;
      return true;
    })
    .map(([key]) => key)
    .sort();
}

function RuleSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border-faint bg-surface-elevated/60 p-4">
      <h2 className="text-lg font-black text-heading">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function RulesContent() {
  const { t } = useLanguage();
  const { status } = usePlatformStatus();
  const overrides = status.miniAppContent?.overrides ?? {};
  const rulesEnabled = status.miniAppContent?.rulesEnabled ?? true;

  const customLobbyRules = useMemo(
    () => customRuleKeys("lobby", overrides),
    [overrides]
  );
  const customAfterRules = useMemo(
    () => customRuleKeys("after", overrides),
    [overrides]
  );
  const customJackpotRules = useMemo(
    () => customRuleKeys("jackpot", overrides),
    [overrides]
  );
  const customLeaderboardRules = useMemo(
    () => customRuleKeys("leaderboard", overrides),
    [overrides]
  );

  if (!rulesEnabled) {
    return (
      <div className="py-8 text-center">
        <p className="text-sm text-muted">{t("rulesEmptyForPhase")}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <RuleSection title="📋 Live Game Rules">
        <RulesList
          overrides={overrides}
          items={[
            { key: "rulesItem3", highlight: true },
            { key: "rulesItem4", highlight: true },
            { key: "rulesPattern1" },
            { key: "rulesPattern2" },
            { key: "rulesPattern3" },
            { key: "rulesPattern4" },
            { key: "rulesPatternsIntro", highlight: true },
          ]}
        />
        <CustomRulesList keys={customLobbyRules} overrides={overrides} />
      </RuleSection>

      <RuleSection title="📋 After Round Rules">
        <RulesList
          overrides={overrides}
          items={[
            { key: "rulesItem5", highlight: true },
            { key: "rulesItem6" },
            { key: "rulesPattern5", highlight: true },
          ]}
        />
        <CustomRulesList keys={customAfterRules} overrides={overrides} />
      </RuleSection>

      <RuleSection title="🏆 Leaderboard Rules">
        <RulesList
          overrides={overrides}
          items={[
            { key: "rulesScoreCard", highlight: true },
            { key: "rulesScoreSingleLine", highlight: true },
            { key: "rulesScoreFourCorners", highlight: true },
            { key: "rulesScoreDoubleFull", highlight: true },
            { key: "rulesTournament3", highlight: true },
            { key: "rulesTournament4", highlight: true },
          ]}
        />
        <CustomRulesList keys={customLeaderboardRules} overrides={overrides} />
      </RuleSection>

      <RuleSection title="💰 Jackpot Rules">
        <RulesList
          overrides={overrides}
          items={[
            { key: "jackpotHowItWorks", highlight: true },
            { key: "rulesJackpotReset", highlight: true },
            { key: "jackpotRuleFirst", highlight: true },
            { key: "jackpotRuleSecond", highlight: true },
            { key: "jackpotRuleThird", highlight: true },
          ]}
        />
        <CustomRulesList keys={customJackpotRules} overrides={overrides} />
      </RuleSection>
    </div>
  );
}
