import { cn } from "../lib/utils";

function UserSilhouetteIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden className="text-white dark:text-slate-900">
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <path
        d="M5 20c0-3.314 3.134-6 7-6s7 2.686 7 6"
        fill="currentColor"
        opacity="0.92"
      />
    </svg>
  );
}

interface ProfileAvatarProps {
  name: string;
  photoUrl?: string;
  active?: boolean;
  size?: "xs" | "sm" | "md";
}

export function ProfileAvatar({ name, photoUrl, active = false, size = "md" }: ProfileAvatarProps) {
  const initials = name
    .replace("@", "")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const dim = size === "xs" ? "h-6 w-6" : size === "sm" ? "h-9 w-9" : "h-10 w-10";
  const textSize = size === "xs" ? "text-[8px]" : size === "sm" ? "text-xs" : "text-sm";
  const radius = size === "xs" ? "rounded-full" : "rounded-xl";
  const innerRadius = size === "xs" ? "rounded-full" : "rounded-[10px]";

  return (
    <div
      className={cn(
        "relative shrink-0 transition",
        dim,
        radius,
        active && size !== "xs" && "ring-2 ring-primary/45 ring-offset-2 ring-offset-surface",
        active && size === "xs" && "ring-2 ring-primary/60"
      )}
    >
      <div
        className={cn(
          "absolute inset-0 bg-gradient-to-br from-primary via-sky-400 to-cyan-300 opacity-90",
          radius,
          active && "animate-pulse opacity-100"
        )}
      />
      <div className={cn("absolute inset-[2px] overflow-hidden bg-gradient-to-br from-sky-500/90 to-primary", innerRadius)}>
        {photoUrl ? (
          <img src={photoUrl} alt="" className="h-full w-full object-cover" />
        ) : initials ? (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/95 to-sky-600/95">
            <span className={cn("font-black tracking-tight text-white dark:text-slate-900", textSize)}>
              {initials}
            </span>
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary to-sky-500">
            <UserSilhouetteIcon />
          </div>
        )}
      </div>
      <div className={cn("pointer-events-none absolute inset-[2px] bg-gradient-to-tr from-white/25 via-transparent to-transparent", innerRadius)} />
    </div>
  );
}
