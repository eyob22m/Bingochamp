import { AlertTriangle } from "lucide-react";
import { cn } from "../../../lib/utils";
import { getCharCount, isAmharicMissing, TELEGRAM_MAX_LENGTH } from "../../../lib/messaging/telegramHtml";
import { Badge } from "../../ui";

export function BuilderValidationBar({
  textAm,
  textEn,
  activeLang,
  className,
}: {
  textAm: string;
  textEn: string;
  activeLang: "am" | "en";
  className?: string;
}) {
  const activeText = activeLang === "am" ? textAm : textEn;
  const charCount = getCharCount(activeText);
  const amMissing = isAmharicMissing(textAm, textEn);
  const combinedCount = getCharCount(
    [textAm.trim(), textEn.trim()].filter(Boolean).join("\n\n")
  );

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-surface-muted/20 px-3 py-2",
        className
      )}
    >
      <span className="tabular-nums">
        <Badge variant={charCount.isOverLimit ? "danger" : "default"}>
          {activeLang === "am" ? "አማ" : "EN"}: {charCount.count}/{TELEGRAM_MAX_LENGTH}
        </Badge>
      </span>
      {combinedCount.count > TELEGRAM_MAX_LENGTH && (
        <span className="inline-flex items-center gap-1 text-xs text-error">
          <AlertTriangle className="h-3.5 w-3.5" />
          Combined message exceeds {TELEGRAM_MAX_LENGTH} chars
        </span>
      )}
      {charCount.isOverLimit && (
        <span className="inline-flex items-center gap-1 text-xs text-error">
          <AlertTriangle className="h-3.5 w-3.5" />
          Over Telegram limit — may be truncated
        </span>
      )}
      {amMissing && (
        <span className="inline-flex items-center gap-1 text-xs text-warning">
          <AlertTriangle className="h-3.5 w-3.5" />
          Amharic translation missing — will fall back to English
        </span>
      )}
      {!charCount.isOverLimit && !amMissing && (
        <span className="text-xs text-muted">{charCount.remaining} characters remaining</span>
      )}
    </div>
  );
}
