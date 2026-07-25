import { Input, Label } from "../../ui";
import type { BroadcastAttachmentMeta } from "../../BroadcastAttachmentField";
import { MediaBlockUpload } from "./MediaBlockUpload";
import type { BuilderBlock } from "./types";

const FIELD_LABELS: Record<string, string> = {
  text: "Text",
  url: "URL (optional link)",
  alt: "Alt text",
  caption: "Caption",
  label: "Label",
  title: "Title",
  description: "Description",
  amount: "Amount",
  targetDate: "Target date/time",
  subtitle: "Subtitle",
  emojis: "Emojis",
  current: "Current",
  max: "Maximum",
};

const MEDIA_TYPES = new Set(["image", "video", "gif"]);
const HIDDEN_MEDIA_PROPS = new Set(["attachmentId", "fileName", "mime", "kind", "size"]);

export function PropertiesPanel({
  block,
  onChange,
  onInsertEmoji,
  onAttachmentChange,
  disabled,
}: {
  block: BuilderBlock | null;
  onChange: (id: string, props: Record<string, string | number | boolean>) => void;
  onInsertEmoji?: (emoji: string) => void;
  onAttachmentChange?: (attachment: BroadcastAttachmentMeta | null) => void;
  disabled?: boolean;
}) {
  if (!block) {
    return (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center rounded-2xl border border-border/60 bg-surface-elevated/80 p-6 text-center shadow-card backdrop-blur-sm">
        <p className="text-sm font-medium text-muted">No block selected</p>
        <p className="mt-1 text-xs text-subtle">Click a block on the canvas to edit its properties</p>
      </div>
    );
  }

  const update = (key: string, value: string | number | boolean) => {
    onChange(block.id, { ...block.props, [key]: value });
  };

  const isMedia = MEDIA_TYPES.has(block.type);
  const textFields = Object.keys(block.props).filter(
    (k) => k !== "current" && k !== "max" && !(isMedia && HIDDEN_MEDIA_PROPS.has(k))
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm">
      <div className="border-b border-border/60 px-4 py-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">Properties</p>
        <p className="mt-0.5 text-sm font-semibold capitalize text-heading">{block.type.replace(/_/g, " ")}</p>
      </div>
      <div className="max-h-[420px] space-y-3 overflow-y-auto p-4">
        {isMedia && (
          <MediaBlockUpload
            blockType={block.type as "image" | "video" | "gif"}
            attachmentId={String(block.props.attachmentId ?? "") || undefined}
            fileName={String(block.props.fileName ?? "") || undefined}
            mime={String(block.props.mime ?? "") || undefined}
            size={Number(block.props.size) || undefined}
            disabled={disabled}
            onUploaded={(meta) => {
              onChange(block.id, {
                ...block.props,
                attachmentId: meta.id,
                fileName: meta.fileName,
                mime: meta.mime,
                kind: meta.kind,
                size: meta.size,
                url: "",
              });
              onAttachmentChange?.(meta);
            }}
            onCleared={() => {
              const next = { ...block.props };
              delete next.attachmentId;
              delete next.fileName;
              delete next.mime;
              delete next.kind;
              delete next.size;
              onChange(block.id, next);
              onAttachmentChange?.(null);
            }}
          />
        )}

        {textFields.map((key) => (
          <div key={key}>
            <Label htmlFor={`prop-${block.id}-${key}`}>{FIELD_LABELS[key] ?? key}</Label>
            {key === "text" || key === "description" || key === "subtitle" || key === "emojis" ? (
              <textarea
                id={`prop-${block.id}-${key}`}
                rows={key === "text" ? 4 : 2}
                disabled={disabled}
                value={String(block.props[key] ?? "")}
                onChange={(e) => update(key, e.target.value)}
                className="admin-input mt-1.5 min-h-[60px] resize-y font-mono text-xs"
              />
            ) : key === "targetDate" ? (
              <Input
                id={`prop-${block.id}-${key}`}
                type="datetime-local"
                disabled={disabled}
                value={String(block.props[key] ?? "")}
                onChange={(e) => update(key, e.target.value)}
                className="mt-1.5"
              />
            ) : (
              <Input
                id={`prop-${block.id}-${key}`}
                disabled={disabled}
                value={String(block.props[key] ?? "")}
                onChange={(e) => update(key, e.target.value)}
                className="mt-1.5"
                placeholder={key === "url" && isMedia ? "Or paste an external URL" : undefined}
              />
            )}
            {(key === "text" || key === "emojis") && onInsertEmoji && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onInsertEmoji("🎉")}
                className="mt-1 text-[11px] text-primary hover:underline"
              >
                + Insert emoji at end
              </button>
            )}
          </div>
        ))}
        {block.type === "progress_bar" && (
          <>
            <div>
              <Label htmlFor={`prop-${block.id}-current`}>Current</Label>
              <Input
                id={`prop-${block.id}-current`}
                type="number"
                min={0}
                disabled={disabled}
                value={Number(block.props.current) || 0}
                onChange={(e) => update("current", Number(e.target.value))}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor={`prop-${block.id}-max`}>Maximum</Label>
              <Input
                id={`prop-${block.id}-max`}
                type="number"
                min={1}
                disabled={disabled}
                value={Number(block.props.max) || 10}
                onChange={(e) => update("max", Number(e.target.value))}
                className="mt-1.5"
              />
            </div>
          </>
        )}
        <p className="text-[11px] text-subtle">
          Use placeholders: {"{firstName}"}, {"{balance}"}, {"{jackpot}"}, {"{rank}"}
        </p>
      </div>
    </div>
  );
}
