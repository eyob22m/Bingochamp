import { useEffect, useRef, useState } from "react";
import { Search, Smile } from "lucide-react";
import { cn } from "../../../lib/utils";

const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  {
    label: "Popular",
    emojis: ["🎉", "🎰", "🏆", "💰", "🔥", "⭐", "✨", "🎯", "🎲", "🃏", "💎", "🚀", "❤️", "👍", "🙌", "🎁"],
  },
  {
    label: "Games",
    emojis: ["🎮", "🕹️", "🀄", "🎱", "🎳", "🏅", "🥇", "🥈", "🥉", "🎪", "🎭", "🎨", "🎬", "🎤", "🎧", "🎵"],
  },
  {
    label: "Money",
    emojis: ["💵", "💴", "💶", "💷", "💳", "🏦", "📈", "📊", "💸", "🤑", "💲", "🏧", "🪙", "💹", "📉", "🧾"],
  },
  {
    label: "Time",
    emojis: ["⏰", "⏳", "⌛", "📅", "📆", "🗓️", "⏱️", "🕐", "🕑", "🕒", "🌅", "🌄", "🌇", "🌆", "🌙", "☀️"],
  },
  {
    label: "Flags",
    emojis: ["🇪🇹", "🇬🇧", "🇺🇸", "🇰🇪", "🇪🇷", "🇸🇴", "🇸🇩", "🇪🇬", "🇳🇬", "🇿🇦", "🇫🇷", "🇩🇪", "🇮🇹", "🇪🇸", "🇨🇳", "🇯🇵"],
  },
];

export function EmojiPicker({
  onSelect,
  disabled,
  className,
}: {
  onSelect: (emoji: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const filtered = EMOJI_GROUPS.map((g) => ({
    ...g,
    emojis: g.emojis.filter((e) => !query || e.includes(query)),
  })).filter((g) => g.emojis.length > 0);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface-muted/40 px-3 text-sm font-medium text-muted transition hover:bg-surface-elevated hover:text-fg disabled:opacity-50"
        aria-label="Insert emoji"
      >
        <Smile className="h-4 w-4" />
        Emoji
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-elevated backdrop-blur-md">
          <div className="border-b border-border p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search…"
                className="admin-input w-full py-1.5 pl-8 text-xs"
              />
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto p-2">
            {filtered.map((group) => (
              <div key={group.label} className="mb-2">
                <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wide text-subtle">{group.label}</p>
                <div className="grid grid-cols-8 gap-0.5">
                  {group.emojis.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition hover:bg-surface-muted"
                      onClick={() => {
                        onSelect(emoji);
                        setOpen(false);
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
