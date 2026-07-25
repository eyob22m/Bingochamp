import { useState } from "react";
import WebApp from "@twa-dev/sdk";

import { AdsContent } from "../components/AdsContent";
import { AppHeader } from "../components/AppHeader";
import { RulesContent } from "../components/RulesContent";
import { SupportChatContent } from "../components/SupportChatContent";
import { useBotLinks } from "../hooks/useBotLinks";
import { useLanguage } from "../i18n/LanguageContext";
import { usePlatformStatus } from "../lib/PlatformStatusContext";
import { openTelegramBotLink } from "../lib/telegram";
import { prepareReferralShare } from "../lib/walletApi";
import type { ProfileSection } from "../types";

interface ReferralStatsProps {
  inviteCount: number;
  totalEarned: number;
  pendingInvites: number;
  bonusEtb: number;
  minDepositEtb: number;
}

interface ProfileScreenProps {
  displayName: string;
  username?: string;
  photoUrl?: string;
  playerId: string | null;
  balance: number;
  totalEarned: number;
  isTelegram: boolean;
  initData: string;
  onProfileClick?: () => void;
  profileActive?: boolean;
  referralLink: string;
  referralStats: ReferralStatsProps | null;
  referralBonusEnabled?: boolean;
  initialSection?: ProfileSection;
}

function TelegramIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M21.5 4.5L2.8 11.2c-.9.35-.9 1.65.05 1.95l4.7 1.4 1.8 5.6c.28.88 1.45 1.05 1.98.3l2.7-3.9 5.1 3.8c.75.55 1.82.13 2.02-.78L22.8 6.2c.22-1.05-.75-1.95-1.3-1.7z"
        fill="currentColor"
      />
      <path d="M9.5 13.5l-.3 4.2 1.6-2.3 3.5 2.6 2.5-8.5-7.3 4z" fill="rgba(255,255,255,0.35)" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
      <path d="M3 12h18M12 3c2.5 2.8 2.5 14.2 0 18M12 3c-2.5 2.8-2.5 14.2 0 18" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RulesNavIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M7 4h10a1 1 0 011 1v14l-4-2.5L10 19V5a1 1 0 00-1-1z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M7 8h6M7 12h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function AdsNavIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="4" y="6" width="16" height="12" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M9 10h6M9 14h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M15 9.5l3 1.5-3 1.5v-3z" fill="currentColor" />
    </svg>
  );
}

function ProfileInfoSection({
  onOpenRules,
  onOpenAds,
  showRules,
}: {
  onOpenRules: () => void;
  onOpenAds: () => void;
  showRules: boolean;
}) {
  const { t, icon } = useLanguage();
  const rulesIcon = icon("navRules");
  const adsIcon = icon("navAds");

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-transparent" />
        <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-subtle">
          {t("profileInfoSection")}
        </span>
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-transparent" />
      </div>

      <div className={`grid gap-2 ${showRules ? "grid-cols-2" : "grid-cols-1"}`}>
        {showRules && (
          <button
            type="button"
            onClick={onOpenRules}
            className="group relative overflow-hidden rounded-xl border border-primary/25 bg-gradient-to-br from-primary/10 via-surface-elevated to-cyan-500/5 p-3 text-left transition active:scale-[0.98] hover:border-primary/40"
          >
            <div className="absolute -right-3 -top-3 h-12 w-12 rounded-full bg-primary/10 blur-xl" />
            <div className="relative">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/20">
                {rulesIcon ? (
                  <span className="text-lg leading-none">{rulesIcon}</span>
                ) : (
                  <RulesNavIcon />
                )}
              </div>
              <p className="text-[11px] font-bold text-heading">{t("navRules")}</p>
              <p className="mt-0.5 text-[9px] leading-snug text-subtle">{t("profileRulesHint")}</p>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAds}
          className="group relative overflow-hidden rounded-xl border border-accent/25 bg-gradient-to-br from-accent/10 via-surface-elevated to-amber-500/5 p-3 text-left transition active:scale-[0.98] hover:border-accent/40"
        >
          <div className="absolute -right-3 -top-3 h-12 w-12 rounded-full bg-accent/10 blur-xl" />
          <div className="relative">
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-accent/15 text-accent ring-1 ring-accent/20">
              {adsIcon ? (
                <span className="text-lg leading-none">{adsIcon}</span>
              ) : (
                <AdsNavIcon />
              )}
            </div>
            <p className="text-[11px] font-bold text-heading">{t("navAds")}</p>
            <p className="mt-0.5 text-[9px] leading-snug text-subtle">{t("profileAdsHint")}</p>
          </div>
        </button>
      </div>
    </div>
  );
}

