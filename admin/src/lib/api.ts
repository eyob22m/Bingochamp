import { getToken, handleUnauthorizedSession } from "./auth";
import { getApiBase, isLocalhostUrl, isNativeApp } from "./apiBase";

function networkError(): Error {
  const hint = isNativeApp()
    ? "Cannot reach the server. Use your PC's LAN IP (not localhost), e.g. http://192.168.1.4:3001. Ensure the backend is running and your phone is on the same Wi‑Fi."
    : `Cannot reach the backend at ${getApiBase() || "this server"}. Check that the server is running.`;
  return new Error(hint);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const BASE = getApiBase();
  if (isNativeApp()) {
    if (!BASE) {
      throw new Error("Enter your backend server URL (e.g. http://192.168.1.4:3001)");
    }
    if (isLocalhostUrl(BASE)) {
      throw new Error(
        "localhost does not work on a phone. Use your PC's LAN IP instead, e.g. http://192.168.1.4:3001"
      );
    }
  }

  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...options, headers });
  } catch {
    throw networkError();
  }

  let data: T & { error?: string };
  try {
    data = (await res.json()) as T & { error?: string };
  } catch {
    throw new Error(
      isNativeApp()
        ? `Invalid response from ${BASE || "server"}. Check the backend URL and that the server is running.`
        : `Invalid response from backend at ${BASE || "this server"}.`
    );
  }

  if (res.status === 401 && !path.includes("/auth/login")) {
    handleUnauthorizedSession();
    throw new Error(data.error ?? "Invalid or expired session. Please sign in again.");
  }

  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

const RECORDING_EXTENSIONS = ["mp3", "wav", "ogg"] as const;

type HumanVoiceStatusPayload = {
  gender: string;
  callStyle: string;
  total: number;
  presentCount: number;
  missingCount: number;
  complete: boolean;
  present: { stem: string; file: string; script: string }[];
  missing: { stem: string; script: string }[];
  audioBasePath: string;
  revision?: number;
};

/** Same normalization as upload: uppercase, no spaces/hyphens (G-49 → G49). */
function normalizeRecordingStem(stem: string): string {
  const trimmed = stem.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "bingo" || lower === "out") return lower;
  return trimmed.replace(/\s/g, "").replace(/-/g, "").toUpperCase();
}

async function checkRecordingExists(
  gender: "male" | "female",
  stem: string,
  audioBasePath: string
): Promise<{
  exists: boolean;
  file: string | null;
  normalizedStem: string;
  checkedPaths: string[];
  resolvedPath: string | null;
}> {
  const normalizedStem = normalizeRecordingStem(stem);
  const base = audioBasePath.replace(/\/$/, "");
  const checkedPaths = RECORDING_EXTENSIONS.map((ext) => `${base}/${normalizedStem}.${ext}`);
  console.log(
    `[voice-check] gender=${gender} stem=${stem} normalized=${normalizedStem} checking=${checkedPaths.join(", ")}`
  );

  const resolved = await request<{
    stem: string;
    file: string | null;
    path: string;
    triedStems: string[];
    triedUrls: string[];
    url: string | null;
    ttsFallback?: string | null;
  }>(`/api/voice/resolve/${gender}/${encodeURIComponent(normalizedStem)}`);

  if (resolved.file) {
    console.log(
      `[voice-check] found gender=${gender} stem=${normalizedStem} file=${resolved.file} path=${resolved.path} url=${resolved.url ?? "n/a"}`
    );
    return {
      exists: true,
      file: resolved.file,
      normalizedStem,
      checkedPaths,
      resolvedPath: resolved.path,
    };
  }

  console.warn(
    `[voice-check] missing gender=${gender} stem=${normalizedStem} checked=${checkedPaths.join(", ")} backendPath=${resolved.path} ttsFallback=${resolved.ttsFallback ?? "none"}`
  );
  return {
    exists: false,
    file: null,
    normalizedStem,
    checkedPaths,
    resolvedPath: resolved.path,
  };
}

