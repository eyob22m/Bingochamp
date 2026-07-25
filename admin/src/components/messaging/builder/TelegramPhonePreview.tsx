import { useEffect, useMemo, useState } from "react";
import { Moon, Sun, Wifi } from "lucide-react";
import { cn } from "../../../lib/utils";
import { renderTelegramHtml } from "../../../lib/messaging/telegramHtml";
import { interpolatePlaceholders } from "../../../lib/messaging/samplePlayerData";
import {
  enhanceMediaPreviewHtml,
  extractFirstBcAttachment,
  stripBcAttachMarkers,
} from "../../../lib/messaging/broadcastMedia";
import { api } from "../../../lib/api";
import { TelegramKeyboardPreview } from "./InlineKeyboardBuilder";
import type { KeyboardButton } from "./types";
import type { BroadcastAttachmentMeta } from "../../BroadcastAttachmentField";

export function TelegramPhonePreview({
  html,
  lang,
  keyboardRows,
  attachment,
  playerName = "Abebe Kebede",
  sampleData,
}: {
  html: string;
  lang: "am" | "en";
  keyboardRows: KeyboardButton[][];
  attachment?: BroadcastAttachmentMeta | null;
  playerName?: string;
  sampleData: Record<string, string>;
}) {
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);

  const resolvedAttachment = useMemo(() => {
    if (attachment) return attachment;
    const fromText = extractFirstBcAttachment(html);
    return fromText;
  }, [attachment, html]);

  useEffect(() => {
    if (!resolvedAttachment || resolvedAttachment.kind === "video") {
      setMediaPreviewUrl(null);
      return;
    }
    let revoked = false;
    let objectUrl: string | null = null;
    void api
      .fetchBroadcastAttachmentBlob(resolvedAttachment.id)
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setMediaPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!revoked) setMediaPreviewUrl(null);
      });
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [resolvedAttachment?.id, resolvedAttachment?.kind]);

  const rendered = useMemo(() => {
    const filled = interpolatePlaceholders(html, sampleData);
    const withMedia = enhanceMediaPreviewHtml(filled);
    // Strip remaining bc-attach anchors so renderTelegramHtml doesn't create dead links
    const cleaned = stripBcAttachMarkers(withMedia);
    return renderTelegramHtml(cleaned);
  }, [html, sampleData]);

  const hasContent = html.trim() || resolvedAttachment;

  return (
    <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Live preview</p>
          <p className="text-[11px] text-subtle">Telegram · sample player data</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-surface-muted/30 p-0.5">
          <button
            type="button"
            onClick={() => setTheme("light")}
            className={cn(
              "rounded-md p-1.5 transition",
              theme === "light" ? "bg-surface-elevated text-heading shadow-soft" : "text-muted"
            )}
            aria-label="Light mode"
          >
            <Sun className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTheme("dark")}
            className={cn(
              "rounded-md p-1.5 transition",
              theme === "dark" ? "bg-surface-elevated text-heading shadow-soft" : "text-muted"
            )}
            aria-label="Dark mode"
          >
            <Moon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex justify-center bg-gradient-to-b from-surface-muted/30 to-surface-muted/10 p-4">
        <div
          className={cn(
            "relative w-full max-w-[280px] overflow-hidden rounded-[2rem] border-[3px] shadow-elevated transition-colors duration-300",
            theme === "dark" ? "border-[#1c2533] bg-[#0e1621]" : "border-[#c8d1dc] bg-[#8b9cb3]"
          )}
        >
          {/* Status bar */}
          <div
            className={cn(
              "flex items-center justify-between px-5 pt-2 text-[10px] font-medium",
              theme === "dark" ? "text-white/70" : "text-black/60"
            )}
          >
            <span>9:41</span>
            <div className="flex items-center gap-1">
              <Wifi className="h-3 w-3" />
              <span className="h-2.5 w-5 rounded-sm border border-current" />
            </div>
          </div>

          {/* Chat header */}
          <div
            className={cn(
              "flex items-center gap-2 border-b px-3 py-2",
              theme === "dark" ? "border-white/10 bg-[#17212b]" : "border-black/5 bg-[#5b9bd5]"
            )}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/30 text-xs font-bold text-white">
              BC
            </div>
            <div className="min-w-0 flex-1">
              <p className={cn("truncate text-sm font-semibold", theme === "dark" ? "text-white" : "text-white")}>
                Bingo Champ
              </p>
              <p className={cn("text-[10px]", theme === "dark" ? "text-white/50" : "text-white/80")}>bot</p>
            </div>
          </div>

          {/* Messages area */}
          <div
            className={cn(
              "relative max-h-[360px] min-h-[280px] overflow-y-auto px-2 py-3",
              theme === "dark" ? "bg-[#0e1621]" : "bg-[#8b9cb3]"
            )}
          >
            {!hasContent ? (
              <p className={cn("py-8 text-center text-xs", theme === "dark" ? "text-white/40" : "text-white/70")}>
                Message preview will appear here
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <p className={cn("px-1 text-[10px]", theme === "dark" ? "text-white/40" : "text-white/60")}>
                  To: {playerName}
                </p>
                <div
                  className={cn(
                    "ml-1 max-w-[92%] rounded-2xl rounded-tl-sm px-3 py-2.5 text-[13px] leading-relaxed shadow-sm",
                    theme === "dark" ? "bg-[#182533] text-[#f5f5f5]" : "bg-white text-[#000]"
                  )}
                >
                  {resolvedAttachment && (
                    <div className="mb-2 overflow-hidden rounded-lg">
                      {resolvedAttachment.kind === "image" && mediaPreviewUrl ? (
                        <img
                          src={mediaPreviewUrl}
                          alt={resolvedAttachment.fileName}
                          className="max-h-40 w-full object-cover"
                        />
                      ) : resolvedAttachment.kind === "video" ? (
                        <div className="flex h-28 items-center justify-center bg-black/80 text-white">
                          ▶️ {resolvedAttachment.fileName}
                        </div>
                      ) : mediaPreviewUrl ? (
                        <img
                          src={mediaPreviewUrl}
                          alt={resolvedAttachment.fileName}
                          className="max-h-40 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-16 items-center justify-center bg-surface-muted text-xs">
                          📎 {resolvedAttachment.fileName}
                        </div>
                      )}
                    </div>
                  )}
                  {html.trim() ? (
                    <div
                      className={cn("font-ethiopic break-words", lang === "am" && "text-[14px]")}
                      dangerouslySetInnerHTML={{ __html: rendered }}
                    />
                  ) : resolvedAttachment ? null : (
                    <span className="text-muted">Empty message</span>
                  )}
                  <p className={cn("mt-1 text-right text-[10px]", theme === "dark" ? "text-white/35" : "text-black/35")}>
                    9:41 ✓✓
                  </p>
                </div>
              </div>
            )}
          </div>

          <TelegramKeyboardPreview rows={keyboardRows} lang={lang} theme={theme} />
        </div>
      </div>
    </div>
  );
}
