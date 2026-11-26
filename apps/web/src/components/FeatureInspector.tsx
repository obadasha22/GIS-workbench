import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  X,
  Edit3,
  Copy,
  CircleDot,
  Trash2,
  CopyCheck,
  Tag,
  Maximize2,
  Save,
  Lock,
  Scissors,
  Building2,
  Link2,
  ArrowUpRight,
} from "lucide-react";
import { hasAccess, type Layer, type MapFeature } from "@damascus/shared";
import { gisNumberLocale } from "@damascus/ui";
import { isPromotableGeometry } from "../admin/data/promote";
import { useSession } from "../admin/session";
import { getPromoteStrings } from "../i18n/promote-strings";
import { validateDraftAgainstSchema, type ScalarPropertyValue } from "../lib/field-schema";
import { useMapStore } from "../lib/map-store";
import MeasurementSummary from "./MeasurementSummary";
import PromoteFeatureModal, { type PromoteMode } from "./PromoteFeatureModal";
import SchemaFieldsForm from "./SchemaFieldsForm";

function useOptionalSession() {
  try {
    return useSession();
  } catch {
    return null;
  }
}

interface FeatureInspectorProps {
  feature: MapFeature;
  layer?: Layer | null;
  layerName?: string;
  layerColor?: string;
  canEdit: boolean;
  canPublish?: boolean;
  disabled?: boolean;
  /** Radius in metres of the buffer the buffer button creates. */
  bufferRadius: number;
  onClose: () => void;
  onEditGeometry: () => void;
  onOpenCadTools?: () => void;
  onDuplicate: (withBuffer: boolean) => void;
  onDelete: () => void;
  onUpdateProperties: (properties: Record<string, unknown>) => void;
  onZoomTo: () => void;
}

