import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Sparkles, X } from "lucide-react";
import { useToast } from "../../../lib/toast";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui";

type AiAction =
  | "generate"
  | "improve"
  | "translate"
  | "rewrite"
  | "shorten"
  | "engagement"
  | "emojis";

const ACTIONS: { id: AiAction; label: string; emoji: string }[] = [
  { id: "generate", label: "Generate Message", emoji: "✨" },
  { id: "improve", label: "Improve Copy", emoji: "✨" },
  { id: "translate", label: "Translate", emoji: "✨" },
  { id: "rewrite", label: "Rewrite", emoji: "✨" },
  { id: "shorten", label: "Shorten", emoji: "✨" },
  { id: "engagement", label: "Increase Engagement", emoji: "✨" },
  { id: "emojis", label: "Add Emojis", emoji: "✨" },
];

interface AiContextValue {
  open: boolean;
  setOpen: (v: boolean) => void;
  setTargetText: (t: string) => void;
  registerApply: (fn: ((text: string) => void) | null) => void;
}

const MessagingAiContext = createContext<AiContextValue | null>(null);

export function MessagingAiProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const onApplyRef = useRef<((text: string) => void) | null>(null);
  const targetTextRef = useRef("");

  const registerApply = useCallback((fn: ((text: string) => void) | null) => {
    onApplyRef.current = fn;
  }, []);

  const setTargetText = useCallback((text: string) => {
    targetTextRef.current = text;
  }, []);

  const value = useMemo(
    () => ({ open, setOpen, setTargetText, registerApply }),
    [open, setTargetText, registerApply]
  );

  return (
    <MessagingAiContext.Provider value={value}>
      {children}
      <MessagingAiPanel onApplyRef={onApplyRef} targetTextRef={targetTextRef} />
    </MessagingAiContext.Provider>
  );
}

export function useMessagingAi() {
  const ctx = useContext(MessagingAiContext);
  if (!ctx) throw new Error("useMessagingAi outside provider");
  return ctx;
}

function MessagingAiPanel({
  onApplyRef,
  targetTextRef,
}: {
  onApplyRef: React.MutableRefObject<((text: string) => void) | null>;
  targetTextRef: React.MutableRefObject<string>;
}) {
  const { open, setOpen } = useMessagingAi();
  const { push } = useToast();
  const [prompt, setPrompt] = useState("");
  const [targetText, setTargetText] = useState("");

  useEffect(() => {
    if (open) setTargetText(targetTextRef.current);
  }, [open, targetTextRef]);

  const runAction = (action: AiAction) => {
    const context = targetTextRef.current;
    const previews: Record<AiAction, string> = {
      generate: "<b>Welcome {firstName}!</b> 🎉 Your balance is {balance}. Play now!",
      improve: context ? `${context}\n\n<i>— polished for clarity and tone</i>` : "<b>Improved copy preview</b>",
      translate: context ? `[AM] ${context}` : "እንኳን ደህና መጡ {firstName}!",
      rewrite: context ? context.replace(/<[^>]+>/g, "").trim() + " ✨" : "Rewritten message preview",
      shorten: context ? context.slice(0, Math.min(120, context.length)) + "…" : "Short version",
      engagement: (context || "Play now") + " 🎰🏆💰 Join today's jackpot!",
      emojis: (context || "Hello") + " 🎉🎮💎",
    };
    const result = previews[action];
    setPrompt(result);
    push("success", `${action} preview ready (AI backend not connected)`);
  };

  const apply = () => {
    const onApply = onApplyRef.current;
    if (prompt && onApply) {
      onApply(prompt);
      push("success", "Applied to editor");
      setOpen(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <button type="button" className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm lg:hidden" aria-label="Close assistant" onClick={() => setOpen(false)} />
      <aside
        className={cn(
          "fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-border bg-surface-elevated shadow-elevated transition-transform duration-300",
          open ? "translate-x-0" : "translate-x-full"
        )}
        aria-label="AI messaging assistant"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <div>
              <p className="font-semibold text-heading">AI Assistant</p>
              <p className="text-[10px] text-muted">Preview UI — no backend yet</p>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-muted hover:bg-surface-muted" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="grid gap-2">
            {ACTIONS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => runAction(a.id)}
                className="rounded-xl border border-border/60 bg-surface-muted/20 px-3 py-2.5 text-left text-sm font-medium transition hover:border-primary/30 hover:bg-primary/5"
              >
                {a.emoji} {a.label}
              </button>
            ))}
          </div>

          <div>
            <label className="text-xs font-semibold text-muted">Context (from editor)</label>
            <textarea
              className="admin-input mt-1 min-h-[72px] w-full font-mono text-xs"
              value={targetText}
              onChange={(e) => {
                setTargetText(e.target.value);
                targetTextRef.current = e.target.value;
              }}
              placeholder="Selected message text…"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-muted">Preview output</label>
            <textarea className="admin-input mt-1 min-h-[120px] w-full font-mono text-xs" value={prompt} onChange={(e) => setPrompt(e.target.value)} readOnly={!prompt} />
          </div>
        </div>

        <div className="border-t border-border p-4">
          <Button variant="primary" className="w-full" disabled={!prompt} onClick={apply}>
            Apply to editor
          </Button>
        </div>
      </aside>
    </>
  );
}

export function MessagingAiFab() {
  const { setOpen, open } = useMessagingAi();
  return (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      className="fixed bottom-6 right-6 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-primary to-secondary text-white shadow-elevated transition hover:scale-105 focus:outline-none focus:ring-2 focus:ring-primary/50"
      aria-label="Open AI assistant"
    >
      <Sparkles className="h-6 w-6" />
    </button>
  );
}
