import type { BroadcastInput } from "./types.js";
import { readBroadcastAttachmentFile } from "./attachments.js";
import { extractFirstBcAttachment } from "./mediaMarkers.js";

export function hasBroadcastContent(input: BroadcastInput): boolean {
  return Boolean(
    input.templateId?.trim() ||
      input.textEn?.trim() ||
      input.textAm?.trim() ||
      input.attachmentId?.trim() ||
      extractFirstBcAttachment(input.textAm ?? "", input.textEn ?? "")
  );
}

export function assertBroadcastContent(input: BroadcastInput): void {
  if (!hasBroadcastContent(input)) {
    throw new Error("Add message text or attach a file.");
  }
}

export function resolveAttachmentMeta(attachmentId: string | null | undefined) {
  if (!attachmentId?.trim()) return null;
  const file = readBroadcastAttachmentFile(attachmentId.trim());
  if (!file) throw new Error("Attachment not found. Upload again.");
  const kind =
    file.mime.startsWith("image/")
      ? "image"
      : file.mime === "video/mp4"
        ? "video"
        : "document";
  return {
    id: attachmentId.trim(),
    fileName: file.fileName,
    mime: file.mime,
    kind,
    size: file.buffer.length,
  } as const;
}
