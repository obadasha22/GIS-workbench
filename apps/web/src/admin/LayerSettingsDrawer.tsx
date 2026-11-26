import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  Clipboard,
  ClipboardCheck,
  History,
  Lock,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  CRS_SOURCES,
  FIELD_SCHEMA_TYPES,
  GEOMETRY_TYPES,
  HATCH_PATTERNS,
  MAP_LAYER_KINDS,
  OUTLINE_STYLES,
  REVIEW_STATUSES,
  type CrsSource,
  type FieldSchemaItem,
  type FieldSchemaType,
  type GeometryType,
  type GisHistoryEntry,
  type HatchPattern,
  type Layer,
  type LayerGroup,
  type LayerInput,
  type LayerMetadata,
  type LayerStyle,
  type MapLayerKind,
  type OutlineStyle,
  type ReviewStatus,
  type ThematicRule,
} from "@damascus/shared";
import { gisNumberLocale } from "@damascus/ui";
import { inferFieldSchemaFromFeatures } from "../lib/field-schema";
import { GisLayersError, type GisLayersApi } from "./data/gis-layers";
import { Button, Field, FormMessage, inputClass } from "./ui";
import ConflictResolverModal, {
  buildConflictDiff,
  type ConflictDiffRow,
} from "../components/ConflictResolverModal";

export interface LayerSettingsDrawerProps {
  open: boolean;
  /** `null` when creating a new layer. */
  layer: Layer | null;
  groups: LayerGroup[];
  client: GisLayersApi;
  canEdit: boolean;
  canPublish: boolean;
  defaultGroupId?: string | null;
  onClose: () => void;
  onSaved: (saved: Layer) => void;
}

type TabKey = "general" | "schema" | "symbology" | "history";

const STYLE_CLIPBOARD_KEY = "gis.admin.layerStyleClipboard.v1";

interface LayerDraft {
  id: string;
  version: number;
  name: string;
  description: string;
  groupId: string;
  kind: MapLayerKind;
  color: string;
  zIndex: number;
  crsSource: CrsSource | "";
  minZoom: string;
  maxZoom: string;
  locked: boolean;
  strictSchema: boolean;
  published: boolean;
  reviewStatus: ReviewStatus;
  reviewNote: string;
  metadata: LayerMetadata;
  fieldSchema: FieldSchemaItem[];
  style: LayerStyle;
}

function toDraft(layer: Layer | null, defaultGroupId?: string | null): LayerDraft {
  if (!layer) {
    return {
      id: crypto.randomUUID(),
      version: 0,
      name: "",
      description: "",
      groupId: defaultGroupId ?? "",
      kind: "general",
      color: "#037E87",
      zIndex: 0,
      crsSource: "EPSG:4326",
      minZoom: "",
      maxZoom: "",
      locked: false,
      strictSchema: false,
      published: false,
      reviewStatus: "draft",
      reviewNote: "",
      metadata: {},
      fieldSchema: [],
      style: { fillOpacity: 0.25, outlineWidth: 2, outlineStyle: "solid", hatch: "none" },
    };
  }
  return {
    id: layer.id,
    version: layer.version,
    name: layer.name,
    description: layer.description ?? "",
    groupId: layer.groupId ?? "",
    kind: layer.kind,
    color: layer.color,
    zIndex: layer.zIndex ?? 0,
    crsSource: layer.crsSource ?? "",
    minZoom: layer.minZoom !== null && layer.minZoom !== undefined ? String(layer.minZoom) : "",
    maxZoom: layer.maxZoom !== null && layer.maxZoom !== undefined ? String(layer.maxZoom) : "",
    locked: layer.locked ?? false,
    strictSchema: layer.strictSchema ?? false,
    published: layer.published,
    reviewStatus: layer.reviewStatus ?? "draft",
    reviewNote: layer.reviewNote ?? "",
    metadata: { ...(layer.metadata ?? {}) },
    fieldSchema: (layer.fieldSchema ?? []).map((f) => ({
      ...f,
      options: f.options ? [...f.options] : undefined,
    })),
    style: {
      ...(layer.style ?? {}),
      rules: layer.style?.rules ? layer.style.rules.map((r) => ({ ...r })) : undefined,
    },
  };
}

