import { useRef } from "react";
import type { ReactNode } from "react";
import { GripVertical, Trash2 } from "lucide-react";
import { cn } from "../../../lib/utils";
import { renderTelegramHtml } from "../../../lib/messaging/telegramHtml";
import { interpolatePlaceholders, SAMPLE_PLAYER_DATA } from "../../../lib/messaging/samplePlayerData";
import { AttachmentThumb } from "./MediaBlockUpload";
import { serializeBlock } from "./serialize";
import type { BuilderBlock } from "./types";

function isRealHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && !/^https?:\/\/$/i.test(url);
}

function BlockPreview({ block }: { block: BuilderBlock }) {
  const raw = serializeBlock(block);
  const filled = interpolatePlaceholders(raw, SAMPLE_PLAYER_DATA);
  const attachmentId = String(block.props.attachmentId ?? "");
  const fileName = String(block.props.fileName ?? "");
  const kind = String(block.props.kind ?? "");

  if (block.type === "image" || block.type === "gif") {
    const url = String(block.props.url ?? "");
    return (
      <div className="space-y-2">
        {attachmentId ? (
          <AttachmentThumb attachmentId={attachmentId} kind={kind || "image"} fileName={fileName} />
        ) : isRealHttpUrl(url) ? (
          <img src={url} alt="" className="max-h-32 rounded-lg object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
        ) : (
          <div className="flex h-20 items-center justify-center rounded-lg bg-surface-muted text-xs text-muted">
            Upload a file or paste a URL
          </div>
        )}
        <div className="text-sm" dangerouslySetInnerHTML={{ __html: renderTelegramHtml(filled) }} />
      </div>
    );
  }

  if (block.type === "video") {
    return (
      <div className="space-y-2">
        {attachmentId ? (
          <AttachmentThumb attachmentId={attachmentId} kind="video" fileName={fileName} />
        ) : (
          <div className="flex h-20 items-center justify-center rounded-lg bg-black/80 text-white">
            <span className="text-2xl">▶️</span>
          </div>
        )}
        <div className="text-sm" dangerouslySetInnerHTML={{ __html: renderTelegramHtml(filled) }} />
      </div>
    );
  }

  if (block.type === "reward_card") {
    return (
      <div className="rounded-xl border border-primary/20 bg-gradient-to-br from-primary/10 to-secondary/5 p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-primary">🎁 Reward</p>
        <p className="mt-1 font-semibold text-heading">{String(block.props.title)}</p>
        <p className="text-sm text-muted">{String(block.props.description)}</p>
        <p className="mt-2 text-lg font-bold text-heading">{interpolatePlaceholders(String(block.props.amount), SAMPLE_PLAYER_DATA)}</p>
      </div>
    );
  }

  if (block.type === "jackpot_banner") {
    return (
      <div className="rounded-xl bg-gradient-to-r from-warning/20 via-primary/15 to-secondary/20 p-3 text-center">
        <p className="text-xs font-bold uppercase tracking-widest text-warning">💰 Jackpot</p>
        <p className="mt-1 text-2xl font-black text-heading">{interpolatePlaceholders(String(block.props.amount), SAMPLE_PLAYER_DATA)}</p>
        <p className="text-sm text-muted">{String(block.props.subtitle)}</p>
      </div>
    );
  }

  if (block.type === "progress_bar") {
    const current = Number(block.props.current) || 0;
    const max = Number(block.props.max) || 10;
    const pct = Math.min(100, Math.round((current / Math.max(1, max)) * 100));
    return (
      <div>
        <p className="mb-1 text-sm font-medium">{String(block.props.label)}</p>
        <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">{current}/{max} ({pct}%)</p>
      </div>
    );
  }

  if (block.type === "divider") {
    return <hr className="border-border" />;
  }

  if (block.type === "emoji_block") {
    return <p className="text-2xl leading-relaxed">{String(block.props.emojis)}</p>;
  }

  return (
    <div
      className={cn("text-sm leading-relaxed", block.type === "heading" && "text-base font-bold")}
      dangerouslySetInnerHTML={{ __html: renderTelegramHtml(filled) }}
    />
  );
}

export function BlockCard({
  block,
  selected,
  index,
  onSelect,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  disabled,
}: {
  block: BuilderBlock;
  selected: boolean;
  index: number;
  onSelect: () => void;
  onDelete: () => void;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (index: number) => void;
  disabled?: boolean;
}) {
  return (
    <div
      draggable={!disabled}
      onDragStart={() => onDragStart(index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={() => onDrop(index)}
      onClick={onSelect}
      className={cn(
        "group relative cursor-pointer rounded-xl border p-3 transition duration-200",
        selected
          ? "border-primary/40 bg-primary/5 shadow-soft ring-1 ring-primary/20"
          : "border-border/60 bg-surface-muted/20 hover:border-border hover:bg-surface-muted/40"
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-subtle">
          <GripVertical className="h-3 w-3 cursor-grab text-muted" />
          {block.type.replace(/_/g, " ")}
        </span>
        {!disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="rounded-lg p-1 text-muted opacity-0 transition hover:bg-error/10 hover:text-error group-hover:opacity-100"
            aria-label="Remove block"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <BlockPreview block={block} />
    </div>
  );
}

export function MessageCanvas({
  blocks,
  selectedId,
  onSelect,
  onDelete,
  onReorder,
  onAddFromDrop,
  disabled,
  emptyHint,
}: {
  blocks: BuilderBlock[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onReorder: (from: number, to: number) => void;
  onAddFromDrop: (type: string, index?: number) => void;
  disabled?: boolean;
  emptyHint?: ReactNode;
}) {
  const dragIndex = useRef(-1);
  const dropIndex = useRef(-1);

  return (
    <div
      className="flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const type = e.dataTransfer.getData("application/x-builder-block");
        if (type) onAddFromDrop(type);
      }}
    >
      <div className="border-b border-border/60 px-4 py-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">Message canvas</p>
        <p className="mt-0.5 text-[11px] text-subtle">Drag blocks to reorder</p>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {blocks.length === 0 ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-border/60 px-6 text-center">
            {emptyHint ?? (
              <>
                <p className="text-sm font-medium text-muted">Canvas is empty</p>
                <p className="mt-1 text-xs text-subtle">Add components from the library</p>
              </>
            )}
          </div>
        ) : (
          blocks.map((block, index) => (
            <BlockCard
              key={block.id}
              block={block}
              index={index}
              selected={selectedId === block.id}
              onSelect={() => onSelect(block.id)}
              onDelete={() => onDelete(block.id)}
              disabled={disabled}
              onDragStart={(i) => {
                dragIndex.current = i;
                dropIndex.current = i;
              }}
              onDragOver={(e, i) => {
                e.preventDefault();
                if (dragIndex.current >= 0) dropIndex.current = i;
              }}
              onDrop={() => {
                if (
                  dragIndex.current >= 0 &&
                  dropIndex.current >= 0 &&
                  dragIndex.current !== dropIndex.current
                ) {
                  onReorder(dragIndex.current, dropIndex.current);
                }
                dragIndex.current = -1;
                dropIndex.current = -1;
              }}
            />
          ))
        )}
      </div>
    </div>
  );
}