async function getRecordingStatus(
  gender: "male" | "female",
  callStyle: "letter-number" | "number-only"
): Promise<HumanVoiceStatusPayload> {
  const status = await request<HumanVoiceStatusPayload>(
    `/api/admin/voice/human/${gender}/status?callStyle=${callStyle}`
  );

  const presentByStem = new Map(status.present.map((clip) => [normalizeRecordingStem(clip.stem), clip]));
  const reconciledMissing: { stem: string; script: string }[] = [];

  for (const clip of status.missing) {
    const normalizedStem = normalizeRecordingStem(clip.stem);
    const check = await checkRecordingExists(gender, clip.stem, status.audioBasePath);
    if (check.exists && check.file) {
      presentByStem.set(normalizedStem, {
        stem: normalizedStem,
        file: check.file,
        script: clip.script,
      });
      continue;
    }
    reconciledMissing.push({ ...clip, stem: normalizedStem });
  }

  const present = [...presentByStem.values()].sort((a, b) => a.stem.localeCompare(b.stem, undefined, { numeric: true }));
  return {
    ...status,
    present,
    missing: reconciledMissing,
    presentCount: present.length,
    missingCount: reconciledMissing.length,
    complete: reconciledMissing.length === 0,
  };
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; admin: { id: string; email: string; name: string; role: string } }>(
      "/api/admin/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) }
    ),
  logout: () => request<{ ok: boolean }>("/api/admin/auth/logout", { method: "POST" }),
  me: () => request<{ admin: unknown; permissions: string[] }>("/api/admin/auth/me"),
  changeCredentials: (body: { currentPassword: string; email?: string; newPassword?: string }) =>
    request<{ admin: { id: string; email: string; name: string; role: string } }>(
      "/api/admin/auth/credentials",
      { method: "PATCH", body: JSON.stringify(body) }
    ),

  overview: () => request<Record<string, unknown>>("/api/admin/overview"),
  games: () => request<{ rooms: unknown[]; winners: unknown[] }>("/api/admin/games"),
  gameRoom: (roomId: string) => request(`/api/admin/games/rooms/${encodeURIComponent(roomId)}`),
  createRoom: (roomId: string, config?: Record<string, number>) =>
    request("/api/admin/games/rooms", { method: "POST", body: JSON.stringify({ roomId, config }) }),
  setupJackpot: (config: Record<string, unknown>) =>
    request("/api/admin/games/jackpot/setup", { method: "POST", body: JSON.stringify({ config }) }),
  updateRoom: (roomId: string, body: Record<string, unknown>) =>
    request(`/api/admin/games/rooms/${roomId}`, { method: "PATCH", body: JSON.stringify(body) }),
  scheduleRoom: (roomId: string) =>
    request(`/api/admin/games/rooms/${roomId}/schedule`, { method: "POST" }),
  stopRoom: (roomId: string) =>
    request(`/api/admin/games/rooms/${roomId}/stop`, { method: "POST" }),
  forcePhase: (roomId: string, phase: string) =>
    request(`/api/admin/games/rooms/${roomId}/force-phase`, {
      method: "POST",
      body: JSON.stringify({ phase }),
    }),
  bots: () =>
    request<{ items: unknown[] }>("/api/admin/bots"),
  createBot: (body: Record<string, unknown>) =>
    request<{ item: unknown }>("/api/admin/bots", { method: "POST", body: JSON.stringify(body) }),
  updateBot: (id: string, body: Record<string, unknown>) =>
    request<{ item: unknown }>(`/api/admin/bots/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  topUpBot: (id: string, amount: number) =>
    request<{ item: unknown }>(`/api/admin/bots/${encodeURIComponent(id)}/topup`, {
      method: "POST",
      body: JSON.stringify({ amount }),
    }),
  deleteBot: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/bots/${encodeURIComponent(id)}`, { method: "DELETE" }),

  rooms: () => request<unknown[]>("/api/admin/rooms"),
  users: (opts?: { q?: string; status?: string; limit?: number; offset?: number }) => {
    const params = new URLSearchParams();
    if (opts?.q) params.set("q", opts.q);
    if (opts?.status && opts.status !== "all") params.set("status", opts.status);
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    if (opts?.offset != null) params.set("offset", String(opts.offset));
    const qs = params.toString();
    return request<{
      users: unknown[];
      suspended: unknown[];
      summary?: {
        total: number;
        online: number;
        registered: number;
        suspended: number;
        totalBalance: number;
      };
      total?: number;
      limit?: number;
      offset?: number;
      hasMore?: boolean;
    }>(`/api/admin/users${qs ? `?${qs}` : ""}`);
  },
  user: (playerId: string) => request(`/api/admin/users/${encodeURIComponent(playerId)}`),
  suspendUser: (playerId: string, reason: string) =>
    request(`/api/admin/users/${encodeURIComponent(playerId)}/suspend`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  reactivateUser: (playerId: string) =>
    request(`/api/admin/users/${encodeURIComponent(playerId)}/reactivate`, { method: "POST" }),
  adjustBalance: (playerId: string, delta: number, note: string) =>
    request(`/api/admin/users/${encodeURIComponent(playerId)}/adjust-balance`, {
      method: "POST",
      body: JSON.stringify({ delta, note }),
    }),

  registrations: (opts?: {
    from?: number;
    to?: number;
    status?: string;
    limit?: number;
    offset?: number;
  }) => {
    const params = new URLSearchParams();
    if (opts?.from != null) params.set("from", String(opts.from));
    if (opts?.to != null) params.set("to", String(opts.to));
    if (opts?.status && opts.status !== "all") params.set("status", opts.status);
    if (opts?.limit) params.set("limit", String(opts.limit));
    if (opts?.offset != null) params.set("offset", String(opts.offset));
    const qs = params.toString();
    return request<{
      attempts: Array<{
        id: string;
        timestamp: number;
        playerId: string | null;
        telegramUserId: number | null;
        playerName: string;
        phone: string | null;
        status: "success" | "failed";
        failureReason: string | null;
        failureReasonLabel?: string;
        failureDetail: string | null;
        source: string;
      }>;
      summary: { total: number; successful: number; failed: number; successRate: number };
      total?: number;
      hasMore?: boolean;
    }>(`/api/admin/registrations${qs ? `?${qs}` : ""}`);
  },
  registrationsExport: async (opts?: {
    from?: number;
    to?: number;
    status?: string;
    format?: "csv" | "json";
  }) => {
    const params = new URLSearchParams();
    if (opts?.from != null) params.set("from", String(opts.from));
    if (opts?.to != null) params.set("to", String(opts.to));
    if (opts?.status && opts.status !== "all") params.set("status", opts.status);
    params.set("format", opts?.format ?? "csv");
    const headers: HeadersInit = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${getApiBase()}/api/admin/registrations/export?${params}`, { headers });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error ?? `Export failed (${res.status})`);
    }
    if ((opts?.format ?? "csv") === "json") return res.json();
    return res.blob();
  },
  approveRegistration: (
    attemptId: string,
    body: { phone?: string; firstName?: string; lastName?: string; note?: string }
  ) =>
    request<{
      ok: boolean;
      playerId?: string;
      phone?: string | null;
      balance?: number;
      alreadyRegistered?: boolean;
    }>(`/api/admin/registrations/${encodeURIComponent(attemptId)}/approve`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deposits: (status?: string) =>
    request<unknown[]>(`/api/admin/wallet/deposits${status ? `?status=${status}` : ""}`),
  approveDeposit: (id: string) =>
    request(`/api/admin/wallet/deposits/${id}/approve`, { method: "POST" }),
  rejectDeposit: (id: string, note?: string) =>
    request(`/api/admin/wallet/deposits/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  withdrawals: (status?: string) =>
    request<unknown[]>(`/api/admin/wallet/withdrawals${status ? `?status=${status}` : ""}`),
  approveWithdrawal: (id: string) =>
    request(`/api/admin/wallet/withdrawals/${id}/approve`, { method: "POST" }),
  rejectWithdrawal: (id: string, note?: string) =>
    request(`/api/admin/wallet/withdrawals/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  ledger: (limit = 100) => request<unknown[]>(`/api/admin/wallet/ledger?limit=${limit}`),

  smsGatewayStatus: () => request<Record<string, unknown>>("/api/admin/sms-gateway/status"),
  smsGatewayPairing: (publicBase: string, deviceId?: string) => {
    const q = new URLSearchParams({ publicBase });
    if (deviceId) q.set("deviceId", deviceId);
    return request<{ payload: Record<string, unknown>; json: string }>(
      `/api/admin/sms-gateway/pairing?${q.toString()}`
    );
  },
  smsGatewayTransfers: (params?: { limit?: number; status?: string; provider?: string }) => {
    const q = new URLSearchParams();
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.status) q.set("status", params.status);
    if (params?.provider) q.set("provider", params.provider);
    const qs = q.toString();
    return request<{ transfers: unknown[]; stats: Record<string, unknown> }>(
      `/api/admin/sms-gateway/transfers${qs ? `?${qs}` : ""}`
    );
  },
  rejectSmsTransfer: (txnId: string) =>
    request(`/api/admin/sms-gateway/transfers/${encodeURIComponent(txnId)}/reject`, { method: "POST" }),
  expireSmsTransfer: (txnId: string) =>
    request(`/api/admin/sms-gateway/transfers/${encodeURIComponent(txnId)}/expire`, { method: "POST" }),

  monitoring: () => request<Record<string, unknown>>("/api/admin/monitoring"),
  monitoringAction: (action: "clear-cache" | "clean-temp" | "clear-logs" | "restart-server") =>
    request<{ ok: boolean; message: string; result?: Record<string, unknown> }>(
      `/api/admin/monitoring/actions/${action}`,
      { method: "POST" }
    ),
  security: () =>
    request<{ events: unknown[]; auditLogs: unknown[]; suspended: unknown[] }>("/api/admin/security"),
  analytics: (days = 30) => request(`/api/admin/analytics?days=${days}`),
  financeDashboard: (params?: { days?: number; from?: number; to?: number; period?: "day" | "week" | "month" }) => {
    const q = new URLSearchParams();
    if (params?.days) q.set("days", String(params.days));
    if (params?.from) q.set("from", String(params.from));
    if (params?.to) q.set("to", String(params.to));
    if (params?.period) q.set("period", params.period);
    return request<Record<string, unknown>>(`/api/admin/finance/dashboard?${q}`);
  },
  financeExport: async (params?: { days?: number; from?: number; to?: number; period?: "day" | "week" | "month"; format?: "csv" | "json" }) => {
    const q = new URLSearchParams();
    q.set("days", String(params?.days ?? 30));
    if (params?.from) q.set("from", String(params.from));
    if (params?.to) q.set("to", String(params.to));
    if (params?.period) q.set("period", params.period);
    q.set("format", params?.format ?? "csv");
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${getApiBase()}/api/admin/finance/export?${q}`, { headers });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      throw new Error(data.error ?? `Export failed (${res.status})`);
    }
    if ((params?.format ?? "csv") === "json") {
      return res.json();
    }
    return res.blob();
  },

  settings: () => request<Record<string, unknown>>("/api/admin/settings"),
  miniAppContent: () => request<Record<string, unknown>>("/api/admin/mini-app-content"),
  voiceSettings: () =>
    request<{ voiceCallouts?: unknown }>("/api/admin/voice/settings"),
  updateSettings: (body: Record<string, unknown>) =>
    request("/api/admin/settings", { method: "PATCH", body: JSON.stringify(body) }),
  humanVoiceStatus: (gender: "male" | "female", callStyle: "letter-number" | "number-only") =>
    getRecordingStatus(gender, callStyle),
  uploadHumanVoice: (
    gender: "male" | "female",
    stem: string,
    body: { ext: string; audioBase64: string; callStyle: "letter-number" | "number-only" }
  ) =>
    request<{
      ok: boolean;
      file: string;
      savedPath?: string;
      publicUrl?: string;
      normalizedStem?: string;
      status: Record<string, unknown>;
    }>(
      `/api/admin/voice/human/${gender}/${encodeURIComponent(stem)}`,
      { method: "PUT", body: JSON.stringify(body) }
    ),
  resolveVoiceClip: (gender: "male" | "female", stem: string) =>
    request<{
      stem: string;
      file: string | null;
      path: string;
      triedStems: string[];
      triedUrls: string[];
      url: string | null;
      fallbackAmharicUrl: string | null;
    }>(`/api/voice/resolve/${gender}/${encodeURIComponent(stem)}`),
  deleteHumanVoice: (
    gender: "male" | "female",
    stem: string,
    callStyle: "letter-number" | "number-only"
  ) =>
    request<{ ok: boolean; status: Record<string, unknown> }>(
      `/api/admin/voice/human/${gender}/${encodeURIComponent(stem)}?callStyle=${callStyle}`,
      { method: "DELETE" }
    ),
  testEmailNotification: () =>
    request<{ ok: boolean }>("/api/admin/settings/test-email", { method: "POST" }),

  admins: () => request<unknown[]>("/api/admin/admins"),
  adminsOverview: () => request<Record<string, unknown>>("/api/admin/admins/overview"),
  rbac: () => request<Record<string, unknown>>("/api/admin/rbac"),
  createAdmin: (body: Record<string, string>) =>
    request("/api/admin/admins", { method: "POST", body: JSON.stringify(body) }),
  updateAdmin: (id: string, body: Record<string, unknown>) =>
    request(`/api/admin/admins/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  resetAdminPassword: (id: string, password: string) =>
    request(`/api/admin/admins/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),

  notifications: () => request<unknown[]>("/api/admin/notifications"),

  broadcasts: () =>
    request<{
      items: unknown[];
      audienceSize: number;
      audienceSegments?: { id: string; label: string; description: string }[];
    }>("/api/admin/broadcasts"),
  broadcastAudience: (segment = "all") =>
    request<{
      audienceSize: number;
      segment: string;
      segments: { id: string; label: string; description: string }[];
    }>(`/api/admin/broadcasts/audience?segment=${encodeURIComponent(segment)}`),
  messagingMeta: () =>
    request<{
      audienceSegments: { id: string; label: string; description: string }[];
      categories: { id: string; label: string }[];
      triggers: { id: string; label: string; description?: string }[];
      sources: { id: string; label: string }[];
      placeholders: string[];
    }>("/api/admin/messaging/meta"),
  messagingTemplates: () =>
    request<{
      items: unknown[];
      categories: { id: string; label: string }[];
      triggers: { id: string; label: string; description?: string }[];
      sources: { id: string; label: string }[];
      placeholders: string[];
      audienceSegments: { id: string; label: string; description: string }[];
    }>("/api/admin/messaging/templates"),
  messagingAnalytics: () =>
    request<{
      messagesSent: number;
      delivered: number;
      failed: number;
      deliveryRate: number;
      last24h: number;
      openRate: number;
      clickRate: number;
      gamesJoined: number;
      depositsAfterMessage: number;
      revenueGenerated: number;
      ctrTrend: { label: string; key: string; value: number }[];
    }>("/api/admin/messaging/analytics"),
  messagingDeliveryLog: (params?: {
    limit?: number;
    offset?: number;
    status?: "sent" | "failed";
    source?: "broadcast" | "jackpot" | "system" | "bot" | "support" | "event";
    broadcastId?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    if (params?.status) q.set("status", params.status);
    if (params?.source) q.set("source", params.source);
    if (params?.broadcastId) q.set("broadcastId", params.broadcastId);
    return request<{
      items: unknown[];
      total: number;
      stats: { total: number; sent: number; failed: number; last24h: number };
      sender?: { name: string; username: string | null; photoUrl: string | null };
    }>(`/api/admin/messaging/delivery-log?${q}`);
  },
  createMessagingTemplate: (body: {
    title: string;
    category?: string;
    description?: string;
    titleEn?: string;
    titleAm?: string;
    bodyEn: string;
    bodyAm?: string;
    placeholders?: string[];
    buttons?: unknown;
  }) =>
    request<{ items: unknown[] }>("/api/admin/messaging/templates", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateMessagingTemplate: (
    id: string,
    body: {
      title?: string;
      titleEn?: string;
      titleAm?: string;
      bodyEn?: string;
      bodyAm?: string;
      placeholders?: string[];
      buttons?: unknown | null;
    }
  ) =>
    request<{ items: unknown[] }>(`/api/admin/messaging/templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteMessagingTemplate: (id: string) =>
    request<{ items: unknown[] }>(`/api/admin/messaging/templates/${id}`, { method: "DELETE" }),
  resetMessagingTemplate: (id: string) =>
    request<{ items: unknown[] }>(`/api/admin/messaging/templates/${id}/reset`, { method: "POST" }),
  sendMessagingTemplateTest: (id: string, playerId: string) =>
    request<{ ok: boolean }>(`/api/admin/messaging/templates/${encodeURIComponent(id)}/test`, {
      method: "POST",
      body: JSON.stringify({ playerId }),
    }),
  broadcastDeliveryLog: (params?: {
    limit?: number;
    offset?: number;
    status?: "sent" | "failed";
    source?: "broadcast" | "jackpot" | "system" | "bot" | "support" | "event";
    broadcastId?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    if (params?.status) q.set("status", params.status);
    if (params?.source) q.set("source", params.source);
    if (params?.broadcastId) q.set("broadcastId", params.broadcastId);
    return request<{
      items: unknown[];
      total: number;
      stats: { total: number; sent: number; failed: number; last24h: number };
      sender?: { name: string; username: string | null; photoUrl: string | null };
    }>(`/api/admin/broadcasts/delivery-log?${q}`);
  },
  broadcastTelegramTemplates: () =>
    request<{ items: unknown[] }>("/api/admin/broadcasts/telegram-templates"),
  botMessages: () =>
    request<{ items: unknown[]; categories: unknown[]; placeholders: string[] }>(
      "/api/admin/bot-messages"
    ),
  createBotMessage: (body: {
    title: string;
    category?: string;
    description?: string;
    titleEn?: string;
    titleAm?: string;
    bodyEn: string;
    bodyAm?: string;
    placeholders?: string[];
    buttons?: unknown;
  }) =>
    request<{ items: unknown[] }>("/api/admin/bot-messages", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateBotMessage: (
    id: string,
    body: {
      title?: string;
      titleEn?: string;
      titleAm?: string;
      bodyEn?: string;
      bodyAm?: string;
      placeholders?: string[];
      buttons?: unknown | null;
    }
  ) =>
    request<{ items: unknown[] }>(`/api/admin/bot-messages/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteBotMessage: (id: string) =>
    request<{ items: unknown[] }>(`/api/admin/bot-messages/${id}`, { method: "DELETE" }),
  resetBotMessage: (id: string) =>
    request<{ items: unknown[] }>(`/api/admin/bot-messages/${id}/reset`, { method: "POST" }),
  updateBroadcastTelegramTemplate: (id: string, body: string) =>
    request<{ items: unknown[] }>(`/api/admin/broadcasts/telegram-templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ body }),
    }),
  resetBroadcastTelegramTemplate: (id: string) =>
    request<{ items: unknown[] }>(`/api/admin/broadcasts/telegram-templates/${id}/reset`, {
      method: "POST",
    }),
  broadcastPreview: (body: {
    title?: string;
    textEn?: string;
    textAm?: string;
    templateId?: string | null;
    audienceSegment?: string;
    attachmentId?: string | null;
  }) =>
    request<{
      html: string;
      audienceSize: number;
      hasAttachment: boolean;
      templateId?: string | null;
      audienceSegment?: string;
    }>("/api/admin/broadcasts/preview", { method: "POST", body: JSON.stringify(body) }),
  uploadBroadcastAttachment: (body: { fileBase64: string; mime: string; fileName?: string }) =>
    request<{
      id: string;
      fileName: string;
      mime: string;
      kind: "image" | "document" | "video";
      size: number;
    }>("/api/admin/broadcasts/attachments", { method: "POST", body: JSON.stringify(body) }),
  fetchBroadcastAttachmentBlob: async (attachmentId: string): Promise<Blob> => {
    const BASE = getApiBase();
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}/api/admin/broadcasts/attachments/${attachmentId}`, { headers });
    if (!res.ok) throw new Error("Failed to load attachment");
    return res.blob();
  },
  createBroadcast: (body: {
    title?: string;
    textEn?: string;
    textAm?: string;
    templateId?: string | null;
    audienceSegment?: string;
    scheduledAt?: number | null;
    scheduleMode?: "once" | "recurring";
    recurrenceInterval?: "daily" | "weekly" | "monthly" | null;
    recurrenceEndsAt?: number | null;
    recurrenceMaxRuns?: number | null;
    attachmentId?: string | null;
    deliveryOptions?: { silent?: boolean; linkPreview?: boolean };
    saveDraft?: boolean;
  }) =>
    request("/api/admin/broadcasts", { method: "POST", body: JSON.stringify(body) }),
  updateBroadcast: (id: string, body: Record<string, unknown>) =>
    request(`/api/admin/broadcasts/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  sendBroadcast: (id: string) =>
    request(`/api/admin/broadcasts/${id}/send`, { method: "POST" }),
  scheduleBroadcast: (
    id: string,
    body: { scheduledAt: number } & Record<string, unknown>
  ) =>
    request(`/api/admin/broadcasts/${id}/schedule`, { method: "POST", body: JSON.stringify(body) }),
  cancelBroadcast: (id: string) =>
    request(`/api/admin/broadcasts/${id}/cancel`, { method: "POST" }),
  deleteBroadcast: (id: string) =>
    request(`/api/admin/broadcasts/${id}`, { method: "DELETE" }),

  activityLogs: (params?: { limit?: number; offset?: number; action?: string; adminId?: string; adminEmail?: string }) => {
    const q = new URLSearchParams();
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    if (params?.action) q.set("action", params.action);
    if (params?.adminId) q.set("adminId", params.adminId);
    if (params?.adminEmail) q.set("adminEmail", params.adminEmail);
    return request<{ total: number; items: unknown[] }>(`/api/admin/activity-logs?${q}`);
  },
  gameHistory: (params?: { q?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.q) q.set("q", params.q);
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    return request<{ total: number; items: unknown[] }>(`/api/admin/history/games?${q}`);
  },
  prizeHistory: (params?: { q?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.q) q.set("q", params.q);
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    return request<{ total: number; items: unknown[] }>(`/api/admin/history/prizes?${q}`);
  },

  proofUrl: (id: string) => `${getApiBase()}/api/wallet/proof/${id}`,
};
