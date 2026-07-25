import { useCallback, useEffect, useRef, useState } from "react";

import { useLanguage } from "../i18n/LanguageContext";
import {
  fetchSupportMessages,
  readFileForUpload,
  sendSupportAttachment,
  sendSupportMessage,
  supportAttachmentUrl,
  type SupportChatMessage,
} from "../lib/supportApi";

interface SupportChatContentProps {
  initData: string;
  isTelegram: boolean;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function SupportMessageBubble({
  msg,
  initData,
}: {
  msg: SupportChatMessage;
  initData: string;
}) {
  const { t } = useLanguage();
  const isPlayer = msg.from === "player";
  const isSystem = msg.from === "system";
  const hasAttachment = Boolean(msg.attachmentId);

  return (
    <div className={`flex ${isPlayer ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[88%] rounded-2xl px-3 py-2.5 text-[12px] leading-relaxed ${
          isSystem
            ? "border border-amber-400/20 bg-amber-500/10 text-amber-100/90"
            : isPlayer
              ? "rounded-br-md border border-primary/30 bg-primary/20 text-heading"
              : "rounded-bl-md border border-[#229ED9]/25 bg-[#229ED9]/10 text-heading"
        }`}
      >
        {!isPlayer && !isSystem && (
          <p className="mb-1 text-[9px] font-bold uppercase tracking-wide text-[#5eb3f6]">
            {t("supportLabel")}
          </p>
        )}

        {hasAttachment && msg.attachmentKind === "image" && msg.attachmentId && (
          <a
            href={supportAttachmentUrl(msg.attachmentId, initData)}
            target="_blank"
            rel="noopener noreferrer"
            className="mb-2 block overflow-hidden rounded-xl border border-white/10"
          >
            <img
              src={supportAttachmentUrl(msg.attachmentId, initData)}
              alt={msg.attachmentName ?? "attachment"}
              className="max-h-48 w-full object-cover"
            />
          </a>
        )}

        {hasAttachment && msg.attachmentKind === "document" && msg.attachmentId && (
          <a
            href={supportAttachmentUrl(msg.attachmentId, initData)}
            target="_blank"
            rel="noopener noreferrer"
            className="mb-2 flex items-center gap-2 rounded-xl border border-white/10 bg-black/10 px-3 py-2 text-[11px] font-semibold text-heading"
          >
            <span className="text-base">📄</span>
            <span className="truncate">{msg.attachmentName ?? t("supportDocument")}</span>
          </a>
        )}

        {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}

        <p className={`mt-1 text-[9px] ${isPlayer ? "text-right text-subtle" : "text-subtle"}`}>
          {formatTime(msg.createdAt)}
        </p>
      </div>
    </div>
  );
}

export function SupportChatContent({ initData, isTelegram }: SupportChatContentProps) {
  const { t } = useLanguage();
  const [messages, setMessages] = useState<SupportChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [ticketStatus, setTicketStatus] = useState<"open" | "closed" | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastTsRef = useRef(0);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, []);

  const loadMessages = useCallback(
    async (initial = false) => {
      if (!initData.trim()) return;
      try {
        const since = initial ? 0 : lastTsRef.current;
        const data = await fetchSupportMessages(initData, since);
        setEnabled(data.enabled);
        setTicketStatus(data.ticketStatus);
        if (data.messages.length > 0) {
          setMessages((prev) => {
            const merged = initial ? data.messages : [...prev, ...data.messages];
            const byId = new Map(merged.map((m) => [m.id, m]));
            return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
          });
          lastTsRef.current = Math.max(lastTsRef.current, ...data.messages.map((m) => m.createdAt));
          scrollToBottom();
        } else if (initial) {
          setMessages([]);
        }
        setError(null);
      } catch {
        if (initial) setError(t("supportChatLoadError"));
      }
    },
    [initData, scrollToBottom, t]
  );

