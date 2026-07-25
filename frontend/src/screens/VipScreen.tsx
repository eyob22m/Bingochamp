import { useState } from "react";

import { AppHeader } from "../components/AppHeader";

import { useLanguage } from "../i18n/LanguageContext";

interface VipScreenProps {
  onProfileClick?: () => void;
  profileActive?: boolean;
}

export function VipScreen({ onProfileClick, profileActive }: VipScreenProps) {
  const { t } = useLanguage();
  const [toast, setToast] = useState(false);

  const handleUpgrade = () => {
    setToast(true);
    setTimeout(() => setToast(false), 2500);
  };

  return (
    <div className="flex flex-col pb-28">
      <AppHeader
        showStatus={false}
        onProfileClick={onProfileClick}
        profileActive={profileActive}
      />

      {toast && (
        <div className="mx-4 mb-2 rounded-xl border border-gold/30 bg-gold/10 px-4 py-2 text-center text-xs font-medium text-gold">
          {t("vipSoon")}
        </div>
      )}

      <div className="flex flex-1 flex-col items-center px-4 pt-8 text-center">
        <div className="relative mb-8">
          <div className="flex h-28 w-28 items-center justify-center rounded-3xl border-2 border-gold/40 bg-gradient-to-br from-gold/20 to-amber-600/5 shadow-[0_0_60px_rgba(245,184,0,0.2)]">
            <span className="text-5xl">💎</span>
          </div>
          <div className="absolute -inset-4 rounded-3xl bg-gold/5 blur-2xl" />
        </div>

        <h2 className="text-2xl font-black text-gold">{t("vipRoom")}</h2>
        <p className="mt-2 max-w-xs text-sm text-muted">{t("vipDesc")}</p>

        <div className="mt-8 grid w-full max-w-sm grid-cols-3 gap-3">
          {[
            { label: "50 ETB", sub: "Stake" },
            { label: "90%", sub: "Payout" },
            { label: "VIP", sub: "Badge" },
          ].map((item) => (
            <div key={item.sub} className="glass-card p-3 text-center">
              <p className="text-sm font-black text-heading">{item.label}</p>
              <p className="text-[9px] text-subtle">{item.sub}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={handleUpgrade}
          className="mt-10 w-full max-w-sm rounded-2xl bg-gradient-to-r from-gold to-amber-500 py-4 text-base font-black text-slate-900 shadow-gold transition hover:brightness-110 active:scale-[0.98]"
        >
          {t("upgradeVip")}
        </button>
      </div>
    </div>
  );
}