function AccountOptionsPanel({
  onOpenSupport,
  isTelegram,
}: {
  onOpenSupport: () => void;
  isTelegram: boolean;
}) {
  const { t, lang, toggleLang } = useLanguage();

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-transparent" />
        <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-subtle">
          {t("accountOptions")}
        </span>
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-transparent" />
      </div>

      <button
        type="button"
        onClick={onOpenSupport}
        className="group relative w-full overflow-hidden rounded-2xl border border-[#229ED9]/35 bg-gradient-to-br from-[#229ED9]/25 via-surface-elevated to-sky-950/30 p-3.5 text-left shadow-md shadow-cyan-500/10 transition active:scale-[0.98] hover:border-[#229ED9]/55"
      >
        <div className="absolute -right-4 -top-4 h-20 w-20 rounded-full bg-[#229ED9]/20 blur-2xl transition group-hover:bg-[#229ED9]/30" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#229ED9] to-sky-600 text-white shadow-md ring-2 ring-white/10">
            <TelegramIcon />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black text-heading">{t("help")}</p>
            <p className="mt-0.5 text-[11px] text-muted">{t("chatOnTelegram")}</p>
            <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-[#5eb3f6]">
              {t("openSupportChat")}
              <svg className="transition group-hover:translate-x-0.5" width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </p>
          </div>
        </div>
      </button>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={toggleLang}
          className="group relative overflow-hidden rounded-xl border border-violet-400/25 bg-gradient-to-br from-violet-500/15 via-surface-elevated to-fuchsia-500/5 p-3 text-left transition active:scale-[0.98] hover:border-violet-400/40"
        >
          <div className="absolute -right-3 -top-3 h-12 w-12 rounded-full bg-violet-500/15 blur-xl" />
          <div className="relative">
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300 ring-1 ring-violet-400/20">
              <GlobeIcon />
            </div>
            <p className="text-[11px] font-bold text-heading">{t("switchLanguage")}</p>
            <p className="mt-0.5 text-base font-black text-violet-300">
              {lang === "en" ? t("languageLabelEn") : t("languageLabelAm")}
            </p>
            <p className="mt-0.5 text-[9px] text-subtle">
              {lang === "en" ? t("languageLabelAm") : t("languageLabelEn")} →
            </p>
          </div>
        </button>

        <div className="relative overflow-hidden rounded-xl border border-emerald-400/20 bg-gradient-to-br from-emerald-500/10 via-surface-elevated to-teal-500/5 p-3">
          <div className="absolute -left-2 bottom-0 h-10 w-10 rounded-full bg-emerald-500/15 blur-xl" />
          <div className="relative">
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/20">
              <ShieldIcon />
            </div>
            <p className="text-[11px] font-bold text-heading">{t("security")}</p>
            <p className="mt-0.5 text-sm font-black text-emerald-400">
              {isTelegram ? t("verified") : "Browser"}
            </p>
            <p className="mt-0.5 text-[9px] leading-snug text-subtle">
              {isTelegram ? "Telegram secured" : t("devMode")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function CopyIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.75" />
      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 16V4m0 0L8 8m4-4l4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 14v4a2 2 0 002 2h12a2 2 0 002-2v-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function ReferralPanel({
  referralLink,
  stats,
  bonusEtb,
  minDepositEtb,
  initData,
  isTelegram,
}: {
  referralLink: string;
  stats: ReferralStatsProps | null;
  bonusEtb: number;
  minDepositEtb: number;
  initData: string;
  isTelegram: boolean;
}) {
  const { t } = useLanguage();
  const { botHandle } = useBotLinks();
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);

  const bonusRule = t("referralBonusRule")
    .replace("{bonus}", String(bonusEtb))
    .replace("{min}", String(minDepositEtb));

  const shareText = `${t("referralShareText")} ${bonusRule}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareTelegram = async () => {
    setShareBusy(true);
    try {
      if (
        isTelegram &&
        initData &&
        typeof WebApp.isVersionAtLeast === "function" &&
        WebApp.isVersionAtLeast("8.0") &&
        typeof WebApp.shareMessage === "function"
      ) {
        const { preparedId } = await prepareReferralShare(shareText, initData);
        WebApp.shareMessage(preparedId, (sent) => {
          setShareOpen(false);
          if (!sent) {
            openTelegramBotLink(
              `https://t.me/share/url?text=${encodeURIComponent(`${shareText}\n\n${botHandle}`)}`
            );
          }
        });
        return;
      }
      openTelegramBotLink(
        `https://t.me/share/url?text=${encodeURIComponent(`${shareText}\n\n${botHandle}`)}`
      );
      setShareOpen(false);
    } catch {
      openTelegramBotLink(
        `https://t.me/share/url?text=${encodeURIComponent(`${shareText}\n\n${botHandle}`)}`
      );
      setShareOpen(false);
    } finally {
      setShareBusy(false);
    }
  };

  const shareWhatsApp = () => {
    const url = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${referralLink}`)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setShareOpen(false);
  };

  const shareNative = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Bingo Champ", text: shareText, url: referralLink });
        setShareOpen(false);
        return;
      } catch {
        /* user cancelled */
      }
    }
    setShareOpen(true);
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-cyan-500/10 via-surface-elevated to-violet-500/5 shadow-md">
      <div className="relative px-3.5 pb-3.5 pt-3.5">
        <div className="absolute -right-5 -top-5 h-20 w-20 rounded-full bg-cyan-400/15 blur-2xl" />
        <div className="absolute -bottom-3 left-0 h-16 w-16 rounded-full bg-violet-500/10 blur-xl" />

        <div className="relative flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-sky-600 text-base shadow-md">
            🎁
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-black tracking-tight text-heading">{t("referralTitle")}</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{bonusRule}</p>
          </div>
        </div>

        <div className="relative mt-3 grid grid-cols-3 gap-1.5">
          <div className="rounded-xl border border-border/60 bg-surface/60 px-2 py-2 text-center backdrop-blur-sm">
            <p className="text-base font-black tabular-nums leading-none text-cyan-400">{stats?.inviteCount ?? 0}</p>
            <p className="mt-1 text-[8px] font-semibold uppercase tracking-wide text-subtle">{t("referralInvites")}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-surface/60 px-2 py-2 text-center backdrop-blur-sm">
            <p className="text-base font-black tabular-nums leading-none text-emerald-400">{stats?.totalEarned ?? 0}</p>
            <p className="mt-1 text-[8px] font-semibold uppercase tracking-wide text-subtle">{t("referralEarned")}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-surface/60 px-2 py-2 text-center backdrop-blur-sm">
            <p className="text-base font-black tabular-nums leading-none text-gold">{stats?.pendingInvites ?? 0}</p>
            <p className="mt-1 text-[8px] font-semibold uppercase tracking-wide text-subtle">{t("referralPending")}</p>
          </div>
        </div>

        <div className="relative mt-3 flex items-center gap-2 rounded-xl border border-border/70 bg-surface/80 px-2.5 py-2">
          <p className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted">{referralLink}</p>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
              copied
                ? "bg-emerald-500/20 text-emerald-400"
                : "bg-surface-muted text-heading hover:bg-cyan-500/15 hover:text-cyan-400"
            }`}
            aria-label={t("copyLink")}
          >
            {copied ? "✓" : <CopyIcon />}
          </button>
          <button
            type="button"
            onClick={() => void shareNative()}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary hover:bg-primary/25"
            aria-label={t("shareLink")}
          >
            <ShareIcon />
          </button>
        </div>

        {shareOpen && (
          <div className="relative mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void shareTelegram()}
              disabled={shareBusy}
              className="rounded-xl border border-border bg-surface-muted/80 py-2.5 text-xs font-bold text-heading transition hover:border-cyan-400/40 hover:bg-cyan-500/10 disabled:opacity-60"
            >
              {t("shareTelegram")}
            </button>
            <button
              type="button"
              onClick={shareWhatsApp}
              className="rounded-xl border border-border bg-surface-muted/80 py-2.5 text-xs font-bold text-heading transition hover:border-emerald-400/40 hover:bg-emerald-500/10"
            >
              {t("shareWhatsApp")}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="rounded-xl border border-border bg-surface-muted/80 py-2.5 text-xs font-bold text-heading transition hover:bg-surface-muted"
            >
              {t("copyLink")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ProfileScreen({
  displayName,
  username,
  photoUrl,
  balance,
  totalEarned,
  isTelegram,
  initData,
  onProfileClick,
  profileActive,
  referralLink,
  referralStats,
  referralBonusEnabled = true,
  initialSection = "main",
}: ProfileScreenProps) {
  const { t } = useLanguage();
  const { status } = usePlatformStatus();
  const rulesEnabled = status.miniAppContent?.rulesEnabled ?? true;
  const [section, setSection] = useState<ProfileSection>(
    initialSection === "rules" || initialSection === "ads" || initialSection === "support"
      ? initialSection
      : "main"
  );

  const initials = displayName
    .replace("@", "")
    .split(/[\s_-]+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const bonusEtb = referralStats?.bonusEtb ?? 50;
  const minDepositEtb = referralStats?.minDepositEtb ?? 50;

  if ((section === "rules" && rulesEnabled) || section === "ads" || section === "support") {
    return (
      <div className="flex min-h-0 flex-col pb-28">
        <AppHeader
          showStatus={false}
          showThemeToggle
          onProfileClick={onProfileClick}
          profileActive={profileActive}
        />
        <div className="flex-1 overflow-y-auto px-4 pt-3">
          <button
            type="button"
            onClick={() => setSection("main")}
            className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-muted/80 px-3 py-1.5 text-[11px] font-bold text-heading transition hover:border-primary/30 hover:text-primary"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M15 18l-6-6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t("navProfile")}
          </button>
          {section === "rules" ? (
            <RulesContent />
          ) : section === "ads" ? (
            <AdsContent />
          ) : (
            <SupportChatContent initData={initData} isTelegram={isTelegram} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-28">
      <AppHeader
        showStatus={false}
        showThemeToggle
        onProfileClick={onProfileClick}
        profileActive={profileActive}
      />

      <div className="flex flex-col gap-3 px-4">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-surface-elevated via-surface-muted to-surface p-4 shadow-lg">
          <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gold/10 blur-2xl" />
          <div className="absolute -bottom-4 -left-4 h-20 w-20 rounded-full bg-cyan-500/10 blur-xl" />

          <div className="relative flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {photoUrl ? (
                <img src={photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-xl border-2 border-gold/30 object-cover shadow-md" />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-gold/30 bg-gradient-to-br from-gold/20 to-amber-600/10 text-base font-black text-gold shadow-md">
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-base font-black text-heading">{displayName}</h1>
                {username && <p className="truncate text-xs text-gold/80">@{username}</p>}
                {isTelegram && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[9px] font-bold text-cyan-400">
                      {t("verified")}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="relative mt-3 grid grid-cols-2 gap-2 rounded-xl app-inset px-3 py-2.5">
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-wide text-subtle">{t("balance")}</p>
              <p className="mt-0.5 text-lg font-black tabular-nums leading-none text-gold">
                {balance.toFixed(2)} <span className="text-xs font-bold text-gold/70">{t("etb")}</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-[9px] font-semibold uppercase tracking-wide text-subtle">{t("totalWon")}</p>
              <p className="mt-0.5 text-lg font-black tabular-nums leading-none text-emerald-400">
                {totalEarned.toFixed(2)} <span className="text-xs font-bold text-emerald-400/70">{t("etb")}</span>
              </p>
            </div>
          </div>
        </div>

        {referralBonusEnabled && (referralLink ? (
          <ReferralPanel
            referralLink={referralLink}
            stats={referralStats}
            bonusEtb={bonusEtb}
            minDepositEtb={minDepositEtb}
            initData={initData}
            isTelegram={isTelegram}
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-dashed border-cyan-400/30 bg-gradient-to-br from-cyan-500/5 via-surface-elevated to-violet-500/5 px-3.5 py-3.5">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-sky-600 text-base shadow-md">
                🎁
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-black tracking-tight text-heading">{t("referralTitle")}</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t("referralTelegramOnly")}</p>
              </div>
            </div>
          </div>
        ))}

        <ProfileInfoSection
          showRules={rulesEnabled}
          onOpenRules={() => setSection("rules")}
          onOpenAds={() => setSection("ads")}
        />

        <AccountOptionsPanel onOpenSupport={() => setSection("support")} isTelegram={isTelegram} />
      </div>
    </div>
  );
}
