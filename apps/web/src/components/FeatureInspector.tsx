import { useState } from "react";
import { useTranslation } from "react-i18next";
import { X, Edit3, Copy, CircleDot, Trash2, CopyCheck, Plus, Tag, Maximize2 } from "lucide-react";
import type { Geometry, MapFeature } from "@damascus/shared";
import { measurement } from "../map/spatial";

interface FeatureInspectorProps {
  feature: MapFeature;
  layerName?: string;
  layerColor?: string;
  canEdit: boolean;
  disabled?: boolean;
  onClose: () => void;
  onEditGeometry: () => void;
  onDuplicate: (withBuffer: boolean) => void;
  onDelete: () => void;
  onUpdateProperties: (properties: Record<string, unknown>) => void;
  onZoomTo: () => void;
}

export default function FeatureInspector({
  feature,
  layerName,
  layerColor,
  canEdit,
  disabled,
  onClose,
  onEditGeometry,
  onDuplicate,
  onDelete,
  onUpdateProperties,
  onZoomTo,
}: FeatureInspectorProps) {
  const { t, i18n } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [showAddProp, setShowAddProp] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const stats = measurement(feature.geometry);
  const formatNum = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value);

  const coordinatesText =
    feature.geometry.type === "Point"
      ? (feature.geometry.coordinates as [number, number]).map((n) => n.toFixed(6)).join(", ")
      : "";

  function copyCoordinates() {
    if (!coordinatesText) return;
    void navigator.clipboard.writeText(coordinatesText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleAddProperty(e: React.FormEvent) {
    e.preventDefault();
    if (!newKey.trim()) return;
    const updated = {
      ...feature.properties,
      [newKey.trim()]: newValue,
    };
    onUpdateProperties(updated);
    setNewKey("");
    setNewValue("");
    setShowAddProp(false);
  }

  function handleDeleteProperty(key: string) {
    const updated = { ...feature.properties };
    delete updated[key];
    onUpdateProperties(updated);
  }

  const featureName = String(feature.properties.name || t("map.unnamed"));

  return (
    <aside
      aria-label={t("tools.selected")}
      className="glass-panel pointer-events-auto flex max-h-[85vh] w-80 sm:w-96 flex-col overflow-hidden rounded-2xl shadow-2xl transition-all"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line/60 px-4 py-3">
        <div className="flex items-center gap-2 overflow-hidden">
          <span
            className="size-3.5 shrink-0 rounded-full"
            style={{ background: layerColor || "#4f46e5" }}
            aria-hidden="true"
          />
          <div className="truncate">
            <h2 className="truncate text-base font-semibold leading-tight text-ink">
              {featureName}
            </h2>
            <span className="text-xs text-ink-muted">
              {layerName ? `${layerName} · ` : ""}
              {t(`map.kinds.${feature.geometry.type}`)}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={t("tools.zoomTo")}
            aria-label={t("tools.zoomTo")}
            onClick={onZoomTo}
            className="flex size-7 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated hover:text-ink transition-colors"
          >
            <Maximize2 className="size-4" />
          </button>
          <button
            type="button"
            title={t("map.cancel")}
            aria-label={t("map.cancel")}
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated hover:text-ink transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Body content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Measurements Card */}
        <div className="gis-measurements rounded-xl bg-surface/70 border border-line/60 p-3 space-y-2">
          {feature.geometry.type === "Point" ? (
            <div>
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>{t("tools.coordinates")}</span>
                <button
                  type="button"
                  onClick={copyCoordinates}
                  className="inline-flex items-center gap-1 text-primary hover:text-primary-strong transition-colors"
                >
                  {copied ? (
                    <>
                      <CopyCheck className="size-3 text-emerald-500" />
                      <span className="text-[11px] text-emerald-500">{t("tools.copied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span className="text-[11px]">{t("tools.copyCoordinates")}</span>
                    </>
                  )}
                </button>
              </div>
              <div dir="ltr" className="mt-1 font-mono text-xs font-semibold text-ink">
                {coordinatesText}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <dt className="text-ink-muted font-medium">
                  {t(feature.geometry.type === "Polygon" ? "tools.perimeter" : "tools.distance")}
                </dt>
                <dd className="mt-0.5 font-semibold text-ink text-sm">
                  {formatNum(stats.length)}{" "}
                  <span className="text-xs font-normal text-ink-muted">{t("tools.meters")}</span>
                </dd>
              </div>
              {feature.geometry.type === "Polygon" && (
                <div>
                  <dt className="text-ink-muted font-medium">{t("tools.area")}</dt>
                  <dd className="mt-0.5 font-semibold text-ink text-sm">
                    {formatNum(stats.area)}{" "}
                    <span className="text-xs font-normal text-ink-muted">
                      {t("tools.squareMeters")}
                    </span>
                  </dd>
                  <dd className="text-[11px] text-ink-muted mt-0.5">
                    ≈ {formatNum(stats.area / 1000)} {t("tools.dunum")}
                  </dd>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Custom Properties */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
              <Tag className="size-3" />
              {t("tools.properties")}
            </h3>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAddProp(!showAddProp)}
                className="text-xs text-primary font-medium hover:underline inline-flex items-center gap-1"
              >
                <Plus className="size-3" />
                {t("tools.properties")}
              </button>
            )}
          </div>

          {/* Key-Value property items */}
          <div className="rounded-xl border border-line/60 bg-surface/40 divide-y divide-line/40 overflow-hidden text-xs">
            {Object.entries(feature.properties).map(([key, val]) => (
              <div key={key} className="flex items-center justify-between p-2.5 group">
                <div className="truncate mr-2">
                  <span className="font-semibold text-ink-muted block text-[11px]">
                    {key === "name" ? t("map.name") : key === "notes" ? t("map.notes") : key}
                  </span>
                  <span className="text-ink font-medium break-all">{String(val ?? "")}</span>
                </div>
                {canEdit && key !== "name" && (
                  <button
                    type="button"
                    title={t("tools.removeProperty")}
                    aria-label={t("tools.removeProperty")}
                    onClick={() => handleDeleteProperty(key)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity text-ink-faint hover:text-rose-500 p-1"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Add property form */}
          {showAddProp && (
            <form
              onSubmit={handleAddProperty}
              className="p-3 bg-surface rounded-xl border border-line/60 space-y-2 text-xs"
            >
              <input
                type="text"
                placeholder={t("tools.propertyKey")}
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <input
                type="text"
                placeholder={t("tools.propertyValue")}
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAddProp(false)}
                  className="px-2 py-1 text-ink-muted hover:text-ink text-xs"
                >
                  {t("map.cancel")}
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-1 bg-primary text-white font-medium rounded-md text-xs hover:bg-primary-strong"
                >
                  {t("map.save")}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      {canEdit && (
        <div className="border-t border-line/60 bg-surface/50 p-3 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="edit-feature"
            disabled={disabled}
            onClick={onEditGeometry}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-primary-strong active:scale-95 transition-all disabled:opacity-40"
          >
            <Edit3 className="size-3.5" />
            {t("map.editFeature")}
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onDuplicate(false)}
            title={t("tools.duplicate")}
            aria-label={t("tools.duplicate")}
            className="flex items-center justify-center size-8 rounded-xl border border-line bg-surface-elevated text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
          >
            <Copy className="size-3.5" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onDuplicate(true)}
            title={t("tools.buffer")}
            aria-label={t("tools.buffer")}
            className="flex items-center justify-center size-8 rounded-xl border border-line bg-surface-elevated text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
          >
            <CircleDot className="size-3.5" />
          </button>

          {showDeleteConfirm ? (
            <div className="flex items-center gap-1 w-full justify-between pt-1 border-t border-line/40">
              <span className="text-[11px] text-rose-500 font-medium">
                {t("tools.removeConfirm")}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-2 py-0.5 text-xs text-ink-muted hover:text-ink"
                >
                  {t("map.cancel")}
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="px-2 py-0.5 text-xs bg-rose-500 text-white font-medium rounded-md hover:bg-rose-600"
                >
                  {t("tools.remove")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setShowDeleteConfirm(true)}
              title={t("tools.remove")}
              aria-label={t("tools.remove")}
              className="flex items-center justify-center size-8 rounded-xl border border-line bg-surface-elevated text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 active:scale-95 transition-all disabled:opacity-40"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
