export type LifecycleStage =
  | "queued"
  | "sending"
  | "delivered"
  | "opened"
  | "clicked"
  | "deposit"
  | "revenue";

export const LIFECYCLE_STAGES: { id: LifecycleStage; label: string }[] = [
  { id: "queued", label: "Queued" },
  { id: "sending", label: "Sending" },
  { id: "delivered", label: "Delivered" },
  { id: "opened", label: "Opened" },
  { id: "clicked", label: "Clicked" },
  { id: "deposit", label: "Deposit" },
  { id: "revenue", label: "Revenue" },
];

/** Derive lifecycle progress from delivery status + deterministic mock for engagement stages. */
export function deriveLifecycle(
  entryId: string,
  status: "sent" | "failed",
  sentAt: number
): { stage: LifecycleStage; completed: LifecycleStage[] } {
  if (status === "failed") {
    return { stage: "sending", completed: ["queued"] };
  }

  const hash = [...entryId].reduce((a, c) => a + c.charCodeAt(0), 0);
  const ageH = (Date.now() - sentAt) / 3_600_000;
  const engagement = hash % 100;

  const completed: LifecycleStage[] = ["queued", "sending", "delivered"];
  let stage: LifecycleStage = "delivered";

  if (ageH > 0.1 && engagement > 15) {
    completed.push("opened");
    stage = "opened";
  }
  if (ageH > 0.5 && engagement > 35) {
    completed.push("clicked");
    stage = "clicked";
  }
  if (ageH > 2 && engagement > 55) {
    completed.push("deposit");
    stage = "deposit";
  }
  if (ageH > 6 && engagement > 75) {
    completed.push("revenue");
    stage = "revenue";
  }

  return { stage, completed };
}

export function exportDeliveryCsv(
  rows: {
    sentAt: number;
    recipientName: string;
    recipientChatId: string;
    contentPreview: string;
    status: string;
    source: string;
    sourceTitle?: string;
    errorMessage?: string;
  }[]
): void {
  const header = ["sent_at", "recipient", "chat_id", "content", "status", "source", "source_title", "error"];
  const lines = rows.map((r) =>
    [
      new Date(r.sentAt).toISOString(),
      r.recipientName,
      r.recipientChatId,
      `"${(r.contentPreview ?? "").replace(/"/g, '""')}"`,
      r.status,
      r.source,
      r.sourceTitle ?? "",
      r.errorMessage ?? "",
    ].join(",")
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `delivery-export-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
