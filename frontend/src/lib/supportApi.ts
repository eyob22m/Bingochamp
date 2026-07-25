import { getBackendUrl } from "./backendUrl";

export interface SupportChatMessage {
  id: string;
  ticketId: number;
  playerId: string;
  from: "player" | "support" | "system";
  text: string;
  createdAt: number;
  attachmentId?: string;
  attachmentMime?: string;
  attachmentName?: string;
  attachmentKind?: "image" | "document";
}

export interface SupportChatState {
  messages: SupportChatMessage[];
  ticketStatus: "open" | "closed" | null;
  enabled: boolean;
}

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export function supportAttachmentUrl(attachmentId: string, initData: string): string {
  const params = new URLSearchParams({ initData });
  return `${getBackendUrl()}/api/player/support/attachments/${encodeURIComponent(attachmentId)}?${params}`;
}

export async function fetchSupportMessages(
  initData: string,
  since = 0
): Promise<SupportChatState> {
  const params = new URLSearchParams({ initData });
  if (since > 0) params.set("since", String(since));

  const res = await fetch(`${getBackendUrl()}/api/player/support/messages?${params}`);
  if (!res.ok) {
    throw new Error("Failed to load support chat");
  }
  return res.json() as Promise<SupportChatState>;
}

export async function sendSupportMessage(
  initData: string,
  text: string
): Promise<{ message: SupportChatMessage; ticketStatus: "open" | "closed" | null }> {
  const res = await fetch(`${getBackendUrl()}/api/player/support/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initData, text }),
  });
  const data = (await res.json()) as {
    error?: string;
    message?: SupportChatMessage;
    ticketStatus?: "open" | "closed" | null;
  };
  if (!res.ok) {
    throw new Error(data.error ?? "Failed to send message");
  }
  return {
    message: data.message!,
    ticketStatus: data.ticketStatus ?? "open",
  };
}

export function readFileForUpload(file: File): Promise<{ fileBase64: string; fileMime: string; fileName: string }> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      reject(new Error("File is too large (max 5 MB)"));
      return;
    }
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"];
    const mime = file.type || "application/octet-stream";
    if (!allowed.includes(mime)) {
      reject(new Error("Use JPG, PNG, WEBP, or PDF"));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        fileBase64: String(reader.result ?? ""),
        fileMime: mime,
        fileName: file.name,
      });
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export async function sendSupportAttachment(
  initData: string,
  payload: { fileBase64: string; fileMime: string; fileName: string; caption?: string }
): Promise<{ message: SupportChatMessage; ticketStatus: "open" | "closed" | null }> {
  const res = await fetch(`${getBackendUrl()}/api/player/support/attachments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initData, ...payload }),
  });
  const data = (await res.json()) as {
    error?: string;
    message?: SupportChatMessage;
    ticketStatus?: "open" | "closed" | null;
  };
  if (!res.ok) {
    throw new Error(data.error ?? "Failed to upload document");
  }
  return {
    message: data.message!,
    ticketStatus: data.ticketStatus ?? "open",
  };
}