export default function FeatureInspector({
  feature,
  layer,
  layerName,
  layerColor,
  canEdit,
  canPublish = false,
  disabled,
  bufferRadius,
  onClose,
  onEditGeometry,
  onOpenCadTools,
  onDuplicate,
  onDelete,
  onUpdateProperties,
  onZoomTo,
}: FeatureInspectorProps) {
  const { t, i18n } = useTranslation();
  const promoteStrings = getPromoteStrings(i18n.language);
  const session = useOptionalSession();
  const mapStore = useMapStore();
  const [copied, setCopied] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promoteInitialMode, setPromoteInitialMode] = useState<PromoteMode | undefined>(undefined);
  const [localLinkedParcelId, setLocalLinkedParcelId] = useState<string | null>(
    feature.linkedParcelId ?? null,
  );
  const [localFeatureVersion, setLocalFeatureVersion] = useState<number>(feature.version);
  const [draftProps, setDraftProps] = useState<Record<string, ScalarPropertyValue>>(() => ({
    ...feature.properties,
  }));

  useEffect(() => {
    setDraftProps({ ...feature.properties });
    setShowDeleteConfirm(false);
    setPromoteOpen(false);
    setLocalLinkedParcelId(feature.linkedParcelId ?? null);
    setLocalFeatureVersion(feature.version);
  }, [feature]);

  const fieldSchema = layer?.fieldSchema ?? [];
  const strictSchema = Boolean(layer?.strictSchema);
  const isLocked = Boolean(layer?.locked && !canPublish);
  const editable = canEdit && !isLocked;

  const effectiveLinkedParcelId = localLinkedParcelId ?? feature.linkedParcelId ?? null;
  const hasSessionWriteRole = !session || Boolean(session.user && hasAccess(session.user, "agent"));
  const canPromote =
    canEdit && hasSessionWriteRole && isPromotableGeometry(feature.geometry);

  const dirty = JSON.stringify(draftProps) !== JSON.stringify(feature.properties);
  const validation = validateDraftAgainstSchema(draftProps, fieldSchema, strictSchema);

  const bufferLabel = t("tools.bufferWith", {
    radius: new Intl.NumberFormat(gisNumberLocale(i18n.language)).format(bufferRadius),
  });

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

  function handleSaveProps() {
    if (!editable || !validation.valid) return;
    onUpdateProperties(draftProps);
  }

  const featureName = String(feature.properties.name || t("map.unnamed"));
  const coreReserved =
    layer?.kind === "buildings" ? ["name", "notes", "floors", "use"] : ["name", "notes"];

  const effectiveFeature: MapFeature = {
    ...feature,
    linkedParcelId: effectiveLinkedParcelId,
    version: localFeatureVersion,
  };

  return (
    <>
    <aside
      aria-label={t("tools.selected")}
      className="solid-panel pointer-events-auto flex max-h-[min(85dvh,calc(100dvh-9rem))] w-80 sm:w-96 flex-col overflow-hidden rounded-[4px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line/60 px-4 py-3">
        <div className="flex items-center gap-2 overflow-hidden">
          <span
            className="size-3.5 shrink-0 rounded-[2px]"
            style={{ background: layerColor || layer?.color || "#037E87" }}
            aria-hidden="true"
          />
          <div className="truncate">
            <h2 className="truncate text-base font-bold leading-tight text-ink">
              {featureName}
            </h2>
            <span className="inline-flex items-center gap-1 text-sm text-ink-muted">
              <span>
                {layerName ? `${layerName} · ` : ""}
                {t(`map.kinds.${feature.geometry.type}`, { defaultValue: feature.geometry.type })}
              </span>
              {layer?.locked && (
                <Lock className="size-3.5 text-warn" aria-label={t("layers.badges.locked")} />
              )}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={t("tools.zoomTo")}
            aria-label={t("tools.zoomTo")}
            onClick={onZoomTo}
            className="flex size-7 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink transition-colors"
          >
            <Maximize2 className="size-4" />
          </button>
          <button
            type="button"
            title={t("map.cancel")}
            aria-label={t("map.cancel")}
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Body content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Measurements Card */}
        <div className="gis-measurements rounded-[4px] bg-surface border border-line p-3 space-y-2">
          {feature.geometry.type === "Point" ? (
            <div>
              <div className="flex items-center justify-between text-sm font-medium text-ink-muted">
                <span>{t("tools.coordinates")}</span>
                <button
                  type="button"
                  onClick={copyCoordinates}
                  className="inline-flex items-center gap-1 font-bold text-link hover:underline transition-colors"
                >
                  {copied ? (
                    <>
                      <CopyCheck className="size-3.5 text-ok" />
                      <span className="text-sm text-ok">{t("tools.copied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      <span className="text-sm">{t("tools.copyCoordinates")}</span>
                    </>
                  )}
                </button>
              </div>
              <div dir="ltr" className="mt-1 font-mono text-sm font-bold text-ink">
                {coordinatesText}
              </div>
            </div>
          ) : (
            <MeasurementSummary geometry={feature.geometry} />
          )}
        </div>

        {/* Linked Parcel Badge & One-Click Promote Action */}
        {(effectiveLinkedParcelId || canPromote) && (
          <div className="space-y-2">
            {effectiveLinkedParcelId && (
              <div
                data-testid="inspector-linked-parcel-badge"
                className="flex items-center justify-between gap-2 rounded-[4px] border border-ok/30 bg-ok-subtle px-3 py-2 text-sm"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Link2 className="size-4 shrink-0 text-ok" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="block truncate font-bold text-ok">
                      {promoteStrings.inspector.linkedParcelTitle}
                    </span>
                    <span
                      dir="ltr"
                      className="block truncate font-mono text-sm text-ink-muted"
                    >
                      {effectiveLinkedParcelId.slice(0, 8)}
                    </span>
                  </div>
                </div>
                <a
                  href={`/admin/parcels?id=${encodeURIComponent(effectiveLinkedParcelId)}`}
                  data-testid="inspector-linked-parcel-link"
                  className="inline-flex shrink-0 items-center gap-1 rounded-[4px] bg-surface-elevated px-2.5 py-1 text-sm font-bold text-link border border-line-strong hover:bg-surface transition-colors"
                >
                  <span>{promoteStrings.inspector.openInParcels}</span>
                  <ArrowUpRight className="size-3.5 gis-icon-rtl" aria-hidden="true" />
                </a>
              </div>
            )}

            {canPromote && (
              <button
                type="button"
                data-testid="promote-feature-btn"
                disabled={disabled}
                title={promoteStrings.inspector.promoteTooltip}
                onClick={() => {
                  setPromoteInitialMode(
                    effectiveLinkedParcelId || feature.geometry.type === "Point"
                      ? "listing"
                      : "parcel",
                  );
                  setPromoteOpen(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-[4px] border border-primary/30 bg-primary-subtle px-3 py-2 text-[15px] font-bold text-primary-strong hover:bg-primary hover:text-on-primary transition-colors disabled:opacity-40"
              >
                <Building2 className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  {effectiveLinkedParcelId
                    ? promoteStrings.inspector.promoteListingButton
                    : promoteStrings.inspector.promoteButton}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Core Properties + Typed Schema Fields */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink-muted flex items-center gap-1.5">
              <Tag className="size-3.5" />
              {t("tools.properties")}
            </h3>
            {editable && dirty && (
              <button
                type="button"
                disabled={disabled || !validation.valid}
                onClick={handleSaveProps}
                className="inline-flex items-center gap-1 rounded-[4px] bg-primary px-2.5 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                <Save className="size-3.5" aria-hidden="true" />
                {t("map.save")}
              </button>
            )}
          </div>

          {/* Core name & notes */}
          <div className="rounded-[4px] border border-line bg-surface p-2.5 space-y-2 text-sm">
            <div>
              <label className="block text-sm font-bold text-ink-muted mb-0.5">
                {t("map.name")}
              </label>
              {editable ? (
                <input
                  type="text"
                  value={String(draftProps.name ?? "")}
                  disabled={disabled}
                  onChange={(e) => setDraftProps((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                />
              ) : (
                <span className="text-ink font-medium">{String(draftProps.name || "—")}</span>
              )}
            </div>

            {(editable || Boolean(draftProps.notes)) && (
              <div>
                <label className="block text-sm font-bold text-ink-muted mb-0.5">
                  {t("map.notes")}
                </label>
                {editable ? (
                  <textarea
                    rows={2}
                    value={String(draftProps.notes ?? "")}
                    disabled={disabled}
                    onChange={(e) => setDraftProps((prev) => ({ ...prev, notes: e.target.value }))}
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                  />
                ) : (
                  <span className="text-ink break-words">{String(draftProps.notes)}</span>
                )}
              </div>
            )}

            {layer?.kind === "buildings" && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="block text-sm font-bold text-ink-muted">
                    {t("map.floors")}
                  </span>
                  <span className="text-ink font-medium">{String(draftProps.floors ?? "—")}</span>
                </div>
                <div>
                  <span className="block text-sm font-bold text-ink-muted">
                    {t("map.use")}
                  </span>
                  <span className="text-ink font-medium">
                    {typeof draftProps.use === "string"
                      ? t(`map.uses.${draftProps.use}`, { defaultValue: draftProps.use })
                      : "—"}
                  </span>
                </div>
              </div>
            )}
          </div>

          <SchemaFieldsForm
            fieldSchema={fieldSchema}
            strictSchema={strictSchema}
            properties={draftProps}
            reservedKeys={coreReserved}
            readOnly={!editable}
            disabled={disabled}
            onChange={setDraftProps}
          />
        </div>
      </div>

      {/* Footer Actions */}
      {editable && (
        <div className="border-t border-line/60 bg-surface/50 p-3 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="edit-feature"
            disabled={
              disabled ||
              feature.geometry.type === "MultiLineString" ||
              feature.geometry.type === "MultiPolygon"
            }
            onClick={onEditGeometry}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-primary px-3 py-2 text-sm font-bold text-on-primary hover:bg-primary-hover active:scale-95 transition-colors disabled:opacity-40"
          >
            <Edit3 className="size-4" />
            {t("map.editFeature")}
          </button>

          {onOpenCadTools && (
            <button
              type="button"
              data-testid="inspector-open-cad"
              disabled={disabled}
              onClick={onOpenCadTools}
              title={t("cad.openTooltip")}
              aria-label={t("cad.openTooltip")}
              className="flex items-center justify-center size-9 rounded-[4px] border border-line-strong bg-surface-elevated text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
            >
              <Scissors className="size-4 text-primary" />
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => onDuplicate(false)}
            title={t("tools.duplicate")}
            aria-label={t("tools.duplicate")}
            className="flex items-center justify-center size-9 rounded-[4px] border border-line-strong bg-surface-elevated text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
          >
            <Copy className="size-4" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onDuplicate(true)}
            title={bufferLabel}
            aria-label={bufferLabel}
            className="flex items-center justify-center size-9 rounded-[4px] border border-line-strong bg-surface-elevated text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
          >
            <CircleDot className="size-4" />
          </button>

          {showDeleteConfirm ? (
            <div className="flex items-center gap-1 w-full justify-between pt-1.5 border-t border-line/40">
              <span className="text-sm text-danger font-bold">
                {t("tools.removeConfirm")}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-2.5 py-1 text-sm font-bold text-ink-muted hover:text-ink"
                >
                  {t("map.cancel")}
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="px-2.5 py-1 text-sm border border-danger bg-danger-subtle text-danger font-bold rounded-[4px] hover:bg-danger/15"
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
              className="flex items-center justify-center size-9 rounded-[4px] border border-line-strong bg-surface-elevated text-danger hover:bg-danger-subtle active:scale-95 transition-colors disabled:opacity-40"
            >
              <Trash2 className="size-4" />
            </button>
          )}
        </div>
      )}
    </aside>

    {promoteOpen && (
      <PromoteFeatureModal
        open={promoteOpen}
        feature={effectiveFeature}
        layerName={layerName}
        canEdit={canEdit}
        initialMode={promoteInitialMode}
        saveFeature={(id, input) => mapStore.saveFeature(id, input)}
        onUpdateProperties={onUpdateProperties}
        onPromoted={(result) => {
          if (result.parcelId) setLocalLinkedParcelId(result.parcelId);
          if (result.updatedFeature) setLocalFeatureVersion(result.updatedFeature.version);
        }}
        onClose={() => setPromoteOpen(false)}
      />
    )}
    </>
  );
}