  useEffect(() => {
    void loadMessages(true);
    const timer = window.setInterval(() => void loadMessages(false), 4000);
    return () => window.clearInterval(timer);
  }, [loadMessages]);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending || uploading || !initData.trim()) return;

    setSending(true);
    setError(null);
    try {
      const result = await sendSupportMessage(initData, text);
      setDraft("");
      setMessages((prev) => [...prev, result.message]);
      lastTsRef.current = Math.max(lastTsRef.current, result.message.createdAt);
      setTicketStatus(result.ticketStatus);
      scrollToBottom();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("supportChatSendError"));
    } finally {
      setSending(false);
    }
  };

  const handlePickFile = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading || sending || !initData.trim()) return;

    setUploading(true);
    setError(null);
    try {
      const payload = await readFileForUpload(file);
      const result = await sendSupportAttachment(initData, payload);
      setMessages((prev) => [...prev, result.message]);
      lastTsRef.current = Math.max(lastTsRef.current, result.message.createdAt);
      setTicketStatus(result.ticketStatus);
      scrollToBottom();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("supportAttachmentError"));
    } finally {
      setUploading(false);
    }
  };

  const busy = sending || uploading;
  const showWelcome = messages.length === 0;

  return (
    <div className="flex min-h-[min(70vh,520px)] flex-col gap-3">
      <div className="overflow-hidden rounded-2xl border border-[#229ED9]/30 bg-gradient-to-br from-[#229ED9]/15 via-surface-elevated to-sky-950/20 p-3.5 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#229ED9] to-sky-600 text-xl shadow-md">
            💬
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-black text-heading">{t("supportChatTitle")}</h2>
            <p className="mt-0.5 text-[10px] text-muted">
              {ticketStatus === "closed" ? t("supportTicketClosed") : t("supportChatSubtitle")}
            </p>
          </div>
          {ticketStatus === "open" && (
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold text-emerald-400">
              {t("supportOnline")}
            </span>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex min-h-[280px] flex-1 flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-surface-elevated/80 p-3"
      >
        {showWelcome && (
          <>
            <div className="flex justify-start">
              <div className="max-w-[88%] rounded-2xl rounded-bl-md border border-border bg-surface-muted px-3 py-2.5 text-[12px] leading-relaxed text-heading">
                {t("supportChatWelcome")}
              </div>
            </div>
            <div className="flex justify-start">
              <div className="max-w-[88%] rounded-2xl rounded-bl-md border border-[#229ED9]/25 bg-[#229ED9]/10 px-3 py-2.5 text-[12px] leading-relaxed text-heading">
                {t("supportChatHint")}
              </div>
            </div>
          </>
        )}

        {messages.map((msg) => (
          <SupportMessageBubble key={msg.id} msg={msg} initData={initData} />
        ))}
      </div>

      {!isTelegram && (
        <p className="text-center text-[10px] leading-relaxed text-muted">{t("supportChatTelegramOnly")}</p>
      )}

      {!enabled && (
        <p className="text-center text-[10px] text-amber-300/90">{t("supportUnavailable")}</p>
      )}

      {error && <p className="text-center text-[10px] font-semibold text-red-400">{error}</p>}

      <div className="flex items-end gap-2 rounded-2xl border border-border bg-surface-muted/60 p-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />
        <button
          type="button"
          onClick={handlePickFile}
          disabled={!isTelegram || !enabled || busy}
          aria-label={t("supportAddDocument")}
          title={t("supportAddDocument")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#229ED9]/35 bg-[#229ED9]/10 text-xl font-black text-[#5eb3f6] transition hover:border-[#229ED9]/60 hover:bg-[#229ED9]/20 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {uploading ? "…" : "+"}
        </button>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          rows={2}
          maxLength={2000}
          disabled={!isTelegram || !enabled || busy}
          placeholder={t("supportTypeMessage")}
          className="min-h-[44px] flex-1 resize-none rounded-xl border border-border bg-surface px-3 py-2 text-[12px] text-heading outline-none placeholder:text-subtle focus:border-[#229ED9]/50 disabled:opacity-50"
        />
        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={!isTelegram || !enabled || busy || !draft.trim()}
          className="shrink-0 rounded-xl bg-gradient-to-r from-[#229ED9] to-sky-600 px-4 py-2.5 text-xs font-black text-white shadow-md transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {sending ? t("supportSending") : t("supportSend")}
        </button>
      </div>
      <p className="text-center text-[9px] text-subtle">{t("supportAttachmentHint")}</p>
    </div>
  );
}
