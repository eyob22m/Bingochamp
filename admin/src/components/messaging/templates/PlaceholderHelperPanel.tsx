import { Copy } from "lucide-react";
import { PLACEHOLDER_GROUPS } from "../../../lib/messaging/placeholderCatalog";
import { useToast } from "../../../lib/toast";

export function PlaceholderHelperPanel({ onInsert }: { onInsert?: (token: string) => void }) {
  const { push } = useToast();

  const copy = (key: string) => {
    const token = `{${key}}`;
    void navigator.clipboard.writeText(token);
    push("success", `Copied ${token}`);
    onInsert?.(token);
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm">
      <div className="border-b border-border/60 px-4 py-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">Placeholders</p>
        <p className="text-[11px] text-subtle">Click to copy — filled when messages send</p>
      </div>
      <div className="max-h-72 space-y-4 overflow-y-auto p-4">
        {PLACEHOLDER_GROUPS.map((group) => (
          <div key={group.category}>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-subtle">{group.category}</p>
            <div className="space-y-1">
              {group.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => copy(item.key)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left transition hover:border-primary/20 hover:bg-primary/5"
                >
                  <span>
                    <code className="font-mono text-xs text-primary">{`{${item.key}}`}</code>
                    <span className="ml-2 text-[11px] text-muted">{item.description}</span>
                  </span>
                  <Copy className="h-3 w-3 shrink-0 text-muted" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
