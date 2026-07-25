import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  RefreshCw,
  Smartphone,
  Radio,
  ShieldAlert,
  BookOpen,
  QrCode,
  Wifi,
  WifiOff,
} from "lucide-react";
import { api } from "../lib/api";
import { fetchRemoteApkInfo, gatewayApkPublicUrl } from "../lib/mobileApk";

import { getApiBase, isLocalhostUrl, parseApiBase } from "../lib/apiBase";
import { formatEtb, formatRelative } from "../lib/utils";
import { useToast } from "../lib/toast";
import { RequirePermission, usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  LoadingPage,
  PageHeader,
  SectionTitle,
  StatCard,
  TableWrap,
} from "../components/ui";

type GatewayAppId = "sms_forwarder" | "macrodroid" | "tasker" | "http_shortcuts" | "custom";
type TransferStatus = "unclaimed" | "claimed" | "expired" | "rejected";
type TransferProvider = "telebirr" | "cbe";
type Tab = "pair" | "monitor" | "setup";

function defaultPairingBase(): string {
  const configured = getApiBase();
  if (configured && !isLocalhostUrl(configured)) return configured;
  if (typeof window !== "undefined") {
    const origin = window.location.origin;
    if (origin && !isLocalhostUrl(origin)) return origin;
  }
  return configured;
}

interface ReceivedTransfer {
  id: string;
  provider: TransferProvider;
  txnId: string;
  amountEtb: number;
  rawSmsBody: string;
  smsSender?: string;
  receivedAt: number;
  parsedAt: number;
  status: TransferStatus;
  claimedBy?: string;
  claimedAt?: number;
  depositId?: string;
  sourceDevice?: string;
}

interface GatewayDevice {
  deviceId: string;
  deviceLabel?: string;
  lastSeenAt: number;
  appVersion?: string;
  simSlot?: number;
  simSubscriptionId?: number;
  gatewayEnabled?: boolean;
  pendingQueue?: number;
  telebirrEnabled?: boolean;
  cbeEnabled?: boolean;
  online: boolean;
}

interface GatewayStatus {
  secretConfigured: boolean;
  webhookPath: string;
  heartbeatPath?: string;
  legacyWebhookPath: string;
  verification: {
    enabled: boolean;
    autoApproveEnabled: boolean;
    amountToleranceEtb: number;
    allowedSmsSenders: string[];
    allowedCbeSenders: string[];
    smsGatewayApp: GatewayAppId;
    smsGatewayDeviceLabel: string;
    claimExpiryHours: number;
  };
  stats: {
    total: number;
    unclaimed: number;
    claimed: number;
    expired: number;
    rejected: number;
    telebirr: number;
    cbe: number;
  };
  devices?: GatewayDevice[];
}

const GATEWAY_APPS: { id: GatewayAppId; label: string; note: string }[] = [
  {
    id: "custom",
    label: "Bingo Champ Gateway app (recommended)",
    note: "Native Android app in sms-gateway-app/ — scan pairing QR, heartbeat, duplicate detection.",
  },
  {
    id: "sms_forwarder",
    label: "SMS Forwarder (recommended)",
    note: "Play Store app — HTTP POST on incoming SMS. Free tier works for one device.",
  },
  {
    id: "macrodroid",
    label: "MacroDroid",
    note: "SMS received trigger → HTTP request action with JSON body.",
  },
  {
    id: "tasker",
    label: "Tasker + AutoNotification",
    note: "Profile on Telebirr/CBE sender → HTTP Request task.",
  },
  {
    id: "http_shortcuts",
    label: "HTTP Shortcuts",
    note: "Use with another SMS listener or manual testing.",
  },
  { id: "custom", label: "Custom / other app", note: "Any app that can POST JSON to your webhook URL." },
];

function statusBadge(status: TransferStatus) {
  if (status === "unclaimed") return { variant: "info" as const, label: "Unclaimed" };
  if (status === "claimed") return { variant: "success" as const, label: "Claimed" };
  if (status === "expired") return { variant: "warning" as const, label: "Expired" };
  return { variant: "default" as const, label: "Rejected" };
}

function providerLabel(p: TransferProvider) {
  return p === "cbe" ? "CBE" : "TeleBirr";
}

function buildWebhookUrl(path: string) {
  const base = getApiBase().replace(/\/$/, "");
  return `${base}${path}`;
}

