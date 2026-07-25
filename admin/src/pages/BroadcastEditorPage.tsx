import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BellOff,
  CalendarClock,
  Copy,
  Eye,
  Link2,
  Megaphone,
  MessageSquare,
  Pencil,
  Paperclip,
  Repeat,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { api } from "../lib/api";
import { useConfirm } from "../lib/confirm";
import { useToast } from "../lib/toast";
import { cn, formatRelative } from "../lib/utils";
import {
  enhanceMediaPreviewHtml,
  extractFirstBcAttachment,
  stripBcAttachMarkers,
} from "../lib/messaging/broadcastMedia";
import { RequirePermission, usePermissions } from "../lib/permissions";
import { RichMessageBuilder } from "../components/messaging/builder";
import { AudienceBuilder } from "../components/messaging/audience";
import { DeliveryLogPanel } from "../components/messaging/DeliveryLogPanel";
import {
  BroadcastAttachmentField,
  type BroadcastAttachmentMeta,
} from "../components/BroadcastAttachmentField";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingPage,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from "../components/ui";

type LangTab = "am" | "en";
type ScheduleMode = "once" | "recurring";
type RecurrenceInterval = "daily" | "weekly" | "monthly";
type HistoryFilter = "all" | "scheduled" | "sent" | "draft" | "recurring";
type AudienceSegment = "all" | "has_balance" | "active_30d" | "registered_7d";

interface TemplateOption {
  id: string;
  title: string;
  category: string;
  titleEn?: string;
  titleAm?: string;
  bodyEn?: string;
  bodyAm?: string;
  placeholders?: string[];
  builtin?: boolean;
}

interface BroadcastEditorPageProps {
  mode?: "full" | "campaigns" | "delivery";
  /** Optional: open the full Templates hub tab from the inline editor. */
  onOpenTemplates?: () => void;
}

interface BroadcastRecord {
  id: string;
  title: string;
  textEn: string;
  textAm: string;
  templateId: string | null;
  audienceSegment: AudienceSegment;
  status: string;
  scheduleMode: ScheduleMode;
  recurrenceInterval: RecurrenceInterval | null;
  recurrenceEndsAt: number | null;
  recurrenceMaxRuns: number | null;
  runCount: number;
  scheduledAt: number | null;
  sentAt: number | null;
  createdAt: number;
  createdByEmail: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  attachment: BroadcastAttachmentMeta | null;
  deliveryOptions: { silent: boolean; linkPreview: boolean };
  errorMessage?: string;
}

function statusVariant(status: string): "default" | "success" | "warning" | "danger" | "info" {
  if (status === "sent" || status === "completed") return "success";
  if (status === "scheduled") return "info";
  if (status === "sending") return "warning";
  if (status === "failed") return "danger";
  return "default";
}

