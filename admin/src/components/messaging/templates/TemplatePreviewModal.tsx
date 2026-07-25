import { X } from "lucide-react";
import { Button } from "../../ui";
import { renderTelegramHtml } from "../../../lib/messaging/telegramHtml";

export function TemplatePreviewModal({
  open,
  onClose,
  title,
  previewHtml,
  lang,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  previewHtml: string;
  lang: "am" | "en";
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-elevated">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted">Template preview</p>
            <h3 className="font-semibold text-heading">{title}</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-surface-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <div
            className="rounded-xl border border-border bg-surface-muted/30 p-4 font-ethiopic text-sm leading-relaxed"
            dangerouslySetInnerHTML={{ __html: renderTelegramHtml(previewHtml.replace(/\n/g, "<br>")) }}
          />
          <p className="mt-2 text-xs text-muted">Preview in {lang === "am" ? "Amharic" : "English"} with sample data</p>
        </div>
        <div className="border-t border-border px-4 py-3">
          <Button variant="secondary" className="w-full" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}
