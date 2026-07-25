import { useEffect, useMemo, useRef, useState } from "react";
import { Code2, LayoutTemplate, Sparkles, Wand2 } from "lucide-react";
import { cn } from "../../../lib/utils";
import { SAMPLE_PLAYER_DATA } from "../../../lib/messaging/samplePlayerData";
import { extractFirstBcAttachment } from "../../../lib/messaging/broadcastMedia";
import { useMessagingAi } from "../ai/MessagingAiContext";
import { BroadcastRichEditor } from "../../BroadcastRichEditor";
import type { BroadcastAttachmentMeta } from "../../BroadcastAttachmentField";
import { BuilderValidationBar } from "./BuilderValidationBar";
import { ComponentLibrary } from "./ComponentLibrary";
import { EmojiPicker } from "./EmojiPicker";
import { InlineKeyboardBuilder } from "./InlineKeyboardBuilder";
import { MessageCanvas } from "./MessageCanvas";
import { PropertiesPanel } from "./PropertiesPanel";
import { TelegramPhonePreview } from "./TelegramPhonePreview";
import type { BuilderLang, EditorMode } from "./types";
import { useMessageBuilder } from "./useMessageBuilder";

export function RichMessageBuilder({
  langTab,
  onLangTabChange,
  textAm,
  textEn,
  onTextAmChange,
  onTextEnChange,
  disabled,
  attachment,
  onAttachmentChange,
}: {
  langTab: BuilderLang;
  onLangTabChange: (tab: BuilderLang) => void;
  textAm: string;
  textEn: string;
  onTextAmChange: (v: string) => void;
  onTextEnChange: (v: string) => void;
  disabled?: boolean;
  attachment?: BroadcastAttachmentMeta | null;
  onAttachmentChange?: (attachment: BroadcastAttachmentMeta | null) => void;
}) {
  const [mode, setMode] = useState<EditorMode>("visual");
  const ai = useMessagingAi();

  const {
    blocks,
    selectedId,
    selectedBlock,
    keyboardRows,
    setSelectedId,
    setKeyboardRows,
    addBlock,
    updateBlock,
    deleteBlock,
    reorderBlocks,
    insertEmojiToSelected,
  } = useMessageBuilder(textAm, textEn, onTextAmChange, onTextEnChange, langTab);

  const activeText = langTab === "am" ? textAm : textEn;
  const onActiveTextChange = langTab === "am" ? onTextAmChange : onTextEnChange;
  const onActiveTextChangeRef = useRef(onActiveTextChange);
  onActiveTextChangeRef.current = onActiveTextChange;

  useEffect(() => {
    ai.registerApply((text) => onActiveTextChangeRef.current(text));
    return () => ai.registerApply(null);
  }, [ai.registerApply]);

  useEffect(() => {
    ai.setTargetText(activeText);
  }, [activeText, ai.setTargetText]);

  useEffect(() => {
    if (!onAttachmentChange) return;
    const fromText = extractFirstBcAttachment(textAm, textEn);
    if (!fromText) return;
    if (attachment?.id === fromText.id) return;
    onAttachmentChange({
      id: fromText.id,
      fileName: fromText.fileName,
      mime: fromText.mime,
      kind: fromText.kind,
      size: fromText.size,
    });
  }, [textAm, textEn, attachment?.id, onAttachmentChange]);

  const previewHtml = useMemo(() => {
    const parts = [textAm.trim(), textEn.trim()].filter(Boolean);
    return parts.join("\n\n");
  }, [textAm, textEn]);

  return (
    <div className="space-y-4">
      {/* Lang + mode toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2 rounded-xl border border-border bg-surface-muted/30 p-1">
          {(
            [
              { id: "am" as const, label: "አማርኛ" },
              { id: "en" as const, label: "English" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={cn(
                "flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold transition",
                langTab === tab.id ? "bg-surface-elevated text-heading shadow-soft" : "text-muted hover:text-fg"
              )}
              onClick={() => onLangTabChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1 rounded-xl border border-border bg-surface-muted/30 p-1">
          <button
            type="button"
            onClick={() => ai.setOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-primary transition hover:bg-primary/10"
          >
            <Sparkles className="h-4 w-4" />
            AI
          </button>
          <button
            type="button"
            onClick={() => setMode("visual")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition",
              mode === "visual" ? "bg-surface-elevated text-heading shadow-soft" : "text-muted hover:text-fg"
            )}
          >
            <Wand2 className="h-4 w-4" />
            Visual Builder
          </button>
          <button
            type="button"
            onClick={() => setMode("html")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition",
              mode === "html" ? "bg-surface-elevated text-heading shadow-soft" : "text-muted hover:text-fg"
            )}
          >
            <Code2 className="h-4 w-4" />
            HTML Editor
          </button>
        </div>
      </div>

      <BuilderValidationBar textAm={textAm} textEn={textEn} activeLang={langTab} />

      {mode === "visual" ? (
        <>
          <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_280px]">
            <ComponentLibrary onAdd={(type) => addBlock(type)} disabled={disabled} />

            <MessageCanvas
              blocks={blocks}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onDelete={deleteBlock}
              onReorder={reorderBlocks}
              onAddFromDrop={(type) => addBlock(type as import("./types").BuilderBlockType)}
              disabled={disabled}
            />

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <PropertiesPanel
                  block={selectedBlock}
                  onChange={updateBlock}
                  onInsertEmoji={insertEmojiToSelected}
                  onAttachmentChange={onAttachmentChange}
                  disabled={disabled}
                />
              </div>
              <EmojiPicker
                onSelect={(emoji) => {
                  if (selectedBlock) insertEmojiToSelected(emoji);
                  else if (blocks.length > 0) {
                    const last = blocks[blocks.length - 1];
                    setSelectedId(last.id);
                    const key = last.type === "emoji_block" ? "emojis" : "text";
                    updateBlock(last.id, { ...last.props, [key]: String(last.props[key] ?? "") + emoji });
                  }
                }}
                disabled={disabled}
              />
              <InlineKeyboardBuilder
                rows={keyboardRows}
                onChange={setKeyboardRows}
                lang={langTab}
                disabled={disabled}
              />
            </div>
          </div>

          <TelegramPhonePreview
            html={activeText}
            lang={langTab}
            keyboardRows={keyboardRows}
            attachment={attachment}
            sampleData={SAMPLE_PLAYER_DATA}
          />
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-muted">
              <LayoutTemplate className="h-3.5 w-3.5" />
              Classic HTML editor — full Telegram tag support
            </div>
            {langTab === "am" ? (
              <BroadcastRichEditor
                id="broadcast-am"
                label="Amharic message"
                hint="Shown first in the Telegram caption"
                value={textAm}
                onChange={onTextAmChange}
                dir="auto"
                rows={12}
                disabled={disabled}
              />
            ) : (
              <BroadcastRichEditor
                id="broadcast-en"
                label="English message"
                hint="Shown after Amharic when both are filled"
                value={textEn}
                onChange={onTextEnChange}
                dir="ltr"
                rows={12}
                disabled={disabled}
              />
            )}
            <EmojiPicker
              onSelect={(emoji) => onActiveTextChange(activeText + emoji)}
              disabled={disabled}
            />
            <InlineKeyboardBuilder
              rows={keyboardRows}
              onChange={setKeyboardRows}
              lang={langTab}
              disabled={disabled}
            />
          </div>
          <TelegramPhonePreview
            html={previewHtml}
            lang={langTab}
            keyboardRows={keyboardRows}
            attachment={attachment}
            sampleData={SAMPLE_PLAYER_DATA}
          />
        </div>
      )}

      <details className="rounded-xl border border-border/40 bg-surface-muted/10 px-4 py-3 text-xs text-muted">
        <summary className="cursor-pointer font-semibold text-fg">Sample player preview data</summary>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-muted/30 p-2 font-mono text-[10px]">
          {JSON.stringify(SAMPLE_PLAYER_DATA, null, 2)}
        </pre>
      </details>
    </div>
  );
}
