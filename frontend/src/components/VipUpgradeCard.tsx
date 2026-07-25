import { useLanguage } from "../i18n/LanguageContext";

interface VipUpgradeCardProps {
  onUpgrade?: () => void;
}

export function VipUpgradeCard({ onUpgrade }: VipUpgradeCardProps) {
  const { t } = useLanguage();

  return (
    <div className="app-card overflow-hidden p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-xl dark:shadow-glow-accent-sm">
          👑
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-heading">{t("vipRoom")}</p>
          <p className="text-xs leading-relaxed text-muted">{t("vipDesc")}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onUpgrade}
        className="btn-primary mt-4 w-full"
      >
        {t("upgradeVip")}
      </button>
    </div>
  );
}