function gatewaySetupSteps(app: GatewayAppId, webhookUrl: string): string[] {
  const jsonBody = `{
  "message": "<paste SMS body variable>",
  "sender": "<sender number or short code>",
  "timestamp": <unix ms>,
  "deviceId": "merchant-sim-1"
}`;

  const common = [
    `Webhook URL: ${webhookUrl}`,
    `Method: POST`,
    `Header: X-SMS-Gateway-Secret: <same as SMS_GATEWAY_SECRET in backend .env>`,
    `Content-Type: application/json`,
    `JSON body example:\n${jsonBody}`,
  ];

  switch (app) {
    case "custom":
      return [
        "Install the Bingo Champ Gateway APK (sms-gateway-app/) on the merchant phone.",
        "In admin → Gateway setup, generate a pairing QR and scan it from the app.",
        "Enable Telebirr and/or CBE toggles, pick a SIM if dual-SIM, then turn on the gateway.",
        "The app sends heartbeats so you can see the phone online in admin.",
        ...common,
      ];
    case "sms_forwarder":
      return [
        "Install SMS Forwarder from Google Play on the merchant Android phone (TeleBirr + CBE SIM).",
        "Create a new Rule → Trigger: Incoming SMS.",
        "Filter senders: 127 (Telebirr), CBE / 8080 (adjust to your bank SMS sender).",
        "Action: Webhook → paste the URL above, add the secret header.",
        "Map SMS body to message, sender to sender field.",
        ...common,
      ];
    case "macrodroid":
      return [
        "Install MacroDroid on the merchant phone.",
        "Trigger: SMS Received → filter by Telebirr (127) and CBE senders.",
        "Action: HTTP Request → POST to webhook URL with secret header.",
        "Use sms_message and sms_origin variables in JSON body.",
        ...common,
      ];
    case "tasker":
      return [
        "Create a Tasker profile: Event → Phone → Received Text.",
        "Sender filter: 127|CBE|8080 (regex as needed).",
        "Task: HTTP Request POST with JSON body from %SMSRB %SMSRF variables.",
        ...common,
      ];
    case "http_shortcuts":
      return [
        "Use HTTP Shortcuts for manual tests or chain with an SMS notification listener.",
        "Create POST shortcut with JSON body; run when testing deposits.",
        ...common,
      ];
    default:
      return [
        "Configure your Android app to POST every incoming Telebirr/CBE credit SMS to the webhook.",
        "The server auto-detects Telebirr vs CBE from sender + SMS wording.",
        ...common,
      ];
  }
}