function fromLocalInputValue(value: string): number | null {
  if (!value) return null;
  const ts = new Date(value).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function toLocalInputValue(ts: number | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderPreviewHtml(html: string): string {
  const enhanced = enhanceMediaPreviewHtml(html);
  const cleaned = stripBcAttachMarkers(enhanced);
  return cleaned
    .replace(/<b>/g, '<strong class="font-bold text-heading">')
    .replace(/<\/b>/g, "</strong>")
    .replace(/<i>/g, '<em class="italic">')
    .replace(/<\/i>/g, "</em>")
    .replace(/<u>/g, '<span class="underline">')
    .replace(/<\/u>/g, "</span>")
    .replace(/<s>/g, '<span class="line-through">')
    .replace(/<\/s>/g, "</span>")
    .replace(/<code>/g, '<code class="rounded bg-surface-muted px-1 py-0.5 font-mono text-xs">')
    .replace(/\n/g, "<br />");
}

const HISTORY_FILTERS: { id: HistoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "scheduled", label: "Scheduled" },
  { id: "recurring", label: "Recurring" },
  { id: "sent", label: "Sent" },
  { id: "draft", label: "Drafts" },
];

function historyFilterCount(items: BroadcastRecord[], filter: HistoryFilter): number {
  return items.filter((item) => {
    if (filter === "all") return true;
    if (filter === "scheduled") return item.status === "scheduled" && item.scheduleMode === "once";
    if (filter === "recurring")
      return item.scheduleMode === "recurring" && ["scheduled", "completed", "sent"].includes(item.status);
    if (filter === "sent") return item.status === "sent" || item.status === "completed";
    if (filter === "draft") return item.status === "draft";
    return true;
  }).length;
}

export function BroadcastEditorPage({ mode = "full", onOpenTemplates }: BroadcastEditorPageProps) {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const navigate = useNavigate();
  const canManage = can("broadcast.*");

  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [templateEditorBusy, setTemplateEditorBusy] = useState(false);
  const [tplDraftId, setTplDraftId] = useState<string>("");
  const [tplDraftTitle, setTplDraftTitle] = useState("");
  const [tplDraftBodyEn, setTplDraftBodyEn] = useState("");
  const [tplDraftBodyAm, setTplDraftBodyAm] = useState("");
  const [tplIsNew, setTplIsNew] = useState(false);
  const [tplLangTab, setTplLangTab] = useState<LangTab>("am");

  const openTemplateEditor = (opts?: { create?: boolean; id?: string }) => {
    if (!canManage) {
      push("error", "You need broadcast edit permission to change templates.");
      return;
    }
    if (opts?.create) {
      setTplIsNew(true);
      setTplDraftId("");
      setTplDraftTitle("");
      setTplDraftBodyEn("");
      setTplDraftBodyAm("");
      setTemplateEditorOpen(true);
      return;
    }
    const id = opts?.id || templateId;
    const selected = templateOptions.find((t) => t.id === id) ?? templateOptions[0];
    if (!selected) {
      setTplIsNew(true);
      setTplDraftId("");
      setTplDraftTitle("");
      setTplDraftBodyEn(textEn);
      setTplDraftBodyAm(textAm);
      setTemplateEditorOpen(true);
      return;
    }
    setTplIsNew(false);
    setTplDraftId(selected.id);
    setTplDraftTitle(selected.title);
    setTplDraftBodyEn(selected.bodyEn ?? "");
    setTplDraftBodyAm(selected.bodyAm ?? "");
    setTemplateEditorOpen(true);
  };

  const saveTemplateFromEditor = async () => {
    if (!canManage) return;
    const titleValue = tplDraftTitle.trim() || "Campaign template";
    const bodyEn = tplDraftBodyEn.trim();
    const bodyAm = tplDraftBodyAm.trim();
    if (!bodyEn && !bodyAm) {
      push("error", "Add English or Amharic template body before saving.");
      return;
    }
    setTemplateEditorBusy(true);
    try {
      if (tplIsNew || !tplDraftId) {
        const data = await api.createMessagingTemplate({
          title: titleValue,
          category: "campaign",
          description: "Created from campaign editor",
          titleEn: titleValue,
          titleAm: titleValue,
          bodyEn: bodyEn || bodyAm,
          bodyAm: bodyAm || bodyEn,
        });
        const rows = data.items as TemplateOption[];
        setTemplateOptions(rows);
        const created =
          rows.find((r) => r.title === titleValue && !r.builtin) ??
          rows.find((r) => r.bodyEn === (bodyEn || bodyAm));
        if (created) setTemplateId(created.id);
        push("success", "Template created");
      } else {
        const data = await api.updateMessagingTemplate(tplDraftId, {
          title: titleValue,
          titleEn: titleValue,
          titleAm: titleValue,
          bodyEn: bodyEn || bodyAm,
          bodyAm: bodyAm || bodyEn,
        });
        setTemplateOptions(data.items as TemplateOption[]);
        setTemplateId(tplDraftId);
        push("success", "Template saved");
      }
      setTemplateEditorOpen(false);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to save template");
    } finally {
      setTemplateEditorBusy(false);
    }
  };

  const applyTemplateToCampaign = () => {
    if (tplDraftBodyAm.trim()) setTextAm(tplDraftBodyAm);
    if (tplDraftBodyEn.trim()) setTextEn(tplDraftBodyEn);
    if (tplDraftTitle.trim() && !title.trim()) setTitle(tplDraftTitle.trim());
    push("success", "Copied template text into this campaign");
  };

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<BroadcastRecord[]>([]);
  const [audienceSize, setAudienceSize] = useState(0);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const loadRequestRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const showCompose = mode === "full" || mode === "campaigns";
  const showDeliveryLog = mode === "full" || mode === "delivery";

  const [templateId, setTemplateId] = useState<string>("");
  const [audienceSegment, setAudienceSegment] = useState<AudienceSegment>("all");
  const [audienceSegments, setAudienceSegments] = useState<
    { id: AudienceSegment; label: string; description: string }[]
  >([]);
  const [templateOptions, setTemplateOptions] = useState<TemplateOption[]>([]);
  const [editId, setEditId] = useState<string | null>(null);
  const [langTab, setLangTab] = useState<LangTab>("am");
  const [title, setTitle] = useState("");
  const [textAm, setTextAm] = useState("");
  const [textEn, setTextEn] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>("once");
  const [recurrenceInterval, setRecurrenceInterval] = useState<RecurrenceInterval>("daily");
  const [recurrenceEndsAt, setRecurrenceEndsAt] = useState("");
  const [recurrenceMaxRuns, setRecurrenceMaxRuns] = useState("");
  const [attachment, setAttachment] = useState<BroadcastAttachmentMeta | null>(null);
  const [silent, setSilent] = useState(false);
  const [linkPreview, setLinkPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const requestId = ++loadRequestRef.current;
    if (!hasLoadedRef.current) setLoading(true);
    setLoadError(null);
    void Promise.all([api.broadcasts(), api.messagingMeta()])
      .then(([data, meta]) => {
        if (requestId !== loadRequestRef.current) return;
        hasLoadedRef.current = true;
        setItems(data.items as BroadcastRecord[]);
        setAudienceSize(data.audienceSize);
        setAudienceSegments(meta.audienceSegments as typeof audienceSegments);
        setLoadError(null);
      })
      .catch((err) => {
        if (requestId !== loadRequestRef.current) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load");
      })
      .finally(() => {
        if (requestId !== loadRequestRef.current) return;
        setLoading(false);
      });
  }, []);

  const loadTemplates = useCallback(() => {
    void api.messagingTemplates().then((data) => {
      const items = data.items as TemplateOption[];
      setTemplateOptions(items);
    });
  }, []);

  const refreshAudience = useCallback((segment: AudienceSegment) => {
    void api.broadcastAudience(segment).then((data) => {
      setAudienceSize(data.audienceSize);
      setAudienceSegments(data.segments as typeof audienceSegments);
    });
  }, []);

  const refreshAll = useCallback(() => {
    load();
  }, [load]);

  useEffect(() => {
    load();
    if (showCompose) loadTemplates();
  }, [load, loadTemplates, showCompose]);

  useEffect(() => {
    if (showCompose) refreshAudience(audienceSegment);
  }, [audienceSegment, refreshAudience, showCompose]);

  const hasBody =
    templateId.trim() ||
    textAm.trim() ||
    textEn.trim() ||
    attachment ||
    Boolean(extractFirstBcAttachment(textAm, textEn));


  const payloadBase = useMemo(
    () => {
      const fromText = extractFirstBcAttachment(textAm, textEn);
      const resolvedAttachment = attachment ?? (fromText
        ? {
            id: fromText.id,
            fileName: fromText.fileName,
            mime: fromText.mime,
            kind: fromText.kind,
            size: fromText.size,
          }
        : null);
      return {
        title,
        textEn,
        textAm,
        templateId: templateId.trim() || null,
        audienceSegment,
        scheduleMode,
        recurrenceInterval: scheduleMode === "recurring" ? recurrenceInterval : null,
        recurrenceEndsAt: fromLocalInputValue(recurrenceEndsAt),
        recurrenceMaxRuns: recurrenceMaxRuns ? Number(recurrenceMaxRuns) : null,
        attachmentId: resolvedAttachment?.id ?? null,
        deliveryOptions: { silent, linkPreview },
      };
    },
    [
      title,
      textEn,
      textAm,
      templateId,
      audienceSegment,
      scheduleMode,
      recurrenceInterval,
      recurrenceEndsAt,
      recurrenceMaxRuns,
      attachment,
      silent,
      linkPreview,
    ]
  );

  const refreshPreview = useCallback(async () => {
    if (!hasBody) {
      setPreviewHtml("");
      return;
    }
    try {
      const data = await api.broadcastPreview(payloadBase);
      setPreviewHtml(data.html);
      setAudienceSize(data.audienceSize);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Preview failed");
    }
  }, [hasBody, payloadBase, push]);

  useEffect(() => {
    if (!previewOpen) return;
    const t = setTimeout(() => void refreshPreview(), 300);
    return () => clearTimeout(t);
  }, [previewOpen, refreshPreview]);

  const scheduledTs = useMemo(() => fromLocalInputValue(scheduleAt), [scheduleAt]);
  const scheduleModeActive = scheduledTs !== null && scheduledTs > Date.now();
  const schedulePastWarning =
    scheduleAt.trim() !== "" && scheduledTs !== null && scheduledTs <= Date.now();

  const activeCampaigns = useMemo(
    () => items.filter((item) => item.status === "scheduled").length,
    [items]
  );
  const recurringCampaigns = useMemo(
    () => items.filter((item) => item.scheduleMode === "recurring").length,
    [items]
  );

  const historyCounts = useMemo(
    () =>
      Object.fromEntries(
        HISTORY_FILTERS.map((f) => [f.id, historyFilterCount(items, f.id)])
      ) as Record<HistoryFilter, number>,
    [items]
  );

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (historyFilter === "all") return true;
      if (historyFilter === "scheduled") return item.status === "scheduled" && item.scheduleMode === "once";
      if (historyFilter === "recurring")
        return item.scheduleMode === "recurring" && ["scheduled", "completed", "sent"].includes(item.status);
      if (historyFilter === "sent") return item.status === "sent" || item.status === "completed";
      if (historyFilter === "draft") return item.status === "draft";
      return true;
    });
  }, [items, historyFilter]);

  const resetForm = () => {
    setEditId(null);
    setTemplateId("");
    setAudienceSegment("all");
    setTitle("");
    setTextAm("");
    setTextEn("");
    setScheduleAt("");
    setScheduleMode("once");
    setRecurrenceInterval("daily");
    setRecurrenceEndsAt("");
    setRecurrenceMaxRuns("");
    setAttachment(null);
    setSilent(false);
    setLinkPreview(false);
    setPreviewHtml("");
    setPreviewOpen(false);
    setLangTab("am");
  };

  const loadIntoForm = (item: BroadcastRecord, asEdit = false) => {
    setEditId(asEdit ? item.id : null);
    setTemplateId(item.templateId ?? "");
    setAudienceSegment(item.audienceSegment ?? "all");
    setTitle(item.title);
    setTextAm(item.textAm);
    setTextEn(item.textEn);
    setScheduleAt(toLocalInputValue(item.scheduledAt));
    setScheduleMode(item.scheduleMode);
    setRecurrenceInterval(item.recurrenceInterval ?? "daily");
    setRecurrenceEndsAt(toLocalInputValue(item.recurrenceEndsAt));
    setRecurrenceMaxRuns(item.recurrenceMaxRuns ? String(item.recurrenceMaxRuns) : "");
    setAttachment(item.attachment);
    setSilent(item.deliveryOptions?.silent ?? false);
    setLinkPreview(item.deliveryOptions?.linkPreview ?? false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSend = async (saveDraft = false) => {
    if (!hasBody && !saveDraft) {
      push("error", "Add message text or an attachment");
      return;
    }
    if (scheduleMode === "recurring" && !scheduleModeActive && !saveDraft) {
      push("error", "Set a future start time for recurring broadcasts");
      return;
    }
    if (!saveDraft && !scheduleModeActive) {
      const ok = await confirm({
        title: "Send broadcast now",
        message: `Deliver this message to ${audienceSize} registered player${audienceSize === 1 ? "" : "s"} via Telegram? This cannot be undone.`,
        confirmLabel: "Send now",
        variant: "danger",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const body = {
        ...payloadBase,
        scheduledAt: scheduleModeActive ? scheduledTs : null,
        saveDraft,
      };

      if (editId) {
        await api.updateBroadcast(editId, {
          ...body,
          scheduledAt: scheduleModeActive ? scheduledTs : null,
        });
        if (saveDraft) {
          push("success", "Draft updated");
        } else if (scheduleModeActive) {
          push(
            "success",
            scheduleMode === "recurring"
              ? `Recurring broadcast scheduled from ${new Date(scheduledTs!).toLocaleString()}`
              : `Scheduled for ${new Date(scheduledTs!).toLocaleString()}`
          );
        } else {
          const record = (await api.sendBroadcast(editId)) as BroadcastRecord;
          push("success", `Sent to ${record.sentCount} players`);
        }
      } else {
        const record = (await api.createBroadcast(body)) as BroadcastRecord;
        push(
          "success",
          saveDraft
            ? "Draft saved"
            : scheduleModeActive
              ? scheduleMode === "recurring"
                ? `Recurring broadcast scheduled from ${new Date(scheduledTs!).toLocaleString()}`
                : `Scheduled for ${new Date(scheduledTs!).toLocaleString()}`
              : `Sent to ${record.sentCount} players`
        );
      }

      resetForm();
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    const ok = await confirm({
      title: "Cancel scheduled broadcast",
      message: "Stop this broadcast from sending at the scheduled time?",
      confirmLabel: "Cancel broadcast",
      variant: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.cancelBroadcast(id);
      push("success", "Broadcast cancelled");
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Cancel failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    const ok = await confirm({
      title: "Delete broadcast",
      message: `Remove "${title || "Untitled broadcast"}" from history? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.deleteBroadcast(id);
      push("success", "Broadcast deleted");
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async (id: string) => {
    const ok = await confirm({
      title: "Send broadcast",
      message: `Deliver this message to ${audienceSize} registered player${audienceSize === 1 ? "" : "s"} via Telegram?`,
      confirmLabel: "Send",
      variant: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const record = (await api.sendBroadcast(id)) as BroadcastRecord;
      push("success", `Sent to ${record.sentCount} players`);
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Send failed");
    } finally {
      setBusy(false);
    }
  };

  if (loading && items.length === 0 && showCompose) return <LoadingPage />;

  if (loadError && items.length === 0 && mode === "full") {
    return (
      <RequirePermission permission="broadcast.read">
        <PageHeader title="Broadcast Editor" description="Bilingual announcements with attachments, one-time or recurring schedules, delivered to all players via Telegram" />
        <ErrorState message={loadError} onRetry={load} />
      </RequirePermission>
    );
  }

  const content = (
    <>
      {mode === "full" && (
        <PageHeader
          title="Broadcast Editor"
          description="Bilingual announcements with attachments, one-time or recurring schedules, delivered to all players via Telegram"
          action={
            <Button variant="secondary" size="sm" onClick={refreshAll}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
          }
        />
      )}

      {loadError && (
        <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
          Refresh error: {loadError}
        </p>
      )}

      <div className="space-y-6">
          {showCompose && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard label="Audience" value={String(audienceSize)} icon={<Users className="h-5 w-5" />} />
            <StatCard
              label="Delivery"
              value="Telegram"
              delta="Templates · media · segments"
              icon={<Megaphone className="h-5 w-5" />}
            />
            <StatCard
              label="Campaigns"
              value={String(activeCampaigns)}
              delta={`${recurringCampaigns} recurring · ${items.length} total`}
              icon={<Repeat className="h-5 w-5" />}
            />
          </div>
          )}

          {showCompose && (
          <>
          <Card
            title={editId ? "Edit draft" : "Compose campaign"}
            subtitle="Use a saved template or write inline copy. Placeholders like {balance} and {firstName} personalize per player."
            action={
              editId ? (
                <Button size="sm" variant="ghost" onClick={resetForm}>
                  Cancel edit
                </Button>
              ) : undefined
            }
          >
            <div className="space-y-5">
              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="campaign-template">Template (optional)</Label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openTemplateEditor({ create: true })}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-primary hover:underline"
                        disabled={!canManage}
                      >
                        New
                      </button>
                      <button
                        type="button"
                        onClick={() => openTemplateEditor()}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        disabled={!canManage}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit templates
                      </button>
                    </div>
                  </div>
                  <Select
                    id="campaign-template"
                    className="mt-1.5"
                    value={templateId}
                    disabled={!canManage}
                    onChange={(e) => setTemplateId(e.target.value)}
                  >
                    <option value="">Inline message (custom text below)</option>
                    {templateOptions.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.title} ({tpl.category})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex items-end">
                  <p className="text-xs text-muted">
                    {audienceSegments.find((s) => s.id === audienceSegment)?.description ??
                      "Target players for this campaign"}
                  </p>
                </div>
              </div>

              <AudienceBuilder
                segment={audienceSegment}
                onSegmentChange={setAudienceSegment}
                onSizeChange={setAudienceSize}
                disabled={!canManage}
              />

              <div>
                <Label htmlFor="broadcast-title">Title (optional)</Label>
                <Input
                  id="broadcast-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Weekend tournament"
                  className="mt-1.5"
                  disabled={!canManage}
                />
              </div>

              <RichMessageBuilder
                langTab={langTab}
                onLangTabChange={setLangTab}
                textAm={textAm}
                textEn={textEn}
                onTextAmChange={setTextAm}
                onTextEnChange={setTextEn}
                disabled={!canManage}
                attachment={attachment}
                onAttachmentChange={setAttachment}
              />

              <BroadcastAttachmentField
                value={attachment}
                onChange={setAttachment}
                disabled={!canManage}
              />

              <div className="grid gap-4 rounded-xl border border-border bg-surface-muted/15 p-4 lg:grid-cols-2">
                <div className="space-y-4">
                  <p className="text-sm font-semibold text-heading">Schedule</p>
                  <div className="flex gap-2 rounded-lg border border-border bg-surface-muted/30 p-1">
                    {(
                      [
                        { id: "once" as const, label: "Once" },
                        { id: "recurring" as const, label: "Recurring" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!canManage}
                        className={cn(
                          "flex-1 rounded-md px-3 py-2 text-sm font-semibold transition",
                          scheduleMode === opt.id
                            ? "bg-surface-elevated text-heading shadow-soft"
                            : "text-muted hover:text-fg"
                        )}
                        onClick={() => setScheduleMode(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <Label htmlFor="broadcast-schedule">
                      {scheduleMode === "recurring" ? "First send at" : "Send at (optional)"}
                    </Label>
                    <Input
                      id="broadcast-schedule"
                      type="datetime-local"
                      value={scheduleAt}
                      onChange={(e) => setScheduleAt(e.target.value)}
                      className="mt-1.5"
                      disabled={!canManage}
                    />
                    <p className="mt-1 text-xs text-muted">
                      {scheduleMode === "recurring"
                        ? "Required for recurring campaigns. Server checks every 30 seconds."
                        : "Leave empty to send immediately. Server checks every 30 seconds."}
                    </p>
                    {schedulePastWarning && scheduleMode === "once" && (
                      <p className="mt-1 text-xs text-warning">
                        Selected time is in the past — message will send immediately.
                      </p>
                    )}
                  </div>

                  {scheduleMode === "recurring" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="recurrence-interval">Repeat every</Label>
                        <Select
                          id="recurrence-interval"
                          className="mt-1.5"
                          value={recurrenceInterval}
                          disabled={!canManage}
                          onChange={(e) => setRecurrenceInterval(e.target.value as RecurrenceInterval)}
                        >
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="recurrence-max">Max sends (optional)</Label>
                        <Input
                          id="recurrence-max"
                          type="number"
                          min={1}
                          placeholder="Unlimited"
                          value={recurrenceMaxRuns}
                          onChange={(e) => setRecurrenceMaxRuns(e.target.value)}
                          className="mt-1.5"
                          disabled={!canManage}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label htmlFor="recurrence-end">End date (optional)</Label>
                        <Input
                          id="recurrence-end"
                          type="datetime-local"
                          value={recurrenceEndsAt}
                          onChange={(e) => setRecurrenceEndsAt(e.target.value)}
                          className="mt-1.5"
                          disabled={!canManage}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <p className="text-sm font-semibold text-heading">Delivery options</p>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-muted/20 px-3 py-2.5">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={silent}
                      disabled={!canManage}
                      onChange={(e) => setSilent(e.target.checked)}
                    />
                    <span>
                      <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                        <BellOff className="h-4 w-4" />
                        Silent notification
                      </span>
                      <span className="block text-xs text-muted">Players receive the message without a sound/vibration</span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-muted/20 px-3 py-2.5">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={linkPreview}
                      disabled={!canManage}
                      onChange={(e) => setLinkPreview(e.target.checked)}
                    />
                    <span>
                      <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                        <Link2 className="h-4 w-4" />
                        Link previews
                      </span>
                      <span className="block text-xs text-muted">Show rich previews for URLs in the message</span>
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex flex-col justify-end gap-2 sm:flex-row">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreviewOpen((v) => !v);
                    if (!previewOpen) void refreshPreview();
                  }}
                  disabled={!hasBody}
                >
                  <Eye className="h-4 w-4" />
                  {previewOpen ? "Hide preview" : "Preview"}
                </Button>
                {canManage && (
                  <>
                    <Button variant="ghost" onClick={() => void handleSend(true)} disabled={busy}>
                      Save draft
                    </Button>
                    <Button
                      variant="primary"
                      loading={busy}
                      onClick={() => void handleSend(false)}
                      disabled={!hasBody}
                    >
                      {scheduleModeActive ? (
                        <>
                          <CalendarClock className="h-4 w-4" />
                          {scheduleMode === "recurring" ? "Schedule recurring" : "Schedule"}
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4" />
                          Send now
                        </>
                      )}
                    </Button>
                  </>
                )}
              </div>

              {previewOpen && (previewHtml || attachment) && (
                <div className="rounded-xl border border-border bg-surface-muted/20 p-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Telegram preview</p>
                  {attachment && (
                    <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
                      <Paperclip className="h-3.5 w-3.5" />
                      {attachment.fileName} attached as {attachment.kind}
                    </p>
                  )}
                  {previewHtml ? (
                    <div
                      className="font-ethiopic whitespace-pre-wrap text-sm leading-relaxed text-fg"
                      dangerouslySetInnerHTML={{ __html: renderPreviewHtml(previewHtml) }}
                    />
                  ) : (
                    <p className="text-sm text-muted">Media-only message (no caption text)</p>
                  )}
                </div>
              )}
            </div>
          </Card>

          <Card title="Campaign history" subtitle="Filter, duplicate, or manage scheduled and recurring campaigns">
            <div className="mb-4 flex flex-wrap gap-2">
              {HISTORY_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                    historyFilter === f.id
                      ? "border-secondary/40 bg-secondary/10 text-secondary"
                      : "border-border text-muted hover:text-fg"
                  )}
                  onClick={() => setHistoryFilter(f.id)}
                >
                  {f.label}
                  <span className="ml-1.5 tabular-nums text-subtle">({historyCounts[f.id]})</span>
                </button>
              ))}
            </div>

            {filteredItems.length === 0 ? (
              <EmptyState title="No broadcasts in this filter" description="Try another filter or compose a new message." />
            ) : (
              <div className="space-y-3">
                {filteredItems.map((item) => (
                  <div key={item.id} className="rounded-xl border border-border bg-surface-muted/20 px-4 py-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-heading">{item.title || "(No title)"}</p>
                          <Badge variant={statusVariant(item.status)}>{item.status}</Badge>
                          {item.scheduleMode === "recurring" && (
                            <Badge variant="info">
                              <Repeat className="mr-1 inline h-3 w-3" />
                              {item.recurrenceInterval}
                              {item.runCount > 0 ? ` · ${item.runCount} sent` : ""}
                            </Badge>
                          )}
                          {item.attachment && (
                            <Badge variant="default">
                              <Paperclip className="mr-1 inline h-3 w-3" />
                              {item.attachment.kind}
                            </Badge>
                          )}
                          {item.deliveryOptions?.silent && (
                            <Badge variant="default">Silent</Badge>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 font-ethiopic text-sm text-muted">
                          {item.textAm || item.textEn || (item.attachment ? `[${item.attachment.fileName}]` : "")}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
                          <span>By {item.createdByEmail}</span>
                          <span>{formatRelative(item.createdAt)}</span>
                          {item.scheduledAt && item.status === "scheduled" && (
                            <span>Next {new Date(item.scheduledAt).toLocaleString()}</span>
                          )}
                          {item.sentAt && (
                            <span>
                              Last sent {new Date(item.sentAt).toLocaleString()} · {item.sentCount}/{item.recipientCount}
                            </span>
                          )}
                          {item.errorMessage && <span className="text-error">{item.errorMessage}</span>}
                        </div>
                      </div>
                      {canManage && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <Button size="sm" variant="ghost" onClick={() => loadIntoForm(item, false)} aria-label="Duplicate broadcast">
                            <Copy className="h-3.5 w-3.5" />
                            Duplicate
                          </Button>
                          {item.status === "draft" && (
                            <Button size="sm" variant="secondary" onClick={() => loadIntoForm(item, true)} aria-label="Edit draft">
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                          )}
                          {(item.status === "draft" || item.status === "failed") && (
                            <Button size="sm" variant="primary" loading={busy} onClick={() => void handleResend(item.id)} aria-label="Send broadcast">
                              <Send className="h-3.5 w-3.5" />
                              Send
                            </Button>
                          )}
                          {item.status === "scheduled" && (
                            <Button size="sm" variant="secondary" loading={busy} onClick={() => void handleCancel(item.id)} aria-label="Cancel scheduled broadcast">
                              Cancel
                            </Button>
                          )}
                          {["draft", "cancelled", "failed", "completed", "sent"].includes(item.status) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy}
                              onClick={() => void handleDelete(item.id, item.title)}
                              aria-label="Delete broadcast"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          </>
          )}

          {mode === "full" && (
          <Card
            title="Bot message templates"
            subtitle="Edit all automated Telegram bot messages — menus, support, jackpot alerts, and more — in English and Amharic."
            action={
              <Link to="/messaging?tab=templates">
                <Button variant="secondary" size="sm">
                  <MessageSquare className="h-4 w-4" />
                  Open editor
                </Button>
              </Link>
            }
          >
            <p className="text-sm text-muted">
              Placeholders like <code className="rounded bg-surface-muted px-1 font-mono text-xs">{`{username}`}</code>,{" "}
              <code className="rounded bg-surface-muted px-1 font-mono text-xs">{`{balance}`}</code>, and{" "}
              <code className="rounded bg-surface-muted px-1 font-mono text-xs">{`{game_status}`}</code> are filled in when
              messages are sent.
            </p>
          </Card>
          )}

          {showDeliveryLog && <DeliveryLogPanel />}
        </div>

      <Modal
        open={templateEditorOpen}
        onClose={() => setTemplateEditorOpen(false)}
        title={tplIsNew ? "New campaign template" : "Edit template"}
        size="xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {!tplIsNew && (
                <Button type="button" size="sm" variant="secondary" onClick={applyTemplateToCampaign}>
                  Apply to campaign
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setTemplateEditorOpen(false);
                  if (onOpenTemplates) onOpenTemplates();
                  else navigate({ pathname: "/messaging", search: "?tab=templates" });
                }}
              >
                Full library
              </Button>
            </div>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setTemplateEditorOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                loading={templateEditorBusy}
                onClick={() => void saveTemplateFromEditor()}
              >
                Save template
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {!tplIsNew && templateOptions.length > 0 && (
            <div>
              <Label htmlFor="inline-tpl-pick">Template</Label>
              <Select
                id="inline-tpl-pick"
                className="mt-1.5"
                value={tplDraftId}
                onChange={(e) => {
                  const next = templateOptions.find((t) => t.id === e.target.value);
                  if (!next) return;
                  setTplDraftId(next.id);
                  setTplDraftTitle(next.title);
                  setTplDraftBodyEn(next.bodyEn ?? "");
                  setTplDraftBodyAm(next.bodyAm ?? "");
                }}
              >
                {templateOptions.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.title} ({tpl.category})
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label htmlFor="inline-tpl-title">Title</Label>
            <Input
              id="inline-tpl-title"
              className="mt-1.5"
              value={tplDraftTitle}
              onChange={(e) => setTplDraftTitle(e.target.value)}
              placeholder="Template name"
            />
          </div>

          <RichMessageBuilder
            langTab={tplLangTab}
            onLangTabChange={setTplLangTab}
            textAm={tplDraftBodyAm}
            textEn={tplDraftBodyEn}
            onTextAmChange={setTplDraftBodyAm}
            onTextEnChange={setTplDraftBodyEn}
            disabled={!canManage || templateEditorBusy}
          />

          <p className="text-xs text-muted">
            Same visual compose editor as campaigns. Save keeps you here — use <strong>Apply to campaign</strong> to
            copy into the compose fields below.
          </p>
        </div>
      </Modal>
    </>
  );

  if (mode === "full") {
    return <RequirePermission permission="broadcast.read">{content}</RequirePermission>;
  }
  return content;
}
