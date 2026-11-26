import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Palette, Plus, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import {
  HATCH_PATTERNS,
  OUTLINE_STYLES,
  layerStyleSchema,
  type HatchPattern,
  type Layer,
  type LayerStyle,
  type MapFeature,
  type OutlineStyle,
  type ThematicRule,
} from "@damascus/shared";
import { layerName } from "../lib/names";
import { hatchCssPreview, normalizeHexColor } from "../map/hatch-patterns";
import { THEMATIC_PALETTE, inferThematicRulesFromFeatures } from "../map/thematic-style";

export interface StyleEditorDraft {
  color: string;
  fillOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  outlineStyle: OutlineStyle;
  hatch: HatchPattern;
  labelField: string;
  labelVisible: boolean;
  useCustomBuildingColor: boolean;
  colorBy: string;
  rules: ThematicRule[];
}

const QUICK_COLORS = [
  "#037e87",
  "#14305e",
  "#4a7bb7",
  "#76923a",
  "#0e98a3",
  "#93ae4f",
  "#d97706",
  "#b42318",
] as const;

/** Initializes a StyleEditorDraft from a layer and its existing `style`. */
export function draftFromLayer(layer: Layer): StyleEditorDraft {
  const s = layer.style ?? {};
  const baseColor = normalizeHexColor(s.color ?? layer.color);
  return {
    color: baseColor,
    fillOpacity: s.fillOpacity ?? 0.25,
    outlineColor: normalizeHexColor(s.outlineColor ?? baseColor),
    outlineWidth: s.outlineWidth ?? 2,
    outlineStyle: s.outlineStyle ?? "solid",
    hatch: s.hatch ?? "none",
    labelField: s.labelField ?? "",
    labelVisible: s.labelVisible !== false,
    useCustomBuildingColor: Boolean(s.useCustomBuildingColor),
    colorBy: s.colorBy ?? "",
    rules: (s.rules ?? []).map((r) => ({ ...r })),
  };
}

/** Converts a `StyleEditorDraft` into a schema-validated `LayerStyle` payload. */
export function buildCleanLayerStyle(draft: StyleEditorDraft): LayerStyle {
  const cleanRules: ThematicRule[] = draft.rules
    .map((r) => ({
      value: r.value.trim(),
      ...(r.label?.trim() ? { label: r.label.trim() } : {}),
      color: normalizeHexColor(r.color),
      ...(r.fillOpacity !== undefined ? { fillOpacity: r.fillOpacity } : {}),
      ...(r.hatch && r.hatch !== "none" ? { hatch: r.hatch } : {}),
    }))
    .filter((r) => r.value.length > 0);

  const raw: LayerStyle = {
    color: normalizeHexColor(draft.color),
    fillOpacity: Math.min(1, Math.max(0, Number(draft.fillOpacity))),
    outlineColor: normalizeHexColor(draft.outlineColor),
    outlineWidth: Math.min(12, Math.max(0, Number(draft.outlineWidth))),
    outlineStyle: draft.outlineStyle,
    hatch: draft.hatch,
    labelVisible: draft.labelVisible,
    ...(draft.useCustomBuildingColor ? { useCustomBuildingColor: true } : {}),
    ...(draft.labelField.trim() ? { labelField: draft.labelField.trim() } : {}),
    ...(draft.colorBy.trim() ? { colorBy: draft.colorBy.trim() } : {}),
    ...(cleanRules.length > 0 ? { rules: cleanRules } : {}),
  };
  return layerStyleSchema.parse(raw);
}

/** Collects attribute keys from the layer's `fieldSchema` and its existing features. */
export function collectAttributeKeys(layer: Layer, features: readonly MapFeature[]): string[] {
  const keys = new Set<string>(["name"]);
  for (const field of layer.fieldSchema ?? []) {
    if (field.key.trim()) keys.add(field.key.trim());
  }
  if (layer.kind === "buildings") {
    keys.add("floors");
    keys.add("use");
  }
  for (const f of features) {
    if (f.layerId !== layer.id) continue;
    for (const k of Object.keys(f.properties)) {
      if (k.trim()) keys.add(k.trim());
    }
  }
  return [...keys];
}

