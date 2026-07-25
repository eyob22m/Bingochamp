import {
  AlignLeft,
  Clock,
  Film,
  Gift,
  Heading,
  Image,
  Link2,
  Minus,
  MousePointerClick,
  PartyPopper,
  Sparkles,
  Trophy,
  Video,
} from "lucide-react";
import { cn } from "../../../lib/utils";
import { LIBRARY_ITEMS } from "./constants";
import type { BuilderBlockType } from "./types";

const ICONS: Record<string, typeof Heading> = {
  heading: Heading,
  paragraph: AlignLeft,
  image: Image,
  video: Video,
  gif: Film,
  divider: Minus,
  button: Link2,
  reward: Gift,
  countdown: Clock,
  jackpot: Trophy,
  progress: Sparkles,
  emoji: PartyPopper,
};

export function ComponentLibrary({
  onAdd,
  disabled,
}: {
  onAdd: (type: BuilderBlockType) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm">
      <div className="border-b border-border/60 px-4 py-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">Components</p>
        <p className="mt-0.5 text-[11px] text-subtle">Drag or click to add</p>
      </div>
      <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
        {LIBRARY_ITEMS.map((item) => {
          const Icon = ICONS[item.icon] ?? MousePointerClick;
          return (
            <button
              key={item.type}
              type="button"
              disabled={disabled}
              draggable={!disabled}
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-builder-block", item.type);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => onAdd(item.type)}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left transition duration-200",
                "hover:border-primary/20 hover:bg-primary/5 hover:shadow-soft",
                "disabled:pointer-events-none disabled:opacity-50"
              )}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-primary">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-heading">{item.label}</span>
                <span className="block text-[11px] leading-snug text-muted">{item.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