function buildPayload(draft: LayerDraft, overrideVersion?: number): LayerInput {
  const minZoom = draft.minZoom.trim() === "" ? null : Number(draft.minZoom);
  const maxZoom = draft.maxZoom.trim() === "" ? null : Number(draft.maxZoom);

  const cleanMeta: LayerMetadata = {};
  if (draft.metadata.source?.trim()) cleanMeta.source = draft.metadata.source.trim();
  if (draft.metadata.captureDate?.trim()) cleanMeta.captureDate = draft.metadata.captureDate.trim();
  if (
    draft.metadata.accuracyMeters !== undefined &&
    Number.isFinite(draft.metadata.accuracyMeters)
  ) {
    cleanMeta.accuracyMeters = draft.metadata.accuracyMeters;
  }
  if (draft.metadata.notes?.trim()) cleanMeta.notes = draft.metadata.notes.trim();
  if (draft.metadata.allowedGeometries && draft.metadata.allowedGeometries.length > 0) {
    cleanMeta.allowedGeometries = draft.metadata.allowedGeometries;
  }
  if (draft.metadata.preventOverlap) cleanMeta.preventOverlap = true;

  const cleanStyle: LayerStyle = {};
  if (draft.style.color) cleanStyle.color = draft.style.color;
  if (draft.style.fillOpacity !== undefined) cleanStyle.fillOpacity = draft.style.fillOpacity;
  if (draft.style.outlineColor) cleanStyle.outlineColor = draft.style.outlineColor;
  if (draft.style.outlineWidth !== undefined) cleanStyle.outlineWidth = draft.style.outlineWidth;
  if (draft.style.outlineStyle) cleanStyle.outlineStyle = draft.style.outlineStyle;
  if (draft.style.hatch) cleanStyle.hatch = draft.style.hatch;
  if (draft.style.useCustomBuildingColor) cleanStyle.useCustomBuildingColor = true;
  if (draft.style.labelField?.trim()) cleanStyle.labelField = draft.style.labelField.trim();
  if (draft.style.colorBy?.trim()) cleanStyle.colorBy = draft.style.colorBy.trim();
  const validRules = (draft.style.rules ?? []).filter((r) => r.value.trim().length > 0);
  if (validRules.length > 0) cleanStyle.rules = validRules;

  const cleanFields = draft.fieldSchema
    .filter((f) => f.key.trim().length > 0)
    .map((f) => ({
      key: f.key.trim(),
      labelAr: f.labelAr.trim() || f.key.trim(),
      labelEn: f.labelEn.trim() || f.key.trim(),
      type: f.type,
      ...(f.required ? { required: true } : {}),
      ...(f.type === "select" ? { options: (f.options ?? []).filter(Boolean) } : {}),
      showToClients: Boolean(f.showToClients),
      ...(f.defaultValue !== undefined && f.defaultValue !== ""
        ? { defaultValue: f.defaultValue }
        : {}),
    }));

  return {
    name: draft.name.trim(),
    color: draft.color,
    kind: draft.kind,
    published: draft.published,
    groupId: draft.groupId || null,
    zIndex: Number.isFinite(draft.zIndex) ? Math.trunc(draft.zIndex) : 0,
    style: cleanStyle,
    crsSource: draft.crsSource || null,
    description: draft.description.trim() || null,
    fieldSchema: cleanFields,
    metadata: cleanMeta,
    locked: draft.locked,
    strictSchema: draft.strictSchema,
    minZoom: minZoom !== null && Number.isFinite(minZoom) ? Math.trunc(minZoom) : null,
    maxZoom: maxZoom !== null && Number.isFinite(maxZoom) ? Math.trunc(maxZoom) : null,
    reviewStatus: draft.reviewStatus,
    reviewNote: draft.reviewNote.trim() || null,
    version: overrideVersion ?? draft.version,
  };
}