export interface StyleEditorProps {
  layer: Layer;
  features: MapFeature[];
  canEdit: boolean;
  canPublish: boolean;
  saving?: boolean;
  onPreview?: (layerId: string, color: string, style: LayerStyle) => void;
  onSave: (layer: Layer, color: string, style: LayerStyle) => Promise<void> | void;
  onClose: () => void;
}

export default function StyleEditor({
  layer,
  features,
  canEdit,
  canPublish,
  saving = false,
  onPreview,
  onSave,
  onClose,
}: StyleEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<StyleEditorDraft>(() => draftFromLayer(layer));
  const readOnly = !canEdit || (Boolean(layer.locked) && !canPublish) || saving;

  const layerFeatures = useMemo(
    () => features.filter((f) => f.layerId === layer.id),
    [features, layer.id],
  );
  const attributeKeys = useMemo(
    () => collectAttributeKeys(layer, layerFeatures),
    [layer, layerFeatures],
  );

  useEffect(() => {
    setDraft(draftFromLayer(layer));
  }, [layer.id, layer.version]);

  function updateDraft(patch: Partial<StyleEditorDraft>) {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (onPreview) {
        try {
          onPreview(layer.id, normalizeHexColor(next.color), buildCleanLayerStyle(next));
        } catch {
          // Ignore partial/invalid preview drafts until valid.
        }
      }
      return next;
    });
  }

  function handleAutoGenerateRules() {
    if (!draft.colorBy.trim()) return;
    const generated = inferThematicRulesFromFeatures(layerFeatures, draft.colorBy, 12);
    if (generated.length > 0) updateDraft({ rules: generated });
  }

  function handleAddRule() {
    const nextColor = THEMATIC_PALETTE[draft.rules.length % THEMATIC_PALETTE.length]!;
    updateDraft({
      rules: [...draft.rules, { value: "", label: "", color: nextColor }],
    });
  }

  function handleUpdateRule(index: number, patch: Partial<ThematicRule>) {
    const nextRules = draft.rules.map((r, i) => (i === index ? { ...r, ...patch } : r));
    updateDraft({ rules: nextRules });
  }

  function handleRemoveRule(index: number) {
    updateDraft({ rules: draft.rules.filter((_, i) => i !== index) });
  }

  function handleReset() {
    const reset: StyleEditorDraft = {
      color: layer.color,
      fillOpacity: 0.25,
      outlineColor: layer.color,
      outlineWidth: 2,
      outlineStyle: "solid",
      hatch: "none",
      labelField: "",
      labelVisible: true,
      useCustomBuildingColor: false,
      colorBy: "",
      rules: [],
    };
    setDraft(reset);
    if (onPreview) {
      onPreview(layer.id, normalizeHexColor(reset.color), buildCleanLayerStyle(reset));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const clean = buildCleanLayerStyle(draft);
    await onSave(layer, normalizeHexColor(draft.color), clean);
  }

  const previewHatch = hatchCssPreview(draft.hatch, draft.color);
  const borderStyle =
    draft.outlineStyle === "none"
      ? "none"
      : draft.outlineStyle === "dashed"
        ? "dashed"
        : draft.outlineStyle === "dotted"
          ? "dotted"
          : "solid";

  return (
    <div
      data-testid="style-editor"
      role="dialog"
      aria-modal="true"
      aria-label={t("layers.symbology.title", { name: layerName(layer.name, t) })}
      className="gis-no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-2 sm:p-4"
    >
      <div className="solid-panel flex max-h-[90vh] w-full max-w-lg flex-col rounded-[4px] border border-line-strong bg-surface-raised overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[2px] bg-primary-subtle text-primary-strong">
              <Palette className="size-4" aria-hidden="true" />
            </span>
            <h2 className="truncate text-base font-bold text-ink">
              {t("layers.symbology.title", { name: layerName(layer.name, t) })}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("map.cancel")}
            className="rounded-[2px] p-1 text-ink-muted hover:bg-surface hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
        >
          {layer.locked && !canPublish && (
            <p className="rounded-[4px] border border-warn/30 bg-warn-subtle p-2.5 text-sm font-medium text-warn">
              {t("layers.settings.lockedNotice")}
            </p>
          )}

          {/* Live style swatch preview */}
          <div className="flex items-center gap-3 rounded-[4px] border border-line bg-surface p-3">
            <div
              data-testid="style-preview"
              className="relative size-12 shrink-0 rounded-[2px] overflow-hidden bg-surface-elevated"
              style={{
                borderStyle,
                borderWidth: draft.outlineStyle === "none" ? 0 : Math.min(5, draft.outlineWidth),
                borderColor: draft.outlineColor,
              }}
            >
              <div
                className="absolute inset-0"
                style={{ backgroundColor: draft.color, opacity: draft.fillOpacity }}
              />
              {previewHatch && (
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundImage: previewHatch,
                    backgroundSize: draft.hatch === "dots" || draft.hatch === "grid" ? "8px 8px" : undefined,
                  }}
                />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-bold text-ink">{t("layers.symbology.preview")}</p>
              <p className="text-sm text-ink-muted">{t("layers.symbology.intro")}</p>
            </div>
          </div>

          {/* Fill colour + opacity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-ink-muted">
                {layer.kind === "buildings"
                  ? t("layers.symbology.buildingColor")
                  : t("layers.symbology.fillColor")}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  data-testid="style-fill-color"
                  value={draft.color}
                  disabled={readOnly}
                  onChange={(e) => updateDraft({ color: e.target.value })}
                  className="size-9 shrink-0 cursor-pointer rounded-[2px] border border-line-strong bg-surface-sunken p-0.5 disabled:opacity-40"
                />
                <div className="flex flex-wrap gap-1">
                  {QUICK_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      disabled={readOnly}
                      onClick={() => updateDraft({ color: hex })}
                      aria-label={t("admin.areas.style.preset", { color: hex })}
                      className={`size-5 rounded-[2px] border ${
                        draft.color.toLowerCase() === hex ? "ring-2 ring-primary ring-offset-1" : "border-black/15"
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="flex items-center justify-between text-sm font-bold text-ink-muted">
                <span>{t("layers.symbology.fillOpacity")}</span>
                <span className="font-mono tabular-nums text-ink">
                  {Math.round(draft.fillOpacity * 100)}%
                </span>
              </span>
              <input
                type="range"
                data-testid="style-fill-opacity"
                min={0}
                max={100}
                step={5}
                disabled={readOnly}
                value={Math.round(draft.fillOpacity * 100)}
                onChange={(e) => updateDraft({ fillOpacity: Number(e.target.value) / 100 })}
                className="w-full accent-primary disabled:opacity-40"
              />
            </label>
          </div>

          {/* Buildings custom colour toggle */}
          {layer.kind === "buildings" && (
            <label className="flex items-center gap-2 rounded-[4px] border border-line bg-surface px-3 py-2 text-sm text-ink">
              <input
                type="checkbox"
                data-testid="style-building-color-toggle"
                checked={draft.useCustomBuildingColor}
                disabled={readOnly}
                onChange={(e) => updateDraft({ useCustomBuildingColor: e.target.checked })}
                className="accent-primary"
              />
              <span>{t("layers.symbology.useCustomBuildingColor")}</span>
            </label>
          )}

          {/* Outline controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="block text-sm font-bold text-ink-muted">
                {t("layers.symbology.outlineColor")}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  data-testid="style-outline-color"
                  value={draft.outlineColor}
                  disabled={readOnly}
                  onChange={(e) => updateDraft({ outlineColor: e.target.value })}
                  className="size-8 shrink-0 cursor-pointer rounded-[2px] border border-line-strong bg-surface-sunken p-0.5 disabled:opacity-40"
                />
                <span dir="ltr" className="font-mono text-sm text-ink-muted uppercase">
                  {draft.outlineColor}
                </span>
              </div>
            </label>

            <label className="block space-y-1">
              <span className="block text-sm font-bold text-ink-muted">
                {t("layers.symbology.outlineStyle")}
              </span>
              <select
                data-testid="style-outline-style"
                value={draft.outlineStyle}
                disabled={readOnly}
                onChange={(e) => updateDraft({ outlineStyle: e.target.value as OutlineStyle })}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              >
                {OUTLINE_STYLES.map((os) => (
                  <option key={os} value={os}>
                    {t(`layers.symbology.outlineStyles.${os}`)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="flex items-center justify-between text-sm font-bold text-ink-muted">
                <span>{t("layers.symbology.outlineWidth")}</span>
                <span className="font-mono tabular-nums text-ink">{draft.outlineWidth}</span>
              </span>
              <input
                type="range"
                data-testid="style-outline-width"
                min={0}
                max={12}
                step={0.5}
                disabled={readOnly || draft.outlineStyle === "none"}
                value={draft.outlineWidth}
                onChange={(e) => updateDraft({ outlineWidth: Number(e.target.value) })}
                className="w-full accent-primary disabled:opacity-40"
              />
            </label>
          </div>

          {/* Hatch pattern picker */}
          <div className="space-y-1.5">
            <span className="block text-sm font-bold text-ink-muted">
              {t("layers.symbology.hatch")}
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
              {HATCH_PATTERNS.map((pattern) => {
                const active = draft.hatch === pattern;
                const css = hatchCssPreview(pattern, draft.color);
                return (
                  <button
                    key={pattern}
                    type="button"
                    data-testid={`style-hatch-${pattern}`}
                    aria-pressed={active}
                    disabled={readOnly}
                    onClick={() => updateDraft({ hatch: pattern })}
                    className={`flex flex-col items-center gap-1 rounded-[4px] border p-2 text-sm font-bold transition-colors ${
                      active
                        ? "border-primary bg-primary-subtle text-primary-strong"
                        : "border-line bg-surface text-ink-muted hover:bg-surface-elevated"
                    }`}
                  >
                    <span
                      className="h-5 w-full rounded-[2px] border border-line bg-surface-elevated"
                      style={
                        css
                          ? {
                              backgroundImage: css,
                              backgroundSize:
                                pattern === "dots" || pattern === "grid" ? "6px 6px" : undefined,
                            }
                          : undefined
                      }
                      aria-hidden="true"
                    />
                    <span className="truncate max-w-full">
                      {t(`layers.symbology.hatches.${pattern}`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Labels */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <label className="block space-y-1">
              <span className="block text-sm font-bold text-ink-muted">
                {t("layers.symbology.labelField")}
              </span>
              <select
                data-testid="style-label-field"
                value={draft.labelField}
                disabled={readOnly}
                onChange={(e) => updateDraft({ labelField: e.target.value })}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              >
                <option value="">{t("layers.symbology.labelFieldDefault")}</option>
                {attributeKeys.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 rounded-[4px] border border-line bg-surface px-3 py-2 text-sm text-ink">
              <input
                type="checkbox"
                data-testid="style-label-visible"
                checked={draft.labelVisible}
                disabled={readOnly}
                onChange={(e) => updateDraft({ labelVisible: e.target.checked })}
                className="accent-primary"
              />
              <span>{t("layers.symbology.showLabels")}</span>
            </label>
          </div>

          {/* Thematic attribute rules */}
          <div className="space-y-2.5 rounded-[4px] border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">{t("layers.symbology.thematic")}</h3>
              {!readOnly && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="style-autogenerate-rules"
                    disabled={!draft.colorBy.trim() || layerFeatures.length === 0}
                    onClick={handleAutoGenerateRules}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
                  >
                    <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("layers.symbology.autoGenerateRules")}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="style-add-rule"
                    disabled={draft.rules.length >= 64}
                    onClick={handleAddRule}
                    className="inline-flex items-center gap-1 rounded-[4px] bg-primary-subtle px-2.5 py-1 text-sm font-bold text-primary-strong hover:bg-primary/15 disabled:opacity-40"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>{t("layers.symbology.addRule")}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-sm font-bold text-ink-muted">
                {t("layers.symbology.colorBy")}
              </label>
              <input
                type="text"
                list={`style-attrs-${layer.id}`}
                data-testid="style-color-by"
                maxLength={64}
                value={draft.colorBy}
                disabled={readOnly}
                onChange={(e) => updateDraft({ colorBy: e.target.value })}
                placeholder={t("layers.symbology.colorByPlaceholder")}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              />
              <datalist id={`style-attrs-${layer.id}`}>
                {attributeKeys.map((key) => (
                  <option key={key} value={key} />
                ))}
              </datalist>
              <p className="text-sm text-ink-faint">{t("layers.symbology.rangeHint")}</p>
            </div>

            {draft.rules.length === 0 ? (
              <p className="text-sm text-ink-faint">{t("layers.symbology.noRulesYet")}</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {draft.rules.map((rule, idx) => (
                  <div
                    key={idx}
                    data-testid="style-thematic-rule"
                    className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 rounded-[4px] border border-line bg-surface-elevated p-1.5"
                  >
                    <input
                      type="color"
                      value={rule.color}
                      disabled={readOnly}
                      onChange={(e) => handleUpdateRule(idx, { color: e.target.value })}
                      className="size-7 shrink-0 cursor-pointer rounded-[2px] border border-line-strong bg-surface-sunken p-0.5"
                    />
                    <input
                      type="text"
                      maxLength={120}
                      value={rule.value}
                      disabled={readOnly}
                      onChange={(e) => handleUpdateRule(idx, { value: e.target.value })}
                      placeholder={t("layers.symbology.ruleValue")}
                      className="min-w-0 flex-1 rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base text-ink focus:border-primary focus:outline-none md:text-sm"
                    />
                    <input
                      type="text"
                      maxLength={120}
                      value={rule.label ?? ""}
                      disabled={readOnly}
                      onChange={(e) => handleUpdateRule(idx, { label: e.target.value })}
                      placeholder={t("layers.symbology.ruleLabel")}
                      className="min-w-0 flex-1 rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base text-ink focus:border-primary focus:outline-none md:text-sm"
                    />
                    <select
                      value={rule.hatch ?? "none"}
                      disabled={readOnly}
                      aria-label={t("layers.symbology.hatch")}
                      onChange={(e) =>
                        handleUpdateRule(idx, { hatch: e.target.value as HatchPattern })
                      }
                      className="rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                    >
                      {HATCH_PATTERNS.map((h) => (
                        <option key={h} value={h}>
                          {t(`layers.symbology.hatches.${h}`)}
                        </option>
                      ))}
                    </select>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRule(idx)}
                        aria-label={t("layers.symbology.removeRule")}
                        title={t("layers.symbology.removeRule")}
                        className="rounded-[2px] p-1 text-danger hover:bg-danger-subtle shrink-0"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3">
            {!readOnly && (
              <button
                type="button"
                data-testid="style-reset"
                onClick={handleReset}
                className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-1.5 text-sm font-bold text-ink-muted hover:text-ink"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>{t("layers.symbology.resetDefaults")}</span>
              </button>
            )}
            <div className="ms-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
              {!readOnly && (
                <button
                  type="submit"
                  data-testid="style-save"
                  disabled={saving}
                  className="rounded-[4px] bg-primary px-4 py-1.5 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                >
                  {t(saving ? "map.saving" : "map.save")}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
