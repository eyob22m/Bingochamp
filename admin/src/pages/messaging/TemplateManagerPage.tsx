import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarClock,
  Copy,
  Eye,
  Grid3X3,
  History,
  LayoutList,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Star,
  StarOff,
  Trash2,
  BarChart3,
} from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../../lib/toast";
import { useConfirm } from "../../lib/confirm";
import { usePermissions } from "../../lib/permissions";
import { isAmharicMissing } from "../../lib/messaging/telegramHtml";
import {
  loadFavorites,
  loadLocalUsage,
  loadTags,
  loadVersionHistory,
  recordVersion,
  setTemplateTags,
  toggleFavorite,
} from "../../lib/messaging/templateLocalMeta";
import { PlaceholderHelperPanel } from "../../components/messaging/templates/PlaceholderHelperPanel";
import { TemplatePreviewModal } from "../../components/messaging/templates/TemplatePreviewModal";
import { VersionDiffViewer } from "../../components/messaging/templates/VersionDiffViewer";
import { AudienceBuilder } from "../../components/messaging/audience";
import type { BackendAudienceSegment } from "../../components/messaging/audience";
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
} from "../../components/ui";
import { RichMessageBuilder } from "../../components/messaging/builder";
import { cn } from "../../lib/utils";

interface BotButtonTemplate {
  textEn: string;
  textAm: string;
  kind: "web_app" | "callback" | "url";
  target: string;
}

interface TemplateItem {
  id: string;
  title: string;
  category: string;
  description: string;
  placeholders: string[];
  titleEn: string;
  titleAm: string;
  bodyEn: string;
  bodyAm: string;
  buttons: BotButtonTemplate[][] | null;
  builtin: boolean;
  updatedAt: number | null;
  isCustomized: boolean;
  previewEn: string;
  previewAm: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  bot_menu: "Bot menu",
  bot_player: "Bot player",
  support: "Support",
  support_group: "Support group",
  jackpot: "Jackpot",
  referral: "Referral",
  system: "System",
  campaign: "Campaign",
  custom: "Custom",
};

type ViewMode = "grid" | "list";
type PreviewLang = "am" | "en";

function parsePlaceholders(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,\n\s]+/)
        .map((p) => p.trim().replace(/^\{|\}$/g, ""))
        .filter((p) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(p))
    ),
  ];
}

function placeholdersToText(placeholders: string[]): string {
  return placeholders.map((p) => `{${p}}`).join(", ");
}

