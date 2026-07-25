import type { TabId } from "../types";
import { useLanguage } from "../i18n/LanguageContext";
import { ProfileAvatar } from "./ProfileAvatar";

interface BottomNavProps {
  active: TabId;
  onChange: (tab: TabId) => void;
  profileName?: string;
  profilePhotoUrl?: string;
}

const tabIds: TabId[] = ["home", "jackpot", "trends", "wallet", "profile"];

function NavIcon({
  id,
  active,
}: {
  id: Exclude<TabId, "profile" | "jackpot">;
  active: boolean;
}) {
  const stroke = active ? "rgb(var(--color-primary-rgb))" : "var(--color-muted)";

  switch (id) {
    case "home":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M4 10.5L12 4l8 6.5V20a1 1 0 01-1 1h-5v-6H10v6H5a1 1 0 01-1-1v-9.5z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
    case "trends":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "wallet":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <rect x="3" y="6" width="18" height="13" rx="2.5" stroke={stroke} strokeWidth="2" />
          <path d="M3 10h18" stroke={stroke} strokeWidth="2" />
          <circle cx="16.5" cy="14.5" r="1.25" fill={stroke} />
        </svg>
      );
  }
}

function JackpotNavIcon({ active }: { active: boolean }) {
  const stroke = active ? "rgb(var(--color-accent-rgb))" : "var(--color-muted)";
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 2l2.2 4.5 5 .7-3.6 3.5.9 5.2L12 13.8 7.5 16l.9-5.2L4.8 7.2l5-.7L12 2z"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
        fill={active ? "rgb(var(--color-accent-rgb) / 0.2)" : "none"}
      />
    </svg>
  );
}

function ProfileNavIcon({ active }: { active: boolean }) {
  const stroke = active ? "rgb(var(--color-primary-rgb))" : "var(--color-muted)";

  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="8" r="4" stroke={stroke} strokeWidth="2" />
      <path
        d="M5 20c0-3.5 3.5-6 7-6s7 2.5 7 6"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

const labelKeys: Record<TabId, "navHome" | "navJackpot" | "navTrends" | "navWallet" | "navProfile"> = {
  home: "navHome",
  jackpot: "navJackpot",
  trends: "navTrends",
  wallet: "navWallet",
  profile: "navProfile",
};

export function BottomNav({ active, onChange, profileName, profilePhotoUrl }: BottomNavProps) {
  const { t } = useLanguage();
  const activeIndex = tabIds.findIndex((id) => id === active);
  const showIndicator = activeIndex >= 0;

  return (
    <nav
      className="fixed bottom-0 left-1/2 z-50 w-full max-w-lg -translate-x-1/2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1"
      aria-label="Main navigation"
    >
      <div className="bottom-nav-glass">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-primary/8 via-transparent to-secondary/8 dark:from-primary/5 dark:to-secondary/5" />
        {showIndicator && (
          <div
            className="pointer-events-none absolute bottom-1.5 top-1.5 rounded-xl bg-primary/15 shadow-glow-sm transition-all duration-300 ease-out dark:shadow-[0_0_24px_rgba(34,211,238,0.2)]"
            style={{
              width: `${100 / tabIds.length}%`,
              left: `${(activeIndex * 100) / tabIds.length}%`,
            }}
          />
        )}
        <div className="relative flex items-stretch">
          {tabIds.map((id) => {
            const isActive = active === id;
            const isProfile = id === "profile";
            const isJackpot = id === "jackpot";

            return (
              <button
                key={id}
                type="button"
                onClick={() => onChange(id)}
                aria-current={isActive ? "page" : undefined}
                aria-label={t(labelKeys[id])}
                className={`group relative flex flex-1 flex-col items-center justify-center gap-0.5 py-2 transition-all duration-200 ${
                  isActive ? "text-primary" : "text-muted hover:text-heading"
                }`}
              >
                <span
                  className={`relative flex h-5 w-5 items-center justify-center transition-transform duration-200 ${
                    isActive
                      ? "scale-110 drop-shadow-[0_0_10px_rgba(34,211,238,0.55)]"
                      : "group-hover:scale-105"
                  }`}
                >
                  {isProfile && profileName ? (
                    <ProfileAvatar
                      name={profileName}
                      photoUrl={profilePhotoUrl}
                      active={isActive}
                      size="xs"
                    />
                  ) : isProfile ? (
                    <ProfileNavIcon active={isActive} />
                  ) : isJackpot ? (
                    <JackpotNavIcon active={isActive} />
                  ) : (
                    <NavIcon id={id} active={isActive} />
                  )}
                </span>
                <span className={`text-[8px] font-bold leading-none tracking-wide ${isActive ? "text-primary" : ""}`}>
                  {t(labelKeys[id])}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
