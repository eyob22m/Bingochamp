import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, RotateCcw, Save, Search } from "lucide-react";
import { api } from "../lib/api";
import { useToast } from "../lib/toast";
import { usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Label,
  LoadingPage,
  PageHeader,
  Textarea,
} from "../components/ui";
import { cn } from "../lib/utils";

interface ContentEntryOverride {
  en?: string;
  am?: string;
  icon?: string;
}

interface CatalogGroup {
  id: string;
  label: string;
  keys: string[];
}

interface MiniAppContentPayload {
  groups: CatalogGroup[];
  defaults: { en: Record<string, string>; am: Record<string, string> };
  iconDefaults: Record<string, string>;
  labels: Record<string, string>;
  miniAppContent: { updatedAt: number; overrides: Record<string, ContentEntryOverride> };
}

type DraftOverrides = Record<string, ContentEntryOverride>;

const KEY_EXISTS_ERROR = "❌ Text key already exists. Please use a different key.";
const KEY_FORMAT = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;

function entryIsCustom(
  key: string,
  draft: DraftOverrides,
  defaults: { en: Record<string, string>; am: Record<string, string> },
  iconDefaults: Record<string, string>
): boolean {
  const o = draft[key];
  if (!o) return false;
  if (!(key in defaults.en)) return true;
  if (o.en?.trim() && o.en.trim() !== (defaults.en[key] ?? "")) return true;
  if (o.am?.trim() && o.am.trim() !== (defaults.am[key] ?? "")) return true;
  if (o.icon?.trim() && o.icon.trim() !== (iconDefaults[key] ?? "")) return true;
  return Boolean(o.en?.trim() || o.am?.trim() || o.icon?.trim());
}

function effectiveText(
  key: string,
  lang: "en" | "am",
  draft: DraftOverrides,
  defaults: { en: Record<string, string>; am: Record<string, string> }
): string {
  const o = draft[key];
  if (o) {
    const custom = lang === "en" ? o.en : o.am;
    if (custom !== undefined) return custom;
  }
  return defaults[lang][key] ?? "";
}

function effectiveIcon(
  key: string,
  draft: DraftOverrides,
  iconDefaults: Record<string, string>
): string {
  const o = draft[key];
  if (o && o.icon !== undefined) return o.icon;
  return iconDefaults[key] ?? "";
}

function isExistingKey(
  key: string,
  defaults: { en: Record<string, string>; am: Record<string, string> },
  draft: DraftOverrides
): boolean {
  return key in defaults.en || key in defaults.am || key in draft;
}

