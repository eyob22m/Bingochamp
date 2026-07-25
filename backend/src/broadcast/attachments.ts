import { randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { BroadcastAttachment } from "./types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
export const BROADCAST_ATTACHMENTS_DIR = join(DATA_DIR, "broadcast-attachments");

const MAX_BYTES = 10 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "video/mp4": "mp4",
};

export function ensureBroadcastAttachmentsDir(): void {
  mkdirSync(BROADCAST_ATTACHMENTS_DIR, { recursive: true });
}

export function broadcastAttachmentKind(mime: string): BroadcastAttachment["kind"] | null {
  const m = mime.toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m === "video/mp4") return "video";
  if (m === "application/pdf") return "document";
  return null;
}

export function saveBroadcastAttachment(input: {
  fileBase64: string;
  mime: string;
  fileName?: string;
}): BroadcastAttachment {
  ensureBroadcastAttachmentsDir();

  const mime = input.mime.trim().toLowerCase();
  const kind = broadcastAttachmentKind(mime);
  if (!kind) {
    throw new Error("Unsupported file type. Use JPG, PNG, WEBP, GIF, PDF, or MP4.");
  }

  const base64 = input.fileBase64.replace(/^data:[^;]+;base64,/, "");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) throw new Error("File is empty");
  if (buffer.length > MAX_BYTES) throw new Error("File is too large (max 10 MB)");

  const ext = MIME_EXT[mime] ?? "bin";
  const id = `ba_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
  const safeName = (input.fileName?.trim() || `attachment.${ext}`)
    .replace(/[^\w.\-() ]+/g, "_")
    .slice(0, 120);
  const path = join(BROADCAST_ATTACHMENTS_DIR, `${id}.${ext}`);

  writeFileSync(path, buffer);

  return { id, fileName: safeName, mime, kind, size: buffer.length };
}

export function readBroadcastAttachmentFile(
  attachmentId: string
): { buffer: Buffer; mime: string; ext: string; fileName: string } | null {
  if (!/^ba_[a-z0-9_]+$/i.test(attachmentId)) return null;

  for (const [mime, ext] of Object.entries(MIME_EXT)) {
    const path = join(BROADCAST_ATTACHMENTS_DIR, `${attachmentId}.${ext}`);
    if (!existsSync(path)) continue;
    return { buffer: readFileSync(path), mime, ext, fileName: `${attachmentId}.${ext}` };
  }
  return null;
}
