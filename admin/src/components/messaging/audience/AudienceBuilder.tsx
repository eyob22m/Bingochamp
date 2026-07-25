import { useCallback, useEffect, useMemo, useState } from "react";
import { Bookmark, BookmarkPlus, Loader2, Users } from "lucide-react";
import { api } from "../../../lib/api";
import { Button, Input, Label, Select } from "../../ui";
import {
  createEmptyGroup,
  estimateAudienceCount,
  groupFromBackendSegment,
  mapGroupToBackendSegment,
  summarizeGroup,
} from "./rules";
import { deleteSavedSegment, loadSavedSegments, upsertSavedSegment } from "./savedSegments";
import { RuleGroupEditor } from "./RuleGroupEditor";
import type { AudienceRuleGroup, BackendAudienceSegment, SavedAudienceSegment } from "./types";

export function AudienceBuilder({
  segment,
  onSegmentChange,
  onSizeChange,
  disabled,
}: {
  segment: BackendAudienceSegment;
  onSegmentChange: (segment: BackendAudienceSegment) => void;
  onSizeChange?: (size: number) => void;
  disabled?: boolean;
}) {
  const [root, setRoot] = useState<AudienceRuleGroup>(() => groupFromBackendSegment(segment));
  const [sizes, setSizes] = useState<Record<BackendAudienceSegment, number>>({
    all: 0,
    has_balance: 0,
    active_30d: 0,
    registered_7d: 0,
  });
  const [loadingSize, setLoadingSize] = useState(false);
  const [saved, setSaved] = useState<SavedAudienceSegment[]>(loadSavedSegments);
  const [saveName, setSaveName] = useState("");
  const [showSave, setShowSave] = useState(false);
  const [selectedSavedId, setSelectedSavedId] = useState("");

  const mappedSegment = useMemo(() => mapGroupToBackendSegment(root), [root]);
  const summary = useMemo(() => summarizeGroup(root), [root]);
  const estimate = useMemo(() => estimateAudienceCount(root, sizes), [root, sizes]);

  const refreshSizes = useCallback(async () => {
    setLoadingSize(true);
    try {
      const [all, bal, active, reg] = await Promise.all([
        api.broadcastAudience("all"),
        api.broadcastAudience("has_balance"),
        api.broadcastAudience("active_30d"),
        api.broadcastAudience("registered_7d"),
      ]);
      setSizes({
        all: all.audienceSize,
        has_balance: bal.audienceSize,
        active_30d: active.audienceSize,
        registered_7d: reg.audienceSize,
      });
    } finally {
      setLoadingSize(false);
    }
  }, []);

  useEffect(() => {
    void refreshSizes();
  }, [refreshSizes]);

  useEffect(() => {
    if (mappedSegment !== segment) onSegmentChange(mappedSegment);
  }, [mappedSegment, onSegmentChange, segment]);

  useEffect(() => {
    onSizeChange?.(estimate.count);
  }, [estimate.count, onSizeChange]);

  const handleSave = () => {
    if (!saveName.trim()) return;
    const entry: SavedAudienceSegment = {
      id: `seg_${Date.now()}`,
      name: saveName.trim(),
      root,
      mappedSegment,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setSaved(upsertSavedSegment(entry));
    setSaveName("");
    setShowSave(false);
  };

  const loadSaved = (id: string) => {
    const found = saved.find((s) => s.id === id);
    if (!found) return;
    setRoot(found.root);
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card backdrop-blur-sm">
      <div className="flex flex-col gap-3 border-b border-border/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Audience builder</p>
          <p className="text-[11px] text-subtle">Visual rules with nested AND / OR groups</p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2">
          {loadingSize ? (
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          ) : (
            <Users className="h-4 w-4 text-primary" />
          )}
          <div>
            <p className="text-lg font-bold tabular-nums text-heading">
              {estimate.exact ? "" : "~"}
              {estimate.count.toLocaleString()}
            </p>
            <p className="text-[10px] text-muted">
              {estimate.exact ? "players (live)" : "players (estimated)"}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4 p-4">
        <div className="rounded-xl border border-border/40 bg-surface-muted/15 px-3 py-2 text-sm leading-relaxed text-fg">
          {summary}
        </div>

        <RuleGroupEditor group={root} onChange={setRoot} disabled={disabled} />

        <div className="flex flex-wrap items-end gap-2 border-t border-border/40 pt-4">
          <div className="min-w-[180px] flex-1">
            <Label className="text-[10px]">Load saved segment</Label>
            <Select
              className="mt-1 text-xs"
              value={selectedSavedId}
              disabled={disabled || saved.length === 0}
              onChange={(e) => {
                setSelectedSavedId(e.target.value);
                if (e.target.value) loadSaved(e.target.value);
              }}
            >
              <option value="">{saved.length ? "Choose saved segment…" : "No saved segments"}</option>
              {saved.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </div>
          {selectedSavedId && (
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => {
              deleteSavedSegment(selectedSavedId);
              setSaved(loadSavedSegments());
              setSelectedSavedId("");
            }}>
              Delete
            </Button>
          )}
          {!showSave ? (
            <Button size="sm" variant="secondary" disabled={disabled} onClick={() => setShowSave(true)}>
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save segment
            </Button>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <Label className="text-[10px]">Segment name</Label>
                <Input className="mt-1 text-xs" value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="High-value actives" />
              </div>
              <Button size="sm" variant="primary" disabled={!saveName.trim()} onClick={handleSave}>
                <Bookmark className="h-3.5 w-3.5" />
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShowSave(false)}>Cancel</Button>
            </div>
          )}
          <Button size="sm" variant="ghost" onClick={() => { setRoot(createEmptyGroup()); }}>
            Clear rules
          </Button>
        </div>

        {!estimate.exact && (
          <p className="text-[11px] text-warning">
            Advanced filters are estimated client-side. Campaign delivery uses the closest supported segment ({mappedSegment.replace(/_/g, " ")}).
          </p>
        )}
      </div>
    </div>
  );
}
