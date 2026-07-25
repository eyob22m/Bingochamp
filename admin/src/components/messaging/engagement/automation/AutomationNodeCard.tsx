import {
  Clock,
  GitBranch,
  Gift,
  MessageSquare,
  Play,
  Split,
  Square,
  Zap,
} from "lucide-react";
import { cn } from "../../../../lib/utils";
import type { AutomationNode, AutomationNodeType } from "../../../../lib/messaging/engagement/types";

const ICONS: Record<AutomationNodeType, typeof Zap> = {
  trigger: Zap,
  send_message: MessageSquare,
  wait: Clock,
  condition: Split,
  reward: Gift,
  branch: GitBranch,
  end: Square,
};

const COLORS: Record<AutomationNodeType, string> = {
  trigger: "border-primary/40 bg-primary/10 text-primary",
  send_message: "border-secondary/40 bg-secondary/10 text-secondary",
  wait: "border-warning/40 bg-warning/10 text-warning",
  condition: "border-info/40 bg-info/10 text-info",
  reward: "border-success/40 bg-success/10 text-success",
  branch: "border-border bg-surface-muted/40 text-fg",
  end: "border-border bg-surface-muted/30 text-muted",
};

export function AutomationNodeCard({
  node,
  selected,
  onSelect,
  onDragStart,
  onDragOver,
  onDrop,
  index,
}: {
  node: AutomationNode;
  selected: boolean;
  onSelect: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  index: number;
}) {
  const Icon = ICONS[node.type] ?? Play;

  return (
  <>
    {index > 0 && (
      <div className="flex justify-center py-1">
        <div className="h-6 w-0.5 bg-gradient-to-b from-primary/40 to-primary/10" />
      </div>
    )}
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={onSelect}
      className={cn(
        "mx-auto w-full max-w-xs cursor-grab rounded-2xl border-2 p-3 shadow-card transition duration-200 active:cursor-grabbing",
        COLORS[node.type],
        selected && "ring-2 ring-primary/50"
      )}
      style={{ transform: `translateX(${node.position.x - 100}px)` }}
    >
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">{node.type.replace(/_/g, " ")}</p>
          <p className="truncate text-sm font-semibold">{node.label}</p>
        </div>
      </div>
    </div>
  </>
  );
}