export function EditorPage() {
  const { push } = useToast();
  const { admin } = usePermissions();
  const canEdit = admin?.role === "super_admin";

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [payload, setPayload] = useState<MiniAppContentPayload | null>(null);
  const [draft, setDraft] = useState<DraftOverrides>({});
  const [saved, setSaved] = useState<DraftOverrides>({});
  const [groupId, setGroupId] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [showCustomOnly, setShowCustomOnly] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newEn, setNewEn] = useState("");
  const [newAm, setNewAm] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    void api
      .miniAppContent()
      .then((data) => {
        const p = data as unknown as MiniAppContentPayload;
        setPayload(p);
        setDraft(p.miniAppContent.overrides);
        setSaved(p.miniAppContent.overrides);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);

  const catalogKeys = useMemo(() => {
    if (!payload) return [] as string[];
    return payload.groups.filter((g) => g.id !== "custom").flatMap((g) => g.keys);
  }, [payload]);

  const addedKeys = useMemo(() => {
    if (!payload) return [] as string[];
    const defaults = payload.defaults.en;
    return Object.keys(draft)
      .filter((k) => !(k in defaults))
      .sort();
  }, [payload, draft]);

  const groupsWithCustom = useMemo(() => {
    if (!payload) return [] as CatalogGroup[];
    const base = payload.groups.filter((g) => g.id !== "custom");
    if (addedKeys.length === 0) return base;
    return [...base, { id: "custom", label: "Custom (added)", keys: addedKeys }];
  }, [payload, addedKeys]);

  const visibleKeys = useMemo(() => {
    if (!payload) return [];
    const base =
      groupId === "all"
        ? [...new Set([...catalogKeys, ...addedKeys])]
        : groupId === "custom"
          ? addedKeys
          : groupsWithCustom.find((g) => g.id === groupId)?.keys ?? [];
    const q = query.trim().toLowerCase();
    return base.filter((key) => {
      if (showCustomOnly && !entryIsCustom(key, draft, payload.defaults, payload.iconDefaults)) {
        return false;
      }
      if (!q) return true;
      const label = payload.labels[key] ?? key;
      const en = effectiveText(key, "en", draft, payload.defaults);
      const am = effectiveText(key, "am", draft, payload.defaults);
      return (
        key.toLowerCase().includes(q) ||
        label.toLowerCase().includes(q) ||
        en.toLowerCase().includes(q) ||
        am.toLowerCase().includes(q)
      );
    });
  }, [payload, groupId, query, draft, showCustomOnly, catalogKeys, addedKeys, groupsWithCustom]);

  const customCount = useMemo(() => {
    if (!payload) return 0;
    return [...new Set([...catalogKeys, ...addedKeys])].filter((key) =>
      entryIsCustom(key, draft, payload.defaults, payload.iconDefaults)
    ).length;
  }, [payload, draft, catalogKeys, addedKeys]);

  const patchKey = (key: string, patch: Partial<ContentEntryOverride>) => {
    setDraft((prev) => {
      const next = { ...prev };
      const merged = { ...next[key], ...patch };
      if (!merged.en?.trim() && !merged.am?.trim() && !merged.icon?.trim()) {
        delete next[key];
        return next;
      }
      next[key] = merged;
      return next;
    });
  };

  const resetKey = (key: string) => {
    setDraft((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const resetAll = () => setDraft({});

  const addNewText = () => {
    if (!payload || !canEdit) return;
    setAddError(null);
    const key = newKey.trim();
    if (!key) {
      setAddError("Text key is required.");
      return;
    }
    if (!KEY_FORMAT.test(key)) {
      setAddError("Key must start with a letter and use only letters, numbers, and underscores.");
      return;
    }
    if (isExistingKey(key, payload.defaults, draft)) {
      setAddError(KEY_EXISTS_ERROR);
      push("error", KEY_EXISTS_ERROR);
      return;
    }
    if (!newEn.trim() && !newAm.trim()) {
      setAddError("Enter at least an English or Amharic translation.");
      return;
    }
    setDraft((prev) => ({
      ...prev,
      [key]: {
        ...(newEn.trim() ? { en: newEn.trim() } : {}),
        ...(newAm.trim() ? { am: newAm.trim() } : {}),
      },
    }));
    setNewKey("");
    setNewEn("");
    setNewAm("");
    setShowAddForm(false);
    setGroupId("custom");
    push("success", `Added text key “${key}”. Save changes to publish to players.`);
  };

  const save = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      await api.updateSettings({ miniAppContent: { overrides: draft } });
      setSaved(draft);
      push("success", "Mini app content saved — players see updates within ~20 seconds");
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !payload) return <LoadingPage />;
  if (loadError && !payload) {
    return <ErrorState message={loadError} onRetry={load} />;
  }
  if (!payload) return null;

  const allCount = new Set([...catalogKeys, ...addedKeys]).size;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Editor"
        description="Manage mini app text (English & Amharic) and icons. Add new keys for custom copy — saved to the database and available to the player app immediately."
        action={
          canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setShowAddForm((v) => !v);
                  setAddError(null);
                }}
              >
                <Plus className="h-4 w-4" />
                Add New Text
              </Button>
              <Button variant="secondary" size="sm" onClick={resetAll} disabled={!dirty || saving}>
                <RotateCcw className="h-4 w-4" />
                Reset all
              </Button>
              <Button size="sm" loading={saving} disabled={!dirty} onClick={() => void save()}>
                <Save className="h-4 w-4" />
                Save changes
              </Button>
            </div>
          ) : undefined
        }
      />

      {!canEdit && (
        <p className="rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
          View only — only super admins can edit mini app content.
        </p>
      )}

      {showAddForm && canEdit && (
        <Card title="Add New Text" subtitle="Create a unique key with Amharic and English translations">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <Label>Text Key (unique identifier)</Label>
              <Input
                className="mt-1 font-mono"
                placeholder="e.g. promoBannerTitle"
                value={newKey}
                onChange={(e) => {
                  setNewKey(e.target.value);
                  setAddError(null);
                }}
              />
            </div>
            <div className="sm:col-span-1">
              <Label>English translation</Label>
              <Textarea
                className="mt-1 min-h-[72px] text-sm"
                value={newEn}
                onChange={(e) => setNewEn(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Amharic translation</Label>
              <Textarea
                className="mt-1 min-h-[72px] font-ethiopic text-sm"
                value={newAm}
                onChange={(e) => setNewAm(e.target.value)}
              />
            </div>
          </div>
          {addError && <p className="mt-3 text-sm font-semibold text-red-500">{addError}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" onClick={addNewText}>
              <Plus className="h-4 w-4" />
              Add to editor
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowAddForm(false);
                setAddError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input
            className="pl-9"
            placeholder="Search keys or text…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={showCustomOnly}
            onChange={(e) => setShowCustomOnly(e.target.checked)}
          />
          Customized only ({customCount})
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={cn(
            "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
            groupId === "all"
              ? "border-primary/40 bg-primary/10 text-primary"
              : "border-border text-muted hover:text-fg"
          )}
          onClick={() => setGroupId("all")}
        >
          All ({allCount})
        </button>
        {groupsWithCustom.map((g) => (
          <button
            key={g.id}
            type="button"
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
              groupId === g.id
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border text-muted hover:text-fg"
            )}
            onClick={() => setGroupId(g.id)}
          >
            {g.label} ({g.keys.length})
          </button>
        ))}
      </div>

      <Card
        title="Text & icons"
        subtitle={`${visibleKeys.length} item(s) · last saved ${payload.miniAppContent.updatedAt ? new Date(payload.miniAppContent.updatedAt).toLocaleString() : "never"}`}
      >
        <div className="space-y-4">
          {visibleKeys.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No matching content keys.</p>
          ) : (
            visibleKeys.map((key) => {
              const customized = entryIsCustom(key, draft, payload.defaults, payload.iconDefaults);
              const isAdded = !(key in payload.defaults.en);
              const iconVal = effectiveIcon(key, draft, payload.iconDefaults);
              return (
                <div
                  key={key}
                  className="rounded-xl border border-border bg-surface-elevated/50 p-4"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-heading">
                        {payload.labels[key] ?? key}
                      </p>
                      <p className="font-mono text-xs text-subtle">{key}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isAdded ? <Badge variant="success">Added</Badge> : null}
                      {customized && !isAdded ? <Badge variant="info">Customized</Badge> : null}
                      {canEdit ? (
                        <Button variant="ghost" size="sm" onClick={() => resetKey(key)}>
                          {isAdded ? "Remove" : "Reset"}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid gap-3 lg:grid-cols-[1fr_1fr_5rem]">
                    <div>
                      <Label>English</Label>
                      <Textarea
                        className="mt-1 min-h-[72px] font-ethiopic text-sm"
                        value={effectiveText(key, "en", draft, payload.defaults)}
                        readOnly={!canEdit}
                        onChange={(e) => patchKey(key, { en: e.target.value })}
                      />
                      {!isAdded && (
                        <p className="mt-1 truncate text-xs text-subtle">
                          Default: {payload.defaults.en[key] ?? "—"}
                        </p>
                      )}
                    </div>
                    <div>
                      <Label>Amharic</Label>
                      <Textarea
                        className="mt-1 min-h-[72px] font-ethiopic text-sm"
                        value={effectiveText(key, "am", draft, payload.defaults)}
                        readOnly={!canEdit}
                        onChange={(e) => patchKey(key, { am: e.target.value })}
                      />
                      {!isAdded && (
                        <p className="mt-1 truncate text-xs text-subtle">
                          Default: {payload.defaults.am[key] ?? "—"}
                        </p>
                      )}
                    </div>
                    <div>
                      <Label>Icon</Label>
                      <Input
                        className="mt-1 text-center text-xl"
                        value={iconVal}
                        maxLength={4}
                        placeholder="—"
                        readOnly={!canEdit}
                        onChange={(e) => patchKey(key, { icon: e.target.value })}
                      />
                      <p className="mt-2 text-center text-2xl" aria-hidden>
                        {iconVal || "·"}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
