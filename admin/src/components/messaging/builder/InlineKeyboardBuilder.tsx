import { Plus, Trash2, GripVertical } from "lucide-react";
import { Button, Input, Label, Select } from "../../ui";
import { cn } from "../../../lib/utils";
import { newButtonId } from "./constants";
import type { KeyboardButton, KeyboardButtonKind } from "./types";

export function InlineKeyboardBuilder({
  rows,
  onChange,
  lang,
  disabled,
}: {
  rows: KeyboardButton[][];
  onChange: (rows: KeyboardButton[][]) => void;
  lang: "am" | "en";
  disabled?: boolean;
}) {
  const addRow = () => {
    onChange([...rows, []]);
  };

  const addButton = (rowIndex: number) => {
    const next = rows.map((row, i) =>
      i === rowIndex
        ? [
            ...row,
            {
              id: newButtonId(),
              text: "Button",
              textAm: "አዝራር",
              kind: "url" as KeyboardButtonKind,
              target: "https://",
            },
          ]
        : row
    );
    onChange(next);
  };

  const updateButton = (rowIndex: number, btnIndex: number, patch: Partial<KeyboardButton>) => {
    onChange(
      rows.map((row, ri) =>
        ri === rowIndex ? row.map((btn, bi) => (bi === btnIndex ? { ...btn, ...patch } : btn)) : row
      )
    );
  };

  const removeButton = (rowIndex: number, btnIndex: number) => {
    const next = rows
      .map((row, ri) => (ri === rowIndex ? row.filter((_, bi) => bi !== btnIndex) : row))
      .filter((row) => row.length > 0);
    onChange(next);
  };

  const removeRow = (rowIndex: number) => {
    onChange(rows.filter((_, i) => i !== rowIndex));
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Inline keyboard</p>
          <p className="text-[11px] text-subtle">Preview only — not sent with campaigns yet</p>
        </div>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={addRow}>
          <Plus className="h-3.5 w-3.5" />
          Row
        </Button>
      </div>
      <div className="max-h-64 space-y-3 overflow-y-auto p-3">
        {rows.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">No keyboard buttons — add a row to start</p>
        ) : (
          rows.map((row, rowIndex) => (
            <div key={rowIndex} className="rounded-xl border border-border/50 bg-surface-muted/20 p-2">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-subtle">
                  <GripVertical className="h-3 w-3" />
                  Row {rowIndex + 1}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeRow(rowIndex)}
                  className="rounded p-1 text-muted hover:bg-error/10 hover:text-error"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              <div className="space-y-2">
                {row.map((btn, btnIndex) => (
                  <div key={btn.id} className="grid gap-2 rounded-lg border border-border/40 bg-surface-elevated/60 p-2 sm:grid-cols-2">
                    <div>
                      <Label className="text-[10px]">Label ({lang === "am" ? "Amharic" : "English"})</Label>
                      <Input
                        className="mt-1 text-xs"
                        disabled={disabled}
                        value={lang === "am" ? btn.textAm : btn.text}
                        onChange={(e) =>
                          updateButton(rowIndex, btnIndex, lang === "am" ? { textAm: e.target.value } : { text: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-[10px]">Type</Label>
                      <Select
                        className="mt-1 text-xs"
                        disabled={disabled}
                        value={btn.kind}
                        onChange={(e) => updateButton(rowIndex, btnIndex, { kind: e.target.value as KeyboardButtonKind })}
                      >
                        <option value="url">URL</option>
                        <option value="callback">Callback</option>
                        <option value="web_app">Web App</option>
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="text-[10px]">
                        {btn.kind === "callback" ? "Callback data" : btn.kind === "web_app" ? "Web App URL" : "URL"}
                      </Label>
                      <Input
                        className="mt-1 font-mono text-xs"
                        disabled={disabled}
                        value={btn.target}
                        onChange={(e) => updateButton(rowIndex, btnIndex, { target: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2 flex justify-end">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => removeButton(rowIndex, btnIndex)}
                        className="text-xs text-error hover:underline"
                      >
                        Remove button
                      </button>
                    </div>
                  </div>
                ))}
                <Button size="sm" variant="ghost" disabled={disabled} onClick={() => addButton(rowIndex)} className="w-full">
                  <Plus className="h-3.5 w-3.5" />
                  Add button
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function TelegramKeyboardPreview({
  rows,
  lang,
  theme,
}: {
  rows: KeyboardButton[][];
  lang: "am" | "en";
  theme: "light" | "dark";
}) {
  if (!rows.length) return null;
  return (
    <div className={cn("space-y-1.5 px-2 pb-2", theme === "dark" ? "bg-[#0e1621]" : "bg-[#e8ecf0]")}>
      {rows.map((row, i) => (
        <div key={i} className="flex gap-1.5">
          {row.map((btn) => (
            <button
              key={btn.id}
              type="button"
              className={cn(
                "flex-1 rounded-lg px-2 py-2 text-center text-xs font-medium transition",
                theme === "dark"
                  ? "bg-[#2b5278] text-[#6ab2f2] hover:bg-[#346699]"
                  : "bg-white text-[#3390ec] shadow-sm hover:bg-[#f4f8fc]"
              )}
            >
              {lang === "am" ? btn.textAm || btn.text : btn.text}
              {btn.kind === "web_app" && <span className="ml-1 opacity-60">↗</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