export default function LayerSettingsDrawer({
  open,
  layer,
  groups,
  client,
  canEdit,
  canPublish,
  defaultGroupId,
  onClose,
  onSaved,
}: LayerSettingsDrawerProps) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<TabKey>("general");
  const [draft, setDraft] = useState<LayerDraft>(() => toDraft(layer, defaultGroupId));
  const [saving, setSaving] = useState(false);
  const [inferring, setInferring] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [copiedStyle, setCopiedStyle] = useState(false);
  const [history, setHistory] = useState<GisHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [conflict, setConflict] = useState<{
    serverLayer: Layer;
    rows: ConflictDiffRow[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(toDraft(layer, defaultGroupId));
    setTab("general");
    setMessage(null);
    setConflict(null);
  }, [open, layer, defaultGroupId]);

  useEffect(() => {
    if (!open || tab !== "history" || !layer) return;
    let live = true;
    setHistoryLoading(true);
    void client
      .getHistory({ entityType: "layer", entityId: layer.id, limit: 50 })
      .then((entries) => {
        if (live) setHistory(entries);
      })
      .catch(() => {
        if (live) setHistory([]);
      })
      .finally(() => {
        if (live) setHistoryLoading(false);
      });
    return () => {
      live = false;
    };
  }, [open, tab, layer, client]);

  if (!open) return null;

  const isLockedForUser = Boolean(layer?.locked && !canPublish);
  const readOnly = !canEdit || isLockedForUser;

  async function submitSave(overrideVersion?: number) {
    if (!draft.name.trim()) {
      setMessage({ tone: "error", text: t("admin.errors.invalid_input") });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const payload = buildPayload(draft, overrideVersion);
      const saved = await client.saveLayer(draft.id, payload);
      setConflict(null);
      setDraft(toDraft(saved));
      setMessage({ tone: "ok", text: t("layers.settings.saved") });
      onSaved(saved);
    } catch (err) {
      if (err instanceof GisLayersError && err.code === "conflict") {
        try {
          const catalog = await client.getCatalog();
          const serverLayer = catalog.layers.find((l) => l.id === draft.id);
          if (serverLayer) {
            const localPayload = buildPayload(draft);
            const rows = buildConflictDiff(
              {
                name: localPayload.name,
                kind: localPayload.kind,
                color: localPayload.color,
                published: localPayload.published,
                locked: localPayload.locked,
                reviewStatus: localPayload.reviewStatus,
                description: localPayload.description,
                zIndex: localPayload.zIndex,
                minZoom: localPayload.minZoom,
                maxZoom: localPayload.maxZoom,
              },
              {
                name: serverLayer.name,
                kind: serverLayer.kind,
                color: serverLayer.color,
                published: serverLayer.published,
                locked: serverLayer.locked,
                reviewStatus: serverLayer.reviewStatus,
                description: serverLayer.description ?? null,
                zIndex: serverLayer.zIndex,
                minZoom: serverLayer.minZoom ?? null,
                maxZoom: serverLayer.maxZoom ?? null,
              },
            );
            setConflict({ serverLayer, rows });
            return;
          }
        } catch {
          // Fall back to standard error banner below.
        }
      }
      const code = err instanceof GisLayersError ? err.code : "invalid_input";
      setMessage({
        tone: "error",
        text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.invalid_input") }),
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleAutoInferSchema() {
    if (!layer) return;
    setInferring(true);
    setMessage(null);
    try {
      const page = await client.listFeatures({ layerId: layer.id, limit: 500 });
      const inferred = inferFieldSchemaFromFeatures(page.features);
      if (inferred.length === 0) {
        setMessage({ tone: "ok", text: t("layers.schema.inferEmpty") });
        return;
      }
      const existingKeys = new Set(draft.fieldSchema.map((f) => f.key));
      const added = inferred.filter((f) => !existingKeys.has(f.key));
      setDraft((prev) => ({
        ...prev,
        fieldSchema: [...prev.fieldSchema, ...added].slice(0, 50),
      }));
      setMessage({
        tone: "ok",
        text: t("layers.schema.inferredCount", { count: added.length }),
      });
    } catch (err) {
      const code = err instanceof GisLayersError ? err.code : "storage_unavailable";
      setMessage({
        tone: "error",
        text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.storage_unavailable") }),
      });
    } finally {
      setInferring(false);
    }
  }

  function addSchemaField() {
    setDraft((prev) => ({
      ...prev,
      fieldSchema: [
        ...prev.fieldSchema,
        {
          key: "",
          labelAr: "",
          labelEn: "",
          type: "text",
          showToClients: false,
        },
      ],
    }));
  }

  function updateSchemaField(index: number, patch: Partial<FieldSchemaItem>) {
    setDraft((prev) => ({
      ...prev,
      fieldSchema: prev.fieldSchema.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  }

  function moveSchemaField(index: number, delta: -1 | 1) {
    setDraft((prev) => {
      const next = [...prev.fieldSchema];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return { ...prev, fieldSchema: next };
    });
  }

  function removeSchemaField(index: number) {
    setDraft((prev) => ({
      ...prev,
      fieldSchema: prev.fieldSchema.filter((_, i) => i !== index),
    }));
  }

  function toggleGeometryType(gType: GeometryType) {
    setDraft((prev) => {
      const cur = prev.metadata.allowedGeometries ?? [];
      const next = cur.includes(gType) ? cur.filter((x) => x !== gType) : [...cur, gType];
      return {
        ...prev,
        metadata: {
          ...prev.metadata,
          allowedGeometries: next.length > 0 ? next : undefined,
        },
      };
    });
  }

  function copyStyle() {
    const payload = JSON.stringify({ color: draft.color, style: draft.style });
    try {
      localStorage.setItem(STYLE_CLIPBOARD_KEY, payload);
    } catch {
      // Ignore blocked storage.
    }
    void navigator.clipboard?.writeText(payload).catch(() => undefined);
    setCopiedStyle(true);
    setTimeout(() => setCopiedStyle(false), 1800);
  }

  function pasteStyle() {
    try {
      const raw = localStorage.getItem(STYLE_CLIPBOARD_KEY);
      if (!raw) {
        setMessage({ tone: "error", text: t("layers.symbology.noCopiedStyle") });
        return;
      }
      const parsed = JSON.parse(raw) as { color?: string; style?: LayerStyle };
      setDraft((prev) => ({
        ...prev,
        color: typeof parsed.color === "string" ? parsed.color : prev.color,
        style: parsed.style ? { ...prev.style, ...parsed.style } : prev.style,
      }));
      setMessage({ tone: "ok", text: t("layers.symbology.stylePasted") });
    } catch {
      setMessage({ tone: "error", text: t("layers.symbology.noCopiedStyle") });
    }
  }

  function addThematicRule() {
    const nextRule: ThematicRule = { value: "", label: "", color: "#037E87", fillOpacity: 0.4 };
    setDraft((prev) => ({
      ...prev,
      style: { ...prev.style, rules: [...(prev.style.rules ?? []), nextRule] },
    }));
  }

  function updateThematicRule(index: number, patch: Partial<ThematicRule>) {
    setDraft((prev) => ({
      ...prev,
      style: {
        ...prev.style,
        rules: (prev.style.rules ?? []).map((r, i) => (i === index ? { ...r, ...patch } : r)),
      },
    }));
  }

  function removeThematicRule(index: number) {
    setDraft((prev) => ({
      ...prev,
      style: {
        ...prev.style,
        rules: (prev.style.rules ?? []).filter((_, i) => i !== index),
      },
    }));
  }

  async function handleRestore(entry: GisHistoryEntry) {
    if (!window.confirm(t("layers.history.restoreConfirm", { version: entry.version }))) return;
    setRestoringId(entry.id);
    setMessage(null);
    try {
      const res = await client.restoreHistory(entry.id);
      const restoredLayer = res.record as unknown as Layer;
      setDraft(toDraft(restoredLayer));
      setMessage({ tone: "ok", text: t("layers.history.restored") });
      onSaved(restoredLayer);
    } catch (err) {
      const code = err instanceof GisLayersError ? err.code : "access_denied";
      setMessage({
        tone: "error",
        text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.access_denied") }),
      });
    } finally {
      setRestoringId(null);
    }
  }

  const tabs: { key: TabKey; icon: typeof Settings2; label: string; hideForNew?: boolean }[] = [
    { key: "general", icon: Settings2, label: t("layers.settings.tabs.general") },
    { key: "schema", icon: Table2, label: t("layers.settings.tabs.schema") },
    { key: "symbology", icon: Palette, label: t("layers.settings.tabs.symbology") },
    { key: "history", icon: History, label: t("layers.settings.tabs.history"), hideForNew: true },
  ];

  const allowedStatuses: readonly ReviewStatus[] = canPublish
    ? REVIEW_STATUSES
    : draft.reviewStatus === "approved"
      ? ["approved"]
      : ["draft", "in_review", "changes_requested"];

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(layer ? "layers.settings.titleEdit" : "layers.settings.titleNew")}
        data-testid="layer-settings-drawer"
        className="fixed inset-0 z-50 flex justify-end bg-black/45"
      >
        <div className="solid-panel flex h-full w-full max-w-2xl flex-col border-s border-line-strong bg-surface-raised">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="size-3.5 shrink-0 rounded-[2px] border border-line"
                style={{ background: draft.color }}
                aria-hidden="true"
              />
              <h2 className="truncate text-base font-bold text-ink">
                {layer ? layer.name : t("layers.settings.titleNew")}
              </h2>
              {draft.locked && (
                <span className="inline-flex items-center gap-1 rounded-[2px] bg-warn-subtle px-2.5 py-0.5 text-sm font-bold text-warn">
                  <Lock className="size-3.5" aria-hidden="true" />
                  {t("layers.badges.locked")}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("admin.close")}
              className="flex size-8 items-center justify-center rounded-[4px] text-ink-muted hover:bg-surface hover:text-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* Tab Strip */}
          <div className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-3 py-2">
            {tabs
              .filter((item) => !item.hideForNew || Boolean(layer))
              .map(({ key, icon: Icon, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-sm font-bold transition-colors ${
                    tab === key
                      ? "bg-primary-subtle text-primary-strong"
                      : "text-ink-muted hover:bg-surface-elevated hover:text-ink"
                  }`}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {isLockedForUser && (
              <FormMessage tone="error">{t("layers.settings.lockedNotice")}</FormMessage>
            )}
            {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}

            {/* TAB 1: GENERAL & GOVERNANCE */}
            {tab === "general" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label={t("map.name")}>
                    <input
                      type="text"
                      maxLength={100}
                      disabled={readOnly}
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label={t("map.layerKind.label")}>
                    <select
                      disabled={readOnly}
                      value={draft.kind}
                      onChange={(e) => setDraft({ ...draft, kind: e.target.value as MapLayerKind })}
                      className={inputClass}
                    >
                      {MAP_LAYER_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {t(`map.layerKind.${k}`, { defaultValue: k })}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <Field label={t("layers.settings.description")}>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    disabled={readOnly}
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    className={inputClass}
                  />
                </Field>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label={t("layers.settings.folder")}>
                    <select
                      disabled={readOnly}
                      value={draft.groupId}
                      onChange={(e) => setDraft({ ...draft, groupId: e.target.value })}
                      className={inputClass}
                    >
                      <option value="">{t("layers.ungrouped")}</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("layers.settings.crsSource")}>
                    <select
                      disabled={readOnly}
                      value={draft.crsSource}
                      onChange={(e) =>
                        setDraft({ ...draft, crsSource: e.target.value as CrsSource | "" })
                      }
                      className={inputClass}
                    >
                      <option value="">—</option>
                      {CRS_SOURCES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("layers.settings.zIndex")}>
                    <input
                      type="number"
                      dir="ltr"
                      disabled={readOnly}
                      value={draft.zIndex}
                      onChange={(e) => setDraft({ ...draft, zIndex: Number(e.target.value) || 0 })}
                      className={inputClass}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label={t("layers.settings.minZoom")}>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      max={22}
                      disabled={readOnly}
                      value={draft.minZoom}
                      onChange={(e) => setDraft({ ...draft, minZoom: e.target.value })}
                      placeholder="0"
                      className={inputClass}
                    />
                  </Field>
                  <Field label={t("layers.settings.maxZoom")}>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      max={22}
                      disabled={readOnly}
                      value={draft.maxZoom}
                      onChange={(e) => setDraft({ ...draft, maxZoom: e.target.value })}
                      placeholder="22"
                      className={inputClass}
                    />
                  </Field>
                </div>

                {/* Governance block */}
                <div className="rounded-[4px] border border-line bg-surface p-3 space-y-3">
                  <h3 className="text-sm font-bold text-ink">{t("layers.settings.governance")}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label={t("layers.settings.reviewStatus")}>
                      <select
                        disabled={readOnly || (!canPublish && draft.reviewStatus === "approved")}
                        value={draft.reviewStatus}
                        onChange={(e) =>
                          setDraft({ ...draft, reviewStatus: e.target.value as ReviewStatus })
                        }
                        className={inputClass}
                      >
                        {allowedStatuses.map((s) => (
                          <option key={s} value={s}>
                            {t(`admin.status.${s}`)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t("layers.settings.reviewNote")}>
                      <input
                        type="text"
                        maxLength={500}
                        disabled={readOnly}
                        value={draft.reviewNote}
                        onChange={(e) => setDraft({ ...draft, reviewNote: e.target.value })}
                        className={inputClass}
                      />
                    </Field>
                  </div>

                  <div className="space-y-2 text-sm text-ink">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={draft.published}
                        disabled={!canPublish}
                        onChange={(e) => setDraft({ ...draft, published: e.target.checked })}
                        className="mt-1 accent-primary"
                      />
                      <span>
                        <span className="font-bold">{t("map.published")}</span>
                        <span className="block text-sm text-ink-muted">
                          {t(canPublish ? "map.publishedHint" : "map.publishNeedsSupervisor")}
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={draft.locked}
                        disabled={!canPublish}
                        onChange={(e) => setDraft({ ...draft, locked: e.target.checked })}
                        className="mt-1 accent-primary"
                      />
                      <span>
                        <span className="font-bold">{t("layers.settings.lockLayer")}</span>
                        <span className="block text-sm text-ink-muted">
                          {t("layers.settings.lockHint")}
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={draft.strictSchema}
                        disabled={readOnly}
                        onChange={(e) => setDraft({ ...draft, strictSchema: e.target.checked })}
                        className="mt-1 accent-primary"
                      />
                      <span>
                        <span className="font-bold">{t("layers.settings.strictSchema")}</span>
                        <span className="block text-sm text-ink-muted">
                          {t("layers.settings.strictSchemaHint")}
                        </span>
                      </span>
                    </label>
                  </div>
                </div>

                {/* ISO-lite Metadata */}
                <div className="rounded-[4px] border border-line bg-surface p-3 space-y-3">
                  <h3 className="text-sm font-bold text-ink">{t("layers.settings.metadata")}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label={t("layers.metadata.source")}>
                      <input
                        type="text"
                        maxLength={240}
                        disabled={readOnly}
                        value={draft.metadata.source ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            metadata: { ...draft.metadata, source: e.target.value },
                          })
                        }
                        className={inputClass}
                      />
                    </Field>
                    <Field label={t("layers.metadata.captureDate")}>
                      <input
                        type="date"
                        dir="ltr"
                        disabled={readOnly}
                        value={(draft.metadata.captureDate ?? "").slice(0, 10)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            metadata: { ...draft.metadata, captureDate: e.target.value },
                          })
                        }
                        className={inputClass}
                      />
                    </Field>
                    <Field label={t("layers.metadata.accuracyMeters")}>
                      <input
                        type="number"
                        dir="ltr"
                        min={0}
                        max={10000}
                        step="0.01"
                        disabled={readOnly}
                        value={draft.metadata.accuracyMeters ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            metadata: {
                              ...draft.metadata,
                              accuracyMeters:
                                e.target.value === "" ? undefined : Number(e.target.value),
                            },
                          })
                        }
                        className={inputClass}
                      />
                    </Field>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-sm font-bold text-ink-muted">
                      {t("layers.metadata.allowedGeometries")}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {GEOMETRY_TYPES.map((gType) => {
                        const checked = draft.metadata.allowedGeometries?.includes(gType) ?? false;
                        return (
                          <label
                            key={gType}
                            className="inline-flex items-center gap-1.5 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm text-ink"
                          >
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={checked}
                              onChange={() => toggleGeometryType(gType)}
                              className="accent-primary"
                            />
                            <span>{t(`map.kinds.${gType}`, { defaultValue: gType })}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={Boolean(draft.metadata.preventOverlap)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          metadata: { ...draft.metadata, preventOverlap: e.target.checked },
                        })
                      }
                      className="accent-primary"
                    />
                    <span>{t("layers.metadata.preventOverlap")}</span>
                  </label>

                  <Field label={t("layers.metadata.notes")}>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      disabled={readOnly}
                      value={draft.metadata.notes ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          metadata: { ...draft.metadata, notes: e.target.value },
                        })
                      }
                      className={inputClass}
                    />
                  </Field>
                </div>
              </div>
            )}

            {/* TAB 2: FIELD SCHEMA BUILDER */}
            {tab === "schema" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-ink-muted">{t("layers.schema.intro")}</p>
                  {!readOnly && (
                    <div className="flex flex-wrap gap-2">
                      {layer && (
                        <Button
                          onClick={() => void handleAutoInferSchema()}
                          disabled={inferring}
                          className="text-sm py-1.5"
                        >
                          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                          {t(inferring ? "layers.schema.inferring" : "layers.schema.autoInfer")}
                        </Button>
                      )}
                      <Button
                        tone="primary"
                        onClick={addSchemaField}
                        disabled={draft.fieldSchema.length >= 50}
                        className="text-sm py-1.5"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {t("layers.schema.addField")}
                      </Button>
                    </div>
                  )}
                </div>

                {draft.fieldSchema.length === 0 ? (
                  <p className="rounded-[4px] border border-dashed border-line bg-surface p-4 text-center text-sm text-ink-muted">
                    {t("layers.schema.empty")}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {draft.fieldSchema.map((field, idx) => (
                      <div
                        key={idx}
                        className="rounded-[4px] border border-line bg-surface p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-bold text-ink-muted">
                            #{idx + 1} {field.key || t("layers.schema.newField")}
                          </span>
                          {!readOnly && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveSchemaField(idx, -1)}
                                aria-label={t("layers.schema.moveUp")}
                                className="rounded p-1 text-ink-muted hover:bg-surface-elevated disabled:opacity-30"
                              >
                                <ArrowUp className="size-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === draft.fieldSchema.length - 1}
                                onClick={() => moveSchemaField(idx, 1)}
                                aria-label={t("layers.schema.moveDown")}
                                className="rounded p-1 text-ink-muted hover:bg-surface-elevated disabled:opacity-30"
                              >
                                <ArrowDown className="size-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSchemaField(idx)}
                                aria-label={t("layers.schema.removeField")}
                                className="rounded p-1 text-ink-muted hover:bg-danger-subtle hover:text-danger"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <Field label={t("layers.schema.key")}>
                            <input
                              type="text"
                              dir="ltr"
                              maxLength={64}
                              disabled={readOnly}
                              value={field.key}
                              onChange={(e) => updateSchemaField(idx, { key: e.target.value })}
                              placeholder="plot_number"
                              className={inputClass}
                            />
                          </Field>
                          <Field label={t("layers.schema.type")}>
                            <select
                              disabled={readOnly}
                              value={field.type}
                              onChange={(e) => {
                                const nextType = e.target.value as FieldSchemaType;
                                updateSchemaField(idx, {
                                  type: nextType,
                                  ...(nextType === "select" &&
                                  (!field.options || !field.options.length)
                                    ? { options: ["Option 1"] }
                                    : {}),
                                });
                              }}
                              className={inputClass}
                            >
                              {FIELD_SCHEMA_TYPES.map((ft) => (
                                <option key={ft} value={ft}>
                                  {t(`layers.schema.types.${ft}`)}
                                </option>
                              ))}
                            </select>
                          </Field>
                          <Field label={t("layers.schema.labelAr")}>
                            <input
                              type="text"
                              maxLength={120}
                              disabled={readOnly}
                              value={field.labelAr}
                              onChange={(e) => updateSchemaField(idx, { labelAr: e.target.value })}
                              className={inputClass}
                            />
                          </Field>
                          <Field label={t("layers.schema.labelEn")}>
                            <input
                              type="text"
                              dir="ltr"
                              maxLength={120}
                              disabled={readOnly}
                              value={field.labelEn}
                              onChange={(e) => updateSchemaField(idx, { labelEn: e.target.value })}
                              className={inputClass}
                            />
                          </Field>
                        </div>

                        {field.type === "select" && (
                          <Field label={t("layers.schema.options")}>
                            <input
                              type="text"
                              disabled={readOnly}
                              value={(field.options ?? []).join(", ")}
                              onChange={(e) =>
                                updateSchemaField(idx, {
                                  options: e.target.value
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="SA, H, B, S"
                              className={inputClass}
                            />
                          </Field>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                          <Field label={t("layers.schema.defaultValue")}>
                            <input
                              type="text"
                              disabled={readOnly}
                              value={
                                field.defaultValue === undefined || field.defaultValue === null
                                  ? ""
                                  : String(field.defaultValue)
                              }
                              onChange={(e) =>
                                updateSchemaField(idx, {
                                  defaultValue: e.target.value === "" ? undefined : e.target.value,
                                })
                              }
                              className={inputClass}
                            />
                          </Field>
                          <div className="space-y-1.5 pt-2 text-sm text-ink">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={readOnly}
                                checked={Boolean(field.required)}
                                onChange={(e) =>
                                  updateSchemaField(idx, { required: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>{t("layers.schema.required")}</span>
                            </label>
                            <label className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                disabled={!canPublish}
                                checked={Boolean(field.showToClients)}
                                onChange={(e) =>
                                  updateSchemaField(idx, { showToClients: e.target.checked })
                                }
                                className="mt-1 accent-primary"
                              />
                              <span>
                                <span className="font-bold">
                                  {t("layers.schema.showToClients")}
                                </span>
                                <span className="block text-sm text-ink-muted">
                                  {t("layers.schema.showToClientsHint")}
                                </span>
                              </span>
                            </label>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: SYMBOLOGY & LEGEND */}
            {tab === "symbology" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-ink-muted">{t("layers.symbology.intro")}</p>
                  <div className="flex gap-2">
                    <Button onClick={copyStyle} className="text-sm py-1.5">
                      {copiedStyle ? (
                        <ClipboardCheck className="size-3.5 text-ok" aria-hidden="true" />
                      ) : (
                        <Clipboard className="size-3.5" aria-hidden="true" />
                      )}
                      {t(copiedStyle ? "tools.copied" : "layers.symbology.copyStyle")}
                    </Button>
                    {!readOnly && (
                      <Button onClick={pasteStyle} className="text-sm py-1.5">
                        {t("layers.symbology.pasteStyle")}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[4px] border border-line bg-surface p-3">
                  <Field label={t("map.color")}>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={readOnly}
                        value={draft.color}
                        onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                        className="size-9 cursor-pointer rounded-[2px] border border-line bg-surface-sunken p-0.5"
                      />
                      <span className="font-mono text-sm text-ink uppercase">{draft.color}</span>
                    </div>
                  </Field>

                  <Field label={t("layers.symbology.fillOpacity")}>
                    <div className="flex items-center gap-2 pt-1.5">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={readOnly}
                        value={Math.round((draft.style.fillOpacity ?? 0.25) * 100)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            style: { ...draft.style, fillOpacity: Number(e.target.value) / 100 },
                          })
                        }
                        className="flex-1 accent-primary"
                      />
                      <span className="w-11 text-end font-mono text-sm tabular-nums">
                        {Math.round((draft.style.fillOpacity ?? 0.25) * 100)}%
                      </span>
                    </div>
                  </Field>

                  <Field label={t("layers.symbology.outlineColor")}>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={readOnly}
                        value={draft.style.outlineColor ?? draft.color}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            style: { ...draft.style, outlineColor: e.target.value },
                          })
                        }
                        className="size-9 cursor-pointer rounded-[2px] border border-line bg-surface-sunken p-0.5"
                      />
                      <span className="font-mono text-sm text-ink uppercase">
                        {draft.style.outlineColor ?? draft.color}
                      </span>
                    </div>
                  </Field>

                  <Field label={t("layers.symbology.outlineWidth")}>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      max={12}
                      step={0.5}
                      disabled={readOnly}
                      value={draft.style.outlineWidth ?? 2}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          style: { ...draft.style, outlineWidth: Number(e.target.value) },
                        })
                      }
                      className={inputClass}
                    />
                  </Field>

                  <Field label={t("layers.symbology.outlineStyle")}>
                    <select
                      disabled={readOnly}
                      value={draft.style.outlineStyle ?? "solid"}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          style: { ...draft.style, outlineStyle: e.target.value as OutlineStyle },
                        })
                      }
                      className={inputClass}
                    >
                      {OUTLINE_STYLES.map((os) => (
                        <option key={os} value={os}>
                          {t(`layers.symbology.outlineStyles.${os}`)}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label={t("layers.symbology.hatch")}>
                    <select
                      disabled={readOnly}
                      value={draft.style.hatch ?? "none"}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          style: { ...draft.style, hatch: e.target.value as HatchPattern },
                        })
                      }
                      className={inputClass}
                    >
                      {HATCH_PATTERNS.map((hp) => (
                        <option key={hp} value={hp}>
                          {t(`layers.symbology.hatches.${hp}`)}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label={t("layers.symbology.labelField")}>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={64}
                      disabled={readOnly}
                      value={draft.style.labelField ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          style: { ...draft.style, labelField: e.target.value },
                        })
                      }
                      placeholder="name"
                      className={inputClass}
                    />
                  </Field>

                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={Boolean(draft.style.useCustomBuildingColor)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            style: { ...draft.style, useCustomBuildingColor: e.target.checked },
                          })
                        }
                        className="accent-primary"
                      />
                      <span>{t("layers.symbology.useCustomBuildingColor")}</span>
                    </label>
                  </div>
                </div>

                {/* Categorized Thematic Rules */}
                <div className="rounded-[4px] border border-line bg-surface p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">{t("layers.symbology.thematic")}</h3>
                    {!readOnly && (
                      <Button onClick={addThematicRule} className="text-sm py-1.5">
                        <Plus className="size-3.5" aria-hidden="true" />
                        {t("layers.symbology.addRule")}
                      </Button>
                    )}
                  </div>

                  <Field label={t("layers.symbology.colorBy")}>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={64}
                      disabled={readOnly}
                      value={draft.style.colorBy ?? ""}
                      onChange={(e) =>
                        setDraft({ ...draft, style: { ...draft.style, colorBy: e.target.value } })
                      }
                      placeholder="zone"
                      className={inputClass}
                    />
                  </Field>

                  {(draft.style.rules ?? []).length > 0 && (
                    <div className="space-y-2">
                      {(draft.style.rules ?? []).map((rule, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-surface-elevated p-2"
                        >
                          <input
                            type="color"
                            disabled={readOnly}
                            value={rule.color}
                            onChange={(e) => updateThematicRule(idx, { color: e.target.value })}
                            className="size-8 shrink-0 cursor-pointer rounded-[2px] border border-line bg-surface-sunken"
                          />
                          <input
                            type="text"
                            disabled={readOnly}
                            value={rule.value}
                            onChange={(e) => updateThematicRule(idx, { value: e.target.value })}
                            placeholder={t("layers.symbology.ruleValue")}
                            className="min-w-24 flex-1 rounded-[4px] border border-line bg-surface-sunken px-2.5 py-1.5 text-sm font-medium text-ink"
                          />
                          <input
                            type="text"
                            disabled={readOnly}
                            value={rule.label ?? ""}
                            onChange={(e) => updateThematicRule(idx, { label: e.target.value })}
                            placeholder={t("layers.symbology.ruleLabel")}
                            className="min-w-24 flex-1 rounded-[4px] border border-line bg-surface-sunken px-2.5 py-1.5 text-sm font-medium text-ink"
                          />
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => removeThematicRule(idx)}
                              aria-label={t("layers.symbology.removeRule")}
                              className="rounded-[4px] p-1 text-ink-muted hover:text-danger"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: HISTORY & ROLLBACK */}
            {tab === "history" && (
              <div className="space-y-3">
                {historyLoading ? (
                  <p className="text-sm text-ink-muted">{t("admin.loading")}</p>
                ) : history.length === 0 ? (
                  <p className="rounded-[4px] border border-line bg-surface p-4 text-center text-sm text-ink-muted">
                    {t("layers.history.empty")}
                  </p>
                ) : (
                  <div className="divide-y divide-line rounded-[4px] border border-line bg-surface overflow-hidden">
                    {history.map((entry) => {
                      const isDeleted = entry.snapshot.deleted === true;
                      const snapName =
                        typeof entry.snapshot.name === "string" ? entry.snapshot.name : "—";
                      const canRestoreRow =
                        canEdit &&
                        (!layer?.locked || canPublish) &&
                        (!layer?.published || canPublish);
                      return (
                        <div
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="rounded-[2px] bg-surface-elevated border border-line px-2.5 py-0.5 font-mono text-sm font-bold text-ink">
                                v{entry.version}
                              </span>
                              <span className="truncate font-bold text-ink">{snapName}</span>
                              {isDeleted && (
                                <span className="rounded-[2px] bg-danger-subtle px-2.5 py-0.5 text-sm font-bold text-danger">
                                  {t("layers.history.deleted")}
                                </span>
                              )}
                            </div>
                            <p className="text-sm text-ink-muted">
                              {entry.actorId} ·{" "}
                              {new Date(entry.createdAt).toLocaleString(
                                gisNumberLocale(i18n.language),
                              )}
                            </p>
                          </div>
                          {canRestoreRow && (
                            <Button
                              disabled={restoringId !== null}
                              onClick={() => void handleRestore(entry)}
                              className="text-sm py-1.5 px-2.5"
                            >
                              <RotateCcw className="size-3.5" aria-hidden="true" />
                              {t("layers.history.restore")}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-line bg-surface px-4 py-3">
            <Button onClick={onClose} disabled={saving}>
              {t("admin.cancel")}
            </Button>
            {!readOnly && tab !== "history" && (
              <Button
                tone="primary"
                disabled={saving || !draft.name.trim()}
                onClick={() => void submitSave()}
              >
                <Save className="size-4" aria-hidden="true" />
                {t(saving ? "admin.saving" : "admin.save")}
              </Button>
            )}
          </div>
        </div>
      </div>

      {conflict && (
        <ConflictResolverModal
          title={t("layers.conflict.layerTitle")}
          entityName={conflict.serverLayer.name}
          localVersion={draft.version}
          serverVersion={conflict.serverLayer.version}
          rows={conflict.rows}
          busy={saving}
          onReloadServer={() => {
            setDraft(toDraft(conflict.serverLayer));
            setConflict(null);
            onSaved(conflict.serverLayer);
          }}
          onForceSave={() => void submitSave(conflict.serverLayer.version)}
          onClose={() => setConflict(null)}
        />
      )}
    </>
  );
}
