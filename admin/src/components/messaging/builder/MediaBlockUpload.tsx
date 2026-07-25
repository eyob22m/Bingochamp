import { useEffect, useRef, useState } from "react";
import { Film, Image as ImageIcon, Loader2, Upload, X } from "lucide-react";
import { api } from "../../../lib/api";
import { useToast } from "../../../lib/toast";
import { cn } from "../../../lib/utils";
import type { BroadcastAttachmentMeta } from "../../BroadcastAttachmentField";
import { Button, Label } from "../../ui";
import type { BuilderBlockType } from "./types";

const MAX_BYTES = 10 * 1024 * 1024;

const ACCEPT_BY_TYPE: Record<"image" | "video" | "gif", string> = {
  image: "image/jpeg,image/png,image/webp",
  gif: "image/gif",
  video: "video/mp4",
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export function MediaBlockUpload({
  blockType,
  attachmentId,
  fileName,
  mime,
  size,
  disabled,
  onUploaded,
  onCleared,
}: {
  blockType: Extract<BuilderBlockType, "image" | "video" | "gif">;
  attachmentId?: string;
  fileName?: string;
  mime?: string;
  size?: number;
  disabled?: boolean;
  onUploaded: (meta: BroadcastAttachmentMeta) => void;
  onCleared: () => void;
}) {
  const { push } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const accept = ACCEPT_BY_TYPE[blockType];
  const allowed = new Set(accept.split(","));

  useEffect(() => {
    if (!attachmentId || blockType === "video") {
      setPreviewUrl(null);
      return;
    }
    let revoked = false;
    let objectUrl: string | null = null;
    void api
      .fetchBroadcastAttachmentBlob(attachmentId)
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!revoked) setPreviewUrl(null);
      });
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachmentId, blockType]);

  const handleFile = async (file: File | null) => {
    if (!file || disabled) return;
    if (!allowed.has(file.type.toLowerCase())) {
      push(
        "error",
        blockType === "video"
          ? "Use an MP4 video file"
          : blockType === "gif"
            ? "Use a GIF file"
            : "Use JPG, PNG, or WEBP"
      );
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
      onUploaded(meta);
      push("success", `${blockType === "gif" ? "GIF" : blockType === "video" ? "Video" : "Image"} uploaded`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const Icon = blockType === "video" ? Film : ImageIcon;

  return (
    <div className="space-y-2">
      <Label>File upload</Label>
      <p className="text-[11px] text-subtle">
        {blockType === "video"
          ? "MP4 up to 10 MB — must upload a file (Telegram cannot show video from a text placeholder)."
          : blockType === "gif"
            ? "GIF up to 10 MB — must upload a file for it to appear in Telegram."
            : "JPG, PNG, or WEBP up to 10 MB — must upload a file for it to appear in Telegram."}
      </p>

      {attachmentId ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-muted/20 p-3">
          {previewUrl && (
            <img src={previewUrl} alt="" className="max-h-36 w-full rounded-lg object-cover" />
          )}
          {blockType === "video" && (
            <div className="flex h-20 items-center justify-center rounded-lg bg-black/80 text-white">
              <Film className="h-6 w-6" />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-fg">{fileName || attachmentId}</p>
              <p className="text-[11px] text-subtle">
                {mime || "uploaded"}
                {typeof size === "number" && size > 0 ? ` · ${formatBytes(size)}` : ""}
              </p>
            </div>
            {!disabled && (
              <Button type="button" size="sm" variant="ghost" onClick={onCleared} aria-label="Remove file">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          {!disabled && (
            <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5">
              Replace file
              <input
                ref={inputRef}
                type="file"
                accept={accept}
                className="sr-only"
                disabled={uploading}
                onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </div>
      ) : (
        <label
          className={cn(
            "flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface-muted/20 px-3 py-4 text-center transition hover:border-primary/40 hover:bg-primary/5",
            (disabled || uploading) && "pointer-events-none opacity-60"
          )}
        >
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : (
            <Upload className="h-5 w-5 text-muted" />
          )}
          <span className="text-sm font-medium text-fg">
            {uploading ? "Uploading…" : `Upload ${blockType === "gif" ? "GIF" : blockType}`}
          </span>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="sr-only"
            disabled={disabled || uploading}
            onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
          />
        </label>
      )}
    </div>
  );
}

export function AttachmentThumb({
  attachmentId,
  kind,
  fileName,
}: {
  attachmentId: string;
  kind?: string;
  fileName?: string;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    void api
      .fetchBroadcastAttachmentBlob(attachmentId)
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!revoked) setPreviewUrl(null);
      });
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachmentId]);

  if (kind === "video") {
    return (
      <div className="flex h-20 items-center justify-center rounded-lg bg-black/80 text-white">
        <span className="text-2xl">▶️</span>
        {fileName && <span className="ml-2 max-w-[70%] truncate text-xs">{fileName}</span>}
      </div>
    );
  }

  if (previewUrl) {
    return <img src={previewUrl} alt="" className="max-h-32 rounded-lg object-cover" />;
  }

  return (
    <div className="flex h-20 items-center justify-center rounded-lg bg-surface-muted text-xs text-muted">
      {fileName || "Media uploaded"}
    </div>
  );
}
