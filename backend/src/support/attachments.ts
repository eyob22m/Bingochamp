import { randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
export const SUPPORT_ATTACHMENTS_DIR = join(DATA_DIR, "support-attachments");

const MAX_BYTES = 5 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export type SupportAttachmentKind = "image" | "document";

export interface SavedSupportAttachment {
  id: string;
  playerId: string;
  fileName: string;
  mime: string;
  kind: SupportAttachmentKind;
  size: number;
}

export function ensureSupportAttachmentsDir(): void {
  mkdirSync(SUPPORT_ATTACHMENTS_DIR, { recursive: true });
}

export function supportAttachmentKind(mime: string): SupportAttachmentKind | null {
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf") return "document";
  return null;
}

export function saveSupportAttachment(input: {
  playerId: string;
  fileBase64: string;
  mime: string;
  fileName?: string;
}): SavedSupportAttachment {
  ensureSupportAttachmentsDir();

  const mime = input.mime.trim().toLowerCase();
  const kind = supportAttachmentKind(mime);
  if (!kind) {
    throw new Error("Unsupported file type. Use JPG, PNG, WEBP, or PDF.");
  }

  const base64 = input.fileBase64.replace(/^data:[^;]+;base64,/, "");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) throw new Error("File is empty");
  if (buffer.length > MAX_BYTES) throw new Error("File is too large (max 5 MB)");

  const ext = MIME_EXT[mime] ?? (kind === "image" ? "jpg" : "pdf");
  const id = `sa_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
  const safeName = (input.fileName?.trim() || `document.${ext}`).replace(/[^\w.\-() ]+/g, "_").slice(0, 120);
  const path = join(SUPPORT_ATTACHMENTS_DIR, `${id}.${ext}`);

  writeFileSync(path, buffer);

  return {
    id,
    playerId: input.playerId,
    fileName: safeName,
    mime,
    kind,
    size: buffer.length,
  };
}

export function readSupportAttachmentFile(
  attachmentId: string
): { buffer: Buffer; mime: string; ext: string } | null {
  if (!/^sa_[a-z0-9_]+$/i.test(attachmentId)) return null;

  for (const [mime, ext] of Object.entries(MIME_EXT)) {
    const path = join(SUPPORT_ATTACHMENTS_DIR, `${attachmentId}.${ext}`);
    if (!existsSync(path)) continue;
    return { buffer: readFileSync(path), mime, ext };
  }
  return null;
}

export function attachmentBelongsToPlayer(
  attachmentId: string | undefined,
  playerId: string,
  messages: { playerId: string; attachmentId?: string }[]
): boolean {
  if (!attachmentId) return false;
  return messages.some((m) => m.playerId === playerId && m.attachmentId === attachmentId);
}