export function SmsGatewayPage() {
  const { push } = useToast();
  const { can } = usePermissions();
  const canWrite = can("wallet.*") || can("*");

  const [tab, setTab] = useState<Tab>("pair");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [transfers, setTransfers] = useState<ReceivedTransfer[]>([]);
  const [filterStatus, setFilterStatus] = useState<"" | TransferStatus>("");
  const [filterProvider, setFilterProvider] = useState<"" | TransferProvider>("");
  const [copied, setCopied] = useState<string | null>(null);
  const [pairingPublicBase, setPairingPublicBase] = useState(defaultPairingBase);
  const [pairingDeviceId, setPairingDeviceId] = useState("");
  const [pairingJson, setPairingJson] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [gatewayVersionLabel, setGatewayVersionLabel] = useState("latest");

  const [form, setForm] = useState({
    enabled: true,
    autoApproveEnabled: true,
    amountToleranceEtb: 1,
    claimExpiryHours: 72,
    allowedSmsSenders: "127, Telebirr",
    allowedCbeSenders: "CBE, 8080",
    smsGatewayApp: "custom" as GatewayAppId,
    smsGatewayDeviceLabel: "Merchant SIM phone",
  });

  const webhookUrl = useMemo(
    () => buildWebhookUrl(status?.webhookPath ?? "/webhooks/sms/inbound"),
    [status?.webhookPath]
  );

  const load = useCallback(async () => {
    try {
      const [st, tr] = await Promise.all([
        api.smsGatewayStatus(),
        api.smsGatewayTransfers({
          limit: 100,
          status: filterStatus || undefined,
          provider: filterProvider || undefined,
        }),
      ]);
      setStatus(st as unknown as GatewayStatus);
      setTransfers((tr as { transfers: ReceivedTransfer[] }).transfers);
      const pv = (st as unknown as GatewayStatus).verification;
      setForm({
        enabled: pv.enabled,
        autoApproveEnabled: pv.autoApproveEnabled,
        amountToleranceEtb: pv.amountToleranceEtb,
        claimExpiryHours: pv.claimExpiryHours,
        allowedSmsSenders: pv.allowedSmsSenders.join(", "),
        allowedCbeSenders: pv.allowedCbeSenders.join(", "),
        smsGatewayApp: pv.smsGatewayApp,
        smsGatewayDeviceLabel: pv.smsGatewayDeviceLabel,
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterStatus, filterProvider]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      setRefreshing(true);
      void load();
    }, 15_000);
    return () => clearInterval(id);
  }, [load]);

  const loadPairingQr = useCallback(async () => {
    if (!canWrite) {
      push("error", "Wallet write permission required to generate pairing QR");
      return;
    }
    if (!status?.secretConfigured) {
      push("error", "Set SMS_GATEWAY_SECRET in backend .env and restart the server first");
      return;
    }
    let base: string;
    try {
      base = parseApiBase(pairingPublicBase);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Enter a valid public API base URL");
      return;
    }
    if (isLocalhostUrl(base)) {
      push("error", "Use your PC's LAN IP (e.g. http://192.168.1.4:3001), not localhost — the phone cannot reach localhost");
      return;
    }
    setPairingLoading(true);
    try {
      const res = await api.smsGatewayPairing(base, pairingDeviceId.trim() || undefined);
      setPairingJson(res.json);
      const dataUrl = await QRCode.toDataURL(res.json, { width: 280, margin: 2 });
      setQrDataUrl(dataUrl);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to generate pairing QR");
      setQrDataUrl(null);
      setPairingJson("");
    } finally {
      setPairingLoading(false);
    }
  }, [canWrite, pairingDeviceId, pairingPublicBase, push, status?.secretConfigured]);

  useEffect(() => {
    if (tab !== "pair" || !canWrite || !status?.secretConfigured) return;
    const base = pairingPublicBase.trim();
    if (!base || isLocalhostUrl(base)) return;
    try {
      parseApiBase(base);
    } catch {
      return;
    }
    const timer = window.setTimeout(() => {
      void loadPairingQr();
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- regenerate when base/device changes on pair tab
  }, [tab, canWrite, status?.secretConfigured, pairingPublicBase, pairingDeviceId]);

  useEffect(() => {
    let cancelled = false;
    void fetchRemoteApkInfo().then((info) => {
      if (!cancelled && info?.versionName) {
        setGatewayVersionLabel(info.versionName);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  const saveConfig = async () => {
    if (!canWrite) return;
    setSaving(true);
    try {
      await api.updateSettings({
        paymentVerification: {
          provider: "sms_gateway",
          enabled: form.enabled,
          autoApproveEnabled: form.autoApproveEnabled,
          amountToleranceEtb: form.amountToleranceEtb,
          claimExpiryHours: form.claimExpiryHours,
          allowedSmsSenders: form.allowedSmsSenders.split(",").map((s) => s.trim()).filter(Boolean),
          allowedCbeSenders: form.allowedCbeSenders.split(",").map((s) => s.trim()).filter(Boolean),
          smsGatewayApp: form.smsGatewayApp,
          smsGatewayDeviceLabel: form.smsGatewayDeviceLabel.trim() || "Merchant SIM phone",
        },
      });
      push("success", "SMS gateway settings saved");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const markTransfer = async (txnId: string, action: "reject" | "expire") => {
    if (!canWrite) return;
    try {
      if (action === "reject") await api.rejectSmsTransfer(txnId);
      else await api.expireSmsTransfer(txnId);
      push("success", `Transfer ${action === "reject" ? "rejected" : "expired"}`);
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  if (loading) return <LoadingPage />;

  const stats = status?.stats;
  const setupSteps = gatewaySetupSteps(form.smsGatewayApp, webhookUrl);

  return (
    <RequirePermission permission="wallet.read">
      <div>
        <PageHeader
          title="SMS Gateway"
          description="Monitor Telebirr & CBE deposits captured from the merchant Android phone"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                loading={refreshing}
                onClick={() => {
                  setRefreshing(true);
                  void load();
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
              <span
                className={`admin-pill gap-1.5 ${status?.secretConfigured ? "admin-pill-active" : "border-warning/30 text-warning"}`}
              >
                <Radio className="h-3 w-3" />
                {status?.secretConfigured ? "Secret OK" : "No secret"}
              </span>
            </div>
          }
        />

        {!status?.secretConfigured && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p>
              Set <code className="text-fg">SMS_GATEWAY_SECRET</code> in backend <code className="text-fg">.env</code>{" "}
              and restart the server. Use the same value in your Android gateway app header{" "}
              <code className="text-fg">X-SMS-Gateway-Secret</code>.
            </p>
          </div>
        )}

        <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total captured" value={String(stats?.total ?? 0)} />
          <StatCard label="Unclaimed" value={String(stats?.unclaimed ?? 0)} tone="warning" />
          <StatCard label="TeleBirr" value={String(stats?.telebirr ?? 0)} />
          <StatCard label="CBE" value={String(stats?.cbe ?? 0)} />
        </div>

        {(status?.devices?.length ?? 0) > 0 && (
          <Card title="Gateway phones" subtitle="Heartbeat every ~2 min — online if seen within 3 minutes">
            <div className="grid gap-3 sm:grid-cols-2">
              {status?.devices?.map((d) => (
                <div
                  key={d.deviceId}
                  className="admin-inset-panel flex items-start gap-3 p-3"
                >
                  {d.online ? (
                    <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  ) : (
                    <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-fg">
                      {d.deviceLabel || d.deviceId}
                    </p>
                    <p className="font-mono text-[10px] text-muted">{d.deviceId}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge variant={d.online ? "success" : "default"}>
                        {d.online ? "Online" : "Offline"}
                      </Badge>
                      {d.appVersion && <Badge variant="info">v{d.appVersion}</Badge>}
                      {d.gatewayEnabled === false && <Badge variant="warning">Paused</Badge>}
                      {(d.pendingQueue ?? 0) > 0 && (
                        <Badge variant="warning">{d.pendingQueue} queued</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-muted">
                      Last seen {formatRelative(d.lastSeenAt)}
                      {d.telebirrEnabled === false ? " · Telebirr off" : ""}
                      {d.cbeEnabled === false ? " · CBE off" : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        <div className="mb-4 flex flex-wrap gap-2">
          {(["pair", "monitor", "setup"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`admin-pill px-4 py-2 capitalize ${tab === t ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
            >
              {t === "pair" ? "Pair phone" : t === "monitor" ? "Incoming transfers" : "Gateway setup"}
            </button>
          ))}
        </div>

        {tab === "pair" && (
          <Card title="Pair merchant phone" subtitle="Scan this QR from the Bingo Champ Gateway Android app">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                {!status?.secretConfigured && (
                  <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                    <p>
                      Add <code className="text-fg">SMS_GATEWAY_SECRET=your-secret</code> to{" "}
                      <code className="text-fg">backend/.env</code> and restart the backend. The QR cannot be
                      generated until the secret is set.
                    </p>
                  </div>
                )}
                {!canWrite && (
                  <div className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm text-muted">
                    Your account needs <strong>wallet write</strong> permission to generate a pairing QR (it
                    contains the gateway secret).
                  </div>
                )}
                <div>
                  <Label>Public API base (phone must reach this URL)</Label>
                  <Input
                    value={pairingPublicBase}
                    disabled={!canWrite}
                    onChange={(e) => {
                      setQrDataUrl(null);
                      setPairingPublicBase(e.target.value);
                    }}
                    placeholder="http://192.168.1.4:3001"
                  />
                  <p className="mt-1 text-[11px] text-muted">
                    Same Wi‑Fi as the phone. Use your PC&apos;s LAN IP — not localhost.
                  </p>
                </div>
                <div>
                  <Label>Device ID (optional)</Label>
                  <Input
                    value={pairingDeviceId}
                    disabled={!canWrite}
                    onChange={(e) => {
                      setQrDataUrl(null);
                      setPairingDeviceId(e.target.value);
                    }}
                    placeholder="merchant-sim-1"
                  />
                </div>
                {canWrite && status?.secretConfigured && (
                  <Button loading={pairingLoading} onClick={() => void loadPairingQr()}>
                    <QrCode className="h-3.5 w-3.5" />
                    {qrDataUrl ? "Refresh QR" : "Generate pairing QR"}
                  </Button>
                )}
                <div className="rounded-xl border border-border bg-surface-muted/60 px-4 py-3">
                  <p className="text-sm font-medium text-fg">Gateway APK v{gatewayVersionLabel}</p>
                  <p className="mt-1 text-xs text-muted">
                    Install on the merchant phone first. The app checks for updates from Settings after pairing.
                  </p>
                  <Button
                    className="mt-3"
                    variant="secondary"
                    size="sm"
                    onClick={() => window.open(gatewayApkPublicUrl(), "_blank", "noopener,noreferrer")}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    Download gateway APK
                  </Button>
                </div>
                <ol className="list-decimal space-y-2 pl-4 text-sm text-muted">

                  <li>Install the gateway APK on the merchant phone</li>
                  <li>Open the app → tap <strong>Scan pairing QR</strong></li>
                  <li>Point the camera at the QR on this screen</li>
                  <li>Enable the gateway toggle and send a test POST</li>
                </ol>
              </div>
              <div className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface-muted/50 p-6">
                {qrDataUrl ? (
                  <>
                    <img
                      src={qrDataUrl}
                      alt="Gateway pairing QR"
                      className="rounded-lg border border-border bg-white p-2"
                    />
                    <p className="mt-3 text-center text-xs text-muted">Scan with Bingo Champ Gateway app</p>
                    <div className="mt-3 flex w-full max-w-md gap-2">
                      <code className="flex-1 break-all text-[10px] text-muted">{pairingJson}</code>
                      <Button size="sm" variant="secondary" onClick={() => void copyText(pairingJson, "pair")}>
                        {copied === "pair" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="text-center">
                    <QrCode className="mx-auto h-12 w-12 text-muted/40" />
                    <p className="mt-3 text-sm font-medium text-fg">No QR yet</p>
                    <p className="mt-1 max-w-xs text-xs text-muted">
                      { !status?.secretConfigured
                        ? "Configure SMS_GATEWAY_SECRET on the server first."
                        : !canWrite
                          ? "Wallet write permission required."
                          : isLocalhostUrl(pairingPublicBase)
                            ? "Replace localhost with your LAN IP, then generate."
                            : "Enter the public API base and click Generate pairing QR."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}

        {tab === "monitor" && (
          <Card title="Received transfers" subtitle="Parsed from merchant phone SMS — newest first">
            <div className="mb-3 flex flex-wrap gap-2">
              <select
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as "" | TransferStatus)}
              >
                <option value="">All statuses</option>
                <option value="unclaimed">Unclaimed</option>
                <option value="claimed">Claimed</option>
                <option value="expired">Expired</option>
                <option value="rejected">Rejected</option>
              </select>
              <select
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs"
                value={filterProvider}
                onChange={(e) => setFilterProvider(e.target.value as "" | TransferProvider)}
              >
                <option value="">TeleBirr + CBE</option>
                <option value="telebirr">TeleBirr only</option>
                <option value="cbe">CBE only</option>
              </select>
            </div>

            {transfers.length === 0 ? (
              <EmptyState
                title="No transfers yet"
                description="When the Android gateway forwards a Telebirr or CBE credit SMS, it will appear here."
              />
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Txn ID</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Sender</th>
                    <th>Received</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((t) => {
                    const badge = statusBadge(t.status);
                    return (
                      <tr key={t.id}>
                        <td>
                          <Badge variant={t.provider === "cbe" ? "info" : "success"}>
                            {providerLabel(t.provider)}
                          </Badge>
                        </td>
                        <td className="font-mono text-xs">{t.txnId}</td>
                        <td className="font-semibold">{formatEtb(t.amountEtb)}</td>
                        <td>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </td>
                        <td className="text-xs text-muted">{t.smsSender ?? "—"}</td>
                        <td className="text-xs text-muted">{formatRelative(t.receivedAt)}</td>
                        <td>
                          {canWrite && t.status === "unclaimed" && (
                            <div className="flex gap-1">
                              <Button size="sm" variant="ghost" onClick={() => void markTransfer(t.txnId, "expire")}>
                                Expire
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => void markTransfer(t.txnId, "reject")}>
                                Reject
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>
        )}

        {tab === "setup" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Gateway configuration" subtitle="TeleBirr + CBE on one merchant phone">
              <div className="space-y-4">
                <div>
                  <Label>Android app</Label>
                  <select
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                    value={form.smsGatewayApp}
                    disabled={!canWrite}
                    onChange={(e) => setForm({ ...form, smsGatewayApp: e.target.value as GatewayAppId })}
                  >
                    {GATEWAY_APPS.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-muted">
                    {GATEWAY_APPS.find((a) => a.id === form.smsGatewayApp)?.note}
                  </p>
                </div>

                <div>
                  <Label>Device label</Label>
                  <Input
                    value={form.smsGatewayDeviceLabel}
                    disabled={!canWrite}
                    onChange={(e) => setForm({ ...form, smsGatewayDeviceLabel: e.target.value })}
                  />
                </div>

                <div>
                  <Label>TeleBirr SMS senders (comma-separated)</Label>
                  <Input
                    value={form.allowedSmsSenders}
                    disabled={!canWrite}
                    onChange={(e) => setForm({ ...form, allowedSmsSenders: e.target.value })}
                  />
                  <p className="mt-1 text-[11px] text-muted">Usually 127 or Telebirr</p>
                </div>

                <div>
                  <Label>CBE SMS senders (comma-separated)</Label>
                  <Input
                    value={form.allowedCbeSenders}
                    disabled={!canWrite}
                    onChange={(e) => setForm({ ...form, allowedCbeSenders: e.target.value })}
                  />
                  <p className="mt-1 text-[11px] text-muted">Often CBE or 8080 — check a real CBE credit SMS</p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.enabled}
                      disabled={!canWrite}
                      onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                    />
                    Enable SMS verification
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.autoApproveEnabled}
                      disabled={!canWrite}
                      onChange={(e) => setForm({ ...form, autoApproveEnabled: e.target.checked })}
                    />
                    Auto-approve matched deposits
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>Amount tolerance (ETB)</Label>
                    <Input
                      type="number"
                      step="0.5"
                      min={0}
                      value={form.amountToleranceEtb}
                      disabled={!canWrite}
                      onChange={(e) => setForm({ ...form, amountToleranceEtb: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <Label>Claim expiry (hours)</Label>
                    <Input
                      type="number"
                      min={1}
                      value={form.claimExpiryHours}
                      disabled={!canWrite}
                      onChange={(e) => setForm({ ...form, claimExpiryHours: Number(e.target.value) })}
                    />
                  </div>
                </div>

                {canWrite && (
                  <Button loading={saving} onClick={() => void saveConfig()}>
                    Save gateway settings
                  </Button>
                )}

                <p className="text-xs text-muted">
                  Auto-approve limit is set under{" "}
                  <Link to="/settings" className="text-primary underline">
                    Settings → Payout rules
                  </Link>
                  .
                </p>
              </div>
            </Card>

            <Card title="Webhook & app guide" subtitle={GATEWAY_APPS.find((a) => a.id === form.smsGatewayApp)?.label}>
              <div className="space-y-3">
                <div className="admin-inset-panel p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Webhook URL</p>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="flex-1 break-all text-xs text-fg">{webhookUrl}</code>
                    <Button size="sm" variant="secondary" onClick={() => void copyText(webhookUrl, "url")}>
                      {copied === "url" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="admin-inset-panel p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Heartbeat URL</p>
                  <code className="mt-1 block break-all text-xs">
                    {buildWebhookUrl(status?.heartbeatPath ?? "/webhooks/sms/heartbeat")}
                  </code>
                </div>

                <div className="admin-inset-panel p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Auth header</p>
                  <code className="mt-1 block text-xs">X-SMS-Gateway-Secret: &lt;SMS_GATEWAY_SECRET&gt;</code>
                </div>

                <SectionTitle>
                  <BookOpen className="mr-1 inline h-3.5 w-3.5" />
                  Setup steps
                </SectionTitle>
                <ol className="list-decimal space-y-2 pl-4 text-sm text-muted">
                  {setupSteps.map((step, i) => (
                    <li key={i} className="whitespace-pre-wrap">
                      {step}
                    </li>
                  ))}
                </ol>

                <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    Pair the phone from the <button type="button" className="text-primary underline" onClick={() => setTab("pair")}>Pair phone</button> tab.
                    One phone can forward both Telebirr and CBE SMS.
                  </span>
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>
    </RequirePermission>
  );
}
