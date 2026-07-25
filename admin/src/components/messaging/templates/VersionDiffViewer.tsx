import { cn } from "../../../lib/utils";

function diffLines(a: string, b: string): { type: "same" | "add" | "remove"; line: string }[] {
  const aLines = a.split("\n");
  const bLines = b.split("\n");
  const max = Math.max(aLines.length, bLines.length);
  const out: { type: "same" | "add" | "remove"; line: string }[] = [];
  for (let i = 0; i < max; i += 1) {
    const al = aLines[i];
    const bl = bLines[i];
    if (al === bl) {
      if (al !== undefined) out.push({ type: "same", line: al });
    } else {
      if (al !== undefined) out.push({ type: "remove", line: al });
      if (bl !== undefined) out.push({ type: "add", line: bl });
    }
  }
  return out;
}

export function VersionDiffViewer({
  before,
  after,
  labelBefore = "Previous",
  labelAfter = "Current",
}: {
  before: string;
  after: string;
  labelBefore?: string;
  labelAfter?: string;
}) {
  const lines = diffLines(before, after);
  const hasChanges = lines.some((l) => l.type !== "same");

  return (
    <div className="space-y-2">
      <div className="flex gap-4 text-[10px] font-bold uppercase tracking-wide text-muted">
        <span className="text-error">{labelBefore}</span>
        <span className="text-success">{labelAfter}</span>
      </div>
      {!hasChanges ? (
        <p className="text-sm text-muted">No differences</p>
      ) : (
        <pre className="max-h-64 overflow-auto rounded-xl border border-border bg-surface-muted/20 p-3 font-mono text-xs leading-relaxed">
          {lines.map((row, i) => (
            <div
              key={i}
              className={cn(
                row.type === "add" && "bg-success/10 text-success",
                row.type === "remove" && "bg-error/10 text-error line-through"
              )}
            >
              {row.type === "add" ? "+ " : row.type === "remove" ? "- " : "  "}
              {row.line}
            </div>
          ))}
        </pre>
      )}
    </div>
  );
}
