import { useEffect, useRef, useState } from "react";
import { FileImage, FileText, Film, Paperclip, X } from "lucide-react";
import { api } from "../lib/api";
import { useToast } from "../lib/toast";
import { cn } from "../lib/utils";
import { Button, Label } from "./ui";

export interface BroadcastAttachmentMeta {
  id: string;
  fileName: string;
  mime: string;
  kind: "image" | "document" | "video";
  size: number;
}

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4";
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIMES = new Set(ACCEPT.split(","));

function isAllowedMime(mime: string): boolean {
  return ALLOWED_MIMES.has(mime.toLowerCase());
}

function kindIcon(kind: BroadcastAttachmentMeta["kind"]) {
  if (kind === "image") return FileImage;
  if (kind === "video") return Film;
  return FileText;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function BroadcastAttachmentField({
  value,
  onChange,
  disabled,
}: {
  value: BroadcastAttachmentMeta | null;
  onChange: (attachment: BroadcastAttachmentMeta | null) => void;
  disabled?: boolean;
}) {
  const { push } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!value || value.kind !== "image") {
      setPreviewUrl(null);
      return;
    }
    let revoked = false;
    void api.fetchBroadcastAttachmentBlob(value.id).then((blob) => {
      if (revoked) return;
      setPreviewUrl(URL.createObjectURL(blob));
    });
    return () => {
      revoked = true;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.id, value?.kind]);

  const handleFile = async (file: File | null) => {
    if (!file || disabled) return;
    if (!isAllowedMime(file.type)) {
      push("error", "Unsupported file type. Use JPG, PNG, WEBP, GIF, PDF, or MP4.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size > MAX_BYTES) {
      push("error", "File is too large (max 10 MB)");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const meta = (await api.uploadBroadcastAttachment({
        fileBase64: base64,
        mime: file.type,
        fileName: file.name,
      })) as BroadcastAttachmentMeta;
      onChange(meta);
      push("success", "Attachment uploaded");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const Icon = value ? kindIcon(value.kind) : Paperclip;

  return (
    <div className="space-y-2">
      <Label>Attachment (optional)</Label>
      <p className="text-xs text-muted">Image, PDF, or MP4 video — max 10 MB. Sent as Telegram media with your message as caption.</p>

      {value ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-muted/20 p-3 sm:flex-row sm:items-center">
          {previewUrl && (
            <img src={previewUrl} alt="" className="h-20 w-20 rounded-lg object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Icon className="h-4 w-4 shrink-0 text-muted" />
              <p className="truncate text-sm font-medium text-fg">{value.fileName}</p>
            </div>
            <p className="mt-0.5 text-xs text-subtle">
              {value.kind} · {formatBytes(value.size)}
            </p>
          </div>
          {!disabled && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onChange(null)}
              aria-label="Remove attachment"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      ) : (
        <label
          className={cn(
            "flex min-h-[88px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface-muted/20 px-4 py-5 text-center transition hover:border-secondary/40 hover:bg-surface-muted/40",
            (disabled || uploading) && "pointer-events-none opacity-60"
          )}
        >
          <Paperclip className="h-5 w-5 text-muted" />
          <span className="text-sm font-medium text-fg">
            {uploading ? "Uploading…" : "Click to attach image, PDF, or video"}
          </span>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            disabled={disabled || uploading}
            onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
          />
        </label>
      )}
    </div>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}
