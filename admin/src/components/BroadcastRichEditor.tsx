import { useCallback, useRef } from "react";
import { Bold, Code, Italic, Link2, Strikethrough, Underline } from "lucide-react";
import { cn } from "../lib/utils";
import { Label } from "./ui";

type FormatAction = "bold" | "italic" | "underline" | "strike" | "code" | "link";

const TAGS: Record<FormatAction, { open: string; close: string }> = {
  bold: { open: "<b>", close: "</b>" },
  italic: { open: "<i>", close: "</i>" },
  underline: { open: "<u>", close: "</u>" },
  strike: { open: "<s>", close: "</s>" },
  code: { open: "<code>", close: "</code>" },
  link: { open: '<a href="https://">', close: "</a>" },
};

function wrapSelection(textarea: HTMLTextAreaElement, open: string, close: string): string {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const value = textarea.value;
  const selected = value.slice(start, end) || "text";
  const next = value.slice(0, start) + open + selected + close + value.slice(end);
  const cursor = start + open.length + selected.length + close.length;
  requestAnimationFrame(() => {
    textarea.focus();
    textarea.setSelectionRange(cursor, cursor);
  });
  return next;
}

export function BroadcastRichEditor({
  id,
  label,
  hint,
  value,
  onChange,
  dir = "ltr",
  className,
  rows = 10,
  disabled,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  dir?: "ltr" | "rtl" | "auto";
  className?: string;
  rows?: number;
  disabled?: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const applyFormat = useCallback(
    (action: FormatAction) => {
      if (disabled) return;
      const el = textareaRef.current;
      if (!el) return;
      const { open, close } = TAGS[action];
      onChange(wrapSelection(el, open, close));
    },
    [disabled, onChange]
  );

  const tools: { action: FormatAction; icon: typeof Bold; title: string }[] = [
    { action: "bold", icon: Bold, title: "Bold" },
    { action: "italic", icon: Italic, title: "Italic" },
    { action: "underline", icon: Underline, title: "Underline" },
    { action: "strike", icon: Strikethrough, title: "Strikethrough" },
    { action: "code", icon: Code, title: "Inline code" },
    { action: "link", icon: Link2, title: "Link" },
  ];

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <Label htmlFor={id}>{label}</Label>
          {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface-muted/40 p-1">
          {tools.map(({ action, icon: Icon, title }) => (
            <button
              key={action}
              type="button"
              title={title}
              aria-label={title}
              disabled={disabled}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-surface-elevated hover:text-fg disabled:pointer-events-none disabled:opacity-50"
              onClick={() => applyFormat(action)}
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
      </div>
      <textarea
        ref={textareaRef}
        id={id}
        dir={dir}
        rows={rows}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "admin-input min-h-[100px] resize-y font-mono text-[13px] leading-relaxed disabled:opacity-60",
          dir === "auto" && "font-ethiopic text-[15px]"
        )}
        placeholder={dir === "auto" ? "አማርኛ መልዕክት ይጻፉ…" : "Write your message…"}
      />
      <p className="text-[11px] text-subtle">
        Telegram HTML: &lt;b&gt;, &lt;i&gt;, &lt;u&gt;, &lt;s&gt;, &lt;code&gt;, &lt;a href&gt;
      </p>
    </div>
  );
}