export function TemplateManagerPage({ embedded = false }: { embedded?: boolean }) {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canManage = can("broadcast.*");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<TemplateItem[]>([]);
  const [categories, setCategories] = useState<{ id: string; label: string }[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState("");
  const [previewLang, setPreviewLang] = useState<PreviewLang>("am");
  const [previewModalId, setPreviewModalId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [favorites, setFavorites] = useState(loadFavorites);
  const [tags, setTags] = useState(loadTags);
  const [usageStats, setUsageStats] = useState<Record<string, number>>({});
  const [versionHistory, setVersionHistory] = useState<ReturnType<typeof loadVersionHistory>>([]);
  const [diffVersionId, setDiffVersionId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftTitleEn, setDraftTitleEn] = useState("");
  const [draftTitleAm, setDraftTitleAm] = useState("");
  const [draftBodyEn, setDraftBodyEn] = useState("");
  const [draftBodyAm, setDraftBodyAm] = useState("");
  const [draftPlaceholders, setDraftPlaceholders] = useState("");
  const [draftTags, setDraftTags] = useState("");
  const [testPlayerId, setTestPlayerId] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduleAudience, setScheduleAudience] = useState<BackendAudienceSegment>("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createBodyEn, setCreateBodyEn] = useState("");
  const [createBodyAm, setCreateBodyAm] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    void Promise.all([api.messagingTemplates(), api.broadcasts()])
      .then(([tpl, broadcasts]) => {
        setItems(tpl.items as TemplateItem[]);
        setCategories((tpl.categories as { id: string; label: string }[]) ?? []);
        setSelectedId((prev) => prev ?? (tpl.items as TemplateItem[])[0]?.id ?? null);
        const stats: Record<string, number> = { ...loadLocalUsage() };
        for (const b of broadcasts.items as { templateId?: string | null }[]) {
          if (b.templateId) stats[b.templateId] = (stats[b.templateId] ?? 0) + 1;
        }
        setUsageStats(stats);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const selected = useMemo(() => items.find((i) => i.id === selectedId) ?? null, [items, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setDraftTitle(selected.title);
    setDraftTitleEn(selected.titleEn);
    setDraftTitleAm(selected.titleAm);
    setDraftBodyEn(selected.bodyEn);
    setDraftBodyAm(selected.bodyAm);
    setDraftPlaceholders(placeholdersToText(selected.placeholders));
    setDraftTags((tags[selected.id] ?? []).join(", "));
    setVersionHistory(loadVersionHistory(selected.id));
    setDiffVersionId(null);
  }, [selected, tags]);

  const dirty = useMemo(() => {
    if (!selected) return false;
    return (
      draftTitle !== selected.title ||
      draftTitleEn !== selected.titleEn ||
      draftTitleAm !== selected.titleAm ||
      draftBodyEn !== selected.bodyEn ||
      draftBodyAm !== selected.bodyAm ||
      draftPlaceholders !== placeholdersToText(selected.placeholders) ||
      draftTags !== (tags[selected.id] ?? []).join(", ")
    );
  }, [selected, draftTitle, draftTitleEn, draftTitleAm, draftBodyEn, draftBodyAm, draftPlaceholders, draftTags, tags]);

  const allTags = useMemo(() => [...new Set(Object.values(tags).flat())].sort(), [tags]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((item) => {
        if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
        if (favoritesOnly && !favorites.has(item.id)) return false;
        if (tagFilter && !(tags[item.id] ?? []).includes(tagFilter)) return false;
        if (!q) return true;
        const tagStr = (tags[item.id] ?? []).join(" ");
        return (
          item.title.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          item.bodyEn.toLowerCase().includes(q) ||
          item.bodyAm.toLowerCase().includes(q) ||
          tagStr.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const af = favorites.has(a.id) ? 1 : 0;
        const bf = favorites.has(b.id) ? 1 : 0;
        if (af !== bf) return bf - af;
        return a.title.localeCompare(b.title);
      });
  }, [items, categoryFilter, favoritesOnly, tagFilter, search, favorites, tags]);

  const save = async () => {
    if (!selected || !canManage) return;
    setSaving(true);
    try {
      const data = await api.updateMessagingTemplate(selected.id, {
        title: draftTitle,
        titleEn: draftTitleEn,
        titleAm: draftTitleAm,
        bodyEn: draftBodyEn,
        bodyAm: draftBodyAm,
        placeholders: parsePlaceholders(draftPlaceholders),
      });
      setTemplateTags(selected.id, draftTags.split(",").map((t) => t.trim()).filter(Boolean));
      setTags(loadTags());
      recordVersion(selected.id, {
        title: draftTitle,
        titleEn: draftTitleEn,
        titleAm: draftTitleAm,
        bodyEn: draftBodyEn,
        bodyAm: draftBodyAm,
        placeholders: parsePlaceholders(draftPlaceholders),
      });
      setVersionHistory(loadVersionHistory(selected.id));
      setItems(data.items as TemplateItem[]);
      push("success", "Template saved");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async (item: TemplateItem) => {
    if (!canManage) return;
    setSaving(true);
    try {
      const data = await api.createMessagingTemplate({
        title: `Copy of ${item.title}`,
        category: item.category,
        description: `Duplicate of ${item.title}.`,
        titleEn: item.titleEn,
        titleAm: item.titleAm,
        bodyEn: item.bodyEn,
        bodyAm: item.bodyAm,
        placeholders: item.placeholders,
        buttons: item.buttons ?? undefined,
      });
      const rows = data.items as TemplateItem[];
      setItems(rows);
      const created = rows.find((r) => !r.builtin && r.title === `Copy of ${item.title}`);
      if (created) setSelectedId(created.id);
      push("success", "Template duplicated");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to duplicate");
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!selected?.builtin || !canManage) return;
    const ok = await confirm({ title: "Reset template", message: "Restore platform default?", confirmLabel: "Reset", variant: "danger" });
    if (!ok) return;
    setSaving(true);
    try {
      const data = await api.resetMessagingTemplate(selected.id);
      setItems(data.items as TemplateItem[]);
      push("success", "Template reset");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to reset");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!selected || selected.builtin || !canManage) return;
    const ok = await confirm({ title: "Delete template", message: `Delete "${selected.title}"?`, confirmLabel: "Delete", variant: "danger" });
    if (!ok) return;
    setSaving(true);
    try {
      const data = await api.deleteMessagingTemplate(selected.id);
      const rows = data.items as TemplateItem[];
      setItems(rows);
      setSelectedId(rows[0]?.id ?? null);
      push("success", "Template deleted");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to delete");
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    if (!selected || !canManage || dirty) return;
    if (!testPlayerId.trim()) { push("error", "Enter player ID e.g. tg_123456789"); return; }
    setSaving(true);
    try {
      await api.sendMessagingTemplateTest(selected.id, testPlayerId.trim());
      push("success", "Test sent");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Test failed");
    } finally {
      setSaving(false);
    }
  };

  const scheduleTemplate = async () => {
    if (!selected || !canManage) return;
    const ts = scheduleAt ? new Date(scheduleAt).getTime() : NaN;
    if (!Number.isFinite(ts) || ts <= Date.now()) { push("error", "Choose a future time"); return; }
    setSaving(true);
    try {
      await api.createBroadcast({
        title: selected.title,
        templateId: selected.id,
        audienceSegment: scheduleAudience,
        scheduledAt: ts,
        scheduleMode: "once",
      });
      setScheduleAt("");
      push("success", `Scheduled for ${new Date(ts).toLocaleString()}`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Schedule failed");
    } finally {
      setSaving(false);
    }
  };

  const createMessage = async () => {
    if (!createTitle.trim() || !createBodyEn.trim()) return;
    setSaving(true);
    try {
      const data = await api.createMessagingTemplate({
        title: createTitle.trim(),
        category: "custom",
        bodyEn: createBodyEn,
        bodyAm: createBodyAm,
      });
      setItems(data.items as TemplateItem[]);
      setCreateOpen(false);
      setCreateTitle("");
      setCreateBodyEn("");
      setCreateBodyAm("");
      push("success", "Template created");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Create failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading && items.length === 0) return <LoadingPage />;
  if (error && items.length === 0) return <ErrorState message={error} onRetry={load} />;

  const previewItem = previewModalId ? items.find((i) => i.id === previewModalId) : null;
  const diffVersion = versionHistory.find((v) => v.id === diffVersionId);

  return (
    <div className="space-y-6">
      {!embedded && (
        <PageHeader
          title="Template Manager"
          description="Premium catalog for Telegram bot messages and campaign templates"
          action={canManage ? (
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New template
            </Button>
          ) : undefined}
        />
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-surface-elevated/80 p-4 shadow-card backdrop-blur-sm lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder="Search templates…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setFavoritesOnly((v) => !v)} className={cn("rounded-xl border px-3 py-2 text-xs font-semibold", favoritesOnly ? "border-warning/40 bg-warning/10 text-warning" : "border-border text-muted")}>
            <Star className="mr-1 inline h-3.5 w-3.5" /> Favorites
          </button>
          <Select className="text-xs" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}>
            <option value="">All tags</option>
            {allTags.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
          <div className="flex rounded-lg border border-border p-0.5">
            <button type="button" onClick={() => setViewMode("grid")} className={cn("rounded-md p-2", viewMode === "grid" && "bg-surface-elevated shadow-soft")}><Grid3X3 className="h-4 w-4" /></button>
            <button type="button" onClick={() => setViewMode("list")} className={cn("rounded-md p-2", viewMode === "list" && "bg-surface-elevated shadow-soft")}><LayoutList className="h-4 w-4" /></button>
          </div>
          {embedded && canManage && (
            <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /></Button>
          )}
        </div>
      </div>

      {/* Category pills */}
      <div className="flex flex-wrap gap-2">
        {["all", ...(categories.length ? categories.map((c) => c.id) : Object.keys(CATEGORY_LABELS))].map((cat) => (
          <button key={cat} type="button" onClick={() => setCategoryFilter(cat)} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold transition", categoryFilter === cat ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted hover:text-fg")}>
            {cat === "all" ? "All" : CATEGORY_LABELS[cat] ?? cat}
          </button>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1.1fr]">
        {/* Catalog */}
        <Card title={`Templates (${filtered.length})`} subtitle="Grid or list view with preview cards">
          {filtered.length === 0 ? (
            <EmptyState title="No templates" description="Try another filter." />
          ) : viewMode === "grid" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {filtered.map((item) => (
                <TemplateCard key={item.id} item={item} selected={selectedId === item.id} favorite={favorites.has(item.id)} tags={tags[item.id] ?? []} usage={usageStats[item.id] ?? 0} previewLang={previewLang} onSelect={() => setSelectedId(item.id)} onPreview={() => setPreviewModalId(item.id)} onFavorite={() => { toggleFavorite(item.id); setFavorites(loadFavorites()); }} onDuplicate={() => void duplicate(item)} />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {filtered.map((item) => (
                <ListRow key={item.id} item={item} selected={selectedId === item.id} favorite={favorites.has(item.id)} usage={usageStats[item.id] ?? 0} onSelect={() => setSelectedId(item.id)} onPreview={() => setPreviewModalId(item.id)} onFavorite={() => { toggleFavorite(item.id); setFavorites(loadFavorites()); }} />
              ))}
            </div>
          )}
        </Card>

        {/* Editor */}
        <div className="space-y-4">
          {selected ? (
            <>
              <Card
                title={selected.title}
                subtitle={selected.description}
                action={canManage ? (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setPreviewModalId(selected.id)}><Eye className="h-4 w-4" /></Button>
                    <Button size="sm" variant="secondary" onClick={() => void duplicate(selected)}><Copy className="h-4 w-4" /></Button>
                    {selected.builtin && <Button size="sm" variant="ghost" loading={saving} onClick={() => void reset()}><RotateCcw className="h-4 w-4" /></Button>}
                    {!selected.builtin && <Button size="sm" variant="ghost" loading={saving} onClick={() => void remove()}><Trash2 className="h-4 w-4" /></Button>}
                    <Button size="sm" variant="primary" loading={saving} disabled={!dirty} onClick={() => void save()}><Save className="h-4 w-4" /> Save</Button>
                  </div>
                ) : undefined}
              >
                <div className="mb-3 flex flex-wrap gap-2">
                  <Badge variant="default">{CATEGORY_LABELS[selected.category] ?? selected.category}</Badge>
                  {selected.builtin && <Badge variant="info">Built-in</Badge>}
                  {selected.isCustomized && <Badge variant="warning">Edited</Badge>}
                  <Badge variant="default"><BarChart3 className="mr-1 inline h-3 w-3" />{usageStats[selected.id] ?? 0} uses</Badge>
                  {isAmharicMissing(draftBodyAm, draftBodyEn) && <Badge variant="warning">No Amharic</Badge>}
                </div>

                <div className="space-y-3">
                  <div><Label>Title</Label><Input className="mt-1" value={draftTitle} disabled={!canManage} onChange={(e) => setDraftTitle(e.target.value)} /></div>
                  <div><Label>Title (EN)</Label><Input className="mt-1" value={draftTitleEn} disabled={!canManage} onChange={(e) => setDraftTitleEn(e.target.value)} /></div>
                  <div><Label>Title (AM)</Label><Input className="mt-1 font-ethiopic" value={draftTitleAm} disabled={!canManage} onChange={(e) => setDraftTitleAm(e.target.value)} /></div>
                  <RichMessageBuilder
                    langTab={previewLang}
                    onLangTabChange={setPreviewLang}
                    textAm={draftBodyAm}
                    textEn={draftBodyEn}
                    onTextAmChange={setDraftBodyAm}
                    onTextEnChange={setDraftBodyEn}
                    disabled={!canManage || saving}
                  />
                  <div><Label>Placeholders</Label><Input className="mt-1 font-mono text-xs" value={draftPlaceholders} disabled={!canManage} onChange={(e) => setDraftPlaceholders(e.target.value)} /></div>
                  <div><Label>Tags (comma-separated, local)</Label><Input className="mt-1 text-xs" value={draftTags} disabled={!canManage} onChange={(e) => setDraftTags(e.target.value)} placeholder="promo, vip, weekly" /></div>
                </div>
              </Card>

              <PlaceholderHelperPanel onInsert={(token) => {
                if (previewLang === "am") setDraftBodyAm((v) => v + token);
                else setDraftBodyEn((v) => v + token);
              }} />

              <Card title="Version history" subtitle="Snapshots saved on each template save (local)">
                <Button size="sm" variant="ghost" onClick={() => setShowHistory((v) => !v)}>
                  <History className="h-4 w-4" /> {showHistory ? "Hide" : "Show"} ({versionHistory.length})
                </Button>
                {showHistory && versionHistory.length > 0 && (
                  <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
                    {[...versionHistory].reverse().map((v) => (
                      <button key={v.id} type="button" onClick={() => setDiffVersionId(v.id)} className={cn("w-full rounded-lg border p-2 text-left text-xs", diffVersionId === v.id ? "border-primary/40 bg-primary/5" : "border-border")}>
                        <span className="font-mono">v{v.version}</span> · {new Date(v.savedAt).toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}
                {diffVersion && (
                  <div className="mt-4 space-y-3">
                    <VersionDiffViewer before={diffVersion.snapshot.bodyEn} after={draftBodyEn} labelBefore={`v${diffVersion.version} EN`} labelAfter="Current EN" />
                    <VersionDiffViewer before={diffVersion.snapshot.bodyAm} after={draftBodyAm} labelBefore={`v${diffVersion.version} AM`} labelAfter="Current AM" />
                  </div>
                )}
              </Card>

              <Card title="Test send" subtitle="Send rendered template to one player">
                <div className="flex gap-2">
                  <Input value={testPlayerId} onChange={(e) => setTestPlayerId(e.target.value)} placeholder="tg_123456789" disabled={!canManage} />
                  <Button variant="secondary" loading={saving} disabled={!canManage || dirty} onClick={() => void sendTest()}><Send className="h-4 w-4" /></Button>
                </div>
                {dirty && <p className="mt-2 text-xs text-warning">Save before testing</p>}
              </Card>

              <Card title="Schedule campaign" subtitle="Create a scheduled broadcast from this template">
                <div className="space-y-3">
                  <div><Label>Send at</Label><Input type="datetime-local" className="mt-1" value={scheduleAt} disabled={!canManage} onChange={(e) => setScheduleAt(e.target.value)} /></div>
                  <AudienceBuilder segment={scheduleAudience} onSegmentChange={setScheduleAudience} disabled={!canManage} />
                  <Button variant="secondary" loading={saving} disabled={!canManage || !scheduleAt} onClick={() => void scheduleTemplate()}>
                    <CalendarClock className="h-4 w-4" /> Schedule
                  </Button>
                </div>
              </Card>
            </>
          ) : (
            <EmptyState title="Select a template" description="Choose from the catalog to edit, preview, or schedule." />
          )}
        </div>
      </div>

      <TemplatePreviewModal
        open={!!previewItem}
        onClose={() => setPreviewModalId(null)}
        title={previewItem?.title ?? ""}
        previewHtml={previewLang === "am" ? previewItem?.previewAm ?? "" : previewItem?.previewEn ?? ""}
        lang={previewLang}
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New template"
        size="xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={saving} disabled={!createTitle.trim() || !createBodyEn.trim()} onClick={() => void createMessage()}>Create</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <Label>Title</Label>
            <Input className="mt-1.5" value={createTitle} onChange={(e) => setCreateTitle(e.target.value)} />
          </div>
          <RichMessageBuilder
            langTab={previewLang}
            onLangTabChange={setPreviewLang}
            textAm={createBodyAm}
            textEn={createBodyEn}
            onTextAmChange={setCreateBodyAm}
            onTextEnChange={setCreateBodyEn}
            disabled={saving}
          />
        </div>
      </Modal>

      {!embedded && (
        <p className="text-xs text-muted">
          Also see <Link to="/messaging?tab=campaigns" className="text-primary hover:underline">Campaigns</Link> for inline messages.
        </p>
      )}
    </div>
  );
}

function TemplateCard({ item, selected, favorite, tags, usage, previewLang, onSelect, onPreview, onFavorite, onDuplicate }: {
  item: TemplateItem; selected: boolean; favorite: boolean; tags: string[]; usage: number; previewLang: PreviewLang;
  onSelect: () => void; onPreview: () => void; onFavorite: () => void; onDuplicate: () => void;
}) {
  return (
    <div className={cn("group flex flex-col overflow-hidden rounded-2xl border transition duration-200 hover:shadow-card", selected ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20" : "border-border/60 bg-surface-muted/20")}>
      <div role="button" tabIndex={0} onClick={onSelect} onKeyDown={(e) => { if (e.key === "Enter") onSelect(); }} className="flex-1 cursor-pointer p-3 text-left">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate font-semibold text-heading">{item.title}</span>
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); onFavorite(); }} className="shrink-0">
            {favorite ? <Star className="h-4 w-4 text-warning fill-warning" /> : <StarOff className="h-4 w-4 text-muted" />}
          </button>
        </div>
        <p className="mt-1 line-clamp-2 text-[11px] text-muted">{item.description}</p>
        <div className="mt-2 flex flex-wrap gap-1">{tags.slice(0, 2).map((t) => <Badge key={t} variant="default">{t}</Badge>)}</div>
        <div className="mt-2 rounded-lg bg-surface-muted/40 p-2 text-[11px] leading-snug text-subtle line-clamp-3 font-ethiopic" dangerouslySetInnerHTML={{ __html: (previewLang === "am" ? item.previewAm : item.previewEn).replace(/\n/g, "<br>") }} />
      </div>
      <div className="flex border-t border-border/40 p-2 gap-1">
        <Button size="sm" variant="ghost" className="flex-1" onClick={onPreview}><Eye className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="ghost" className="flex-1" onClick={onDuplicate}><Copy className="h-3.5 w-3.5" /></Button>
        <span className="flex items-center px-2 text-[10px] text-muted">{usage}×</span>
      </div>
    </div>
  );
}

function ListRow({ item, selected, favorite, usage, onSelect, onPreview, onFavorite }: {
  item: TemplateItem; selected: boolean; favorite: boolean; usage: number;
  onSelect: () => void; onPreview: () => void; onFavorite: () => void;
}) {
  return (
    <div className={cn("flex items-center gap-3 rounded-xl border p-3 transition", selected ? "border-primary/40 bg-primary/5" : "border-border bg-surface-muted/20 hover:border-primary/20")}>
      <button type="button" onClick={onFavorite} className="shrink-0">{favorite ? <Star className="h-4 w-4 text-warning fill-warning" /> : <StarOff className="h-4 w-4 text-muted" />}</button>
      <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
        <p className="font-semibold text-heading truncate">{item.title}</p>
        <p className="text-xs text-muted">{CATEGORY_LABELS[item.category] ?? item.category} · {usage} uses</p>
      </button>
      <Button size="sm" variant="ghost" onClick={onPreview}><Eye className="h-3.5 w-3.5" /></Button>
      <Pencil className="h-3.5 w-3.5 text-muted" />
    </div>
  );
}
