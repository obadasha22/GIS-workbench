import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  FilePlus2,
  Landmark,
  Layers,
  Link2,
  MapPin,
  X,
} from "lucide-react";
import {
  catalogCodes,
  catalogLabel,
  CONFIDENCE_LEVELS,
  hasAccess,
  LEGAL_CLASSES,
  OFFER_METHODS,
  OWNER_KINDS,
  PARCEL_SOURCES,
  subtypesOf,
  type DealType,
  type FeatureInput,
  type LegalClass,
  type MapFeature,
  type OfferMethod,
  type OwnerKind,
  type ParcelInput,
  type User,
} from "@damascus/shared";
import { formatGisNumber, gisLang } from "@damascus/ui";
import {
  extractFeaturePromoteDefaults,
  promoteFeatureToListingDraft,
  promoteFeatureToParcel,
  toPromoteErrorCode,
  type PromoteBackOffice,
  type PromoteListingResult,
  type PromoteParcelResult,
} from "../admin/data/promote";
import { useSession } from "../admin/session";
import { getPromoteStrings } from "../i18n/promote-strings";
import { useCatalog } from "../lib/catalog";

export type PromoteMode = "parcel" | "listing";

export interface PromoteFeatureModalProps {
  open: boolean;
  feature: MapFeature;
  layerName?: string;
  canEdit: boolean;
  initialMode?: PromoteMode;
  backOffice?: PromoteBackOffice | null;
  user?: Pick<User, "id" | "displayName" | "role"> | null;
  onSessionChanged?: () => void;
  saveFeature?: (id: string, input: FeatureInput) => Promise<MapFeature>;
  onUpdateProperties?: (properties: Record<string, unknown>) => void | Promise<void>;
  onPromoted?: (result: {
    mode: PromoteMode;
    parcelId: string | null;
    listingId?: string;
    updatedFeature?: MapFeature;
  }) => void;
  onClose: () => void;
}

const DRAFT_DEAL_TYPES: readonly DealType[] = ["sale", "rent", "investment", "partnership"];

const INPUT_CLASS =
  "w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none disabled:opacity-60";

function useOptionalSession() {
  try {
    return useSession();
  } catch {
    return null;
  }
}

function defaultDeadlineDate(): string {
  return new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
}

export default function PromoteFeatureModal({
  open,
  feature,
  layerName,
  canEdit,
  initialMode,
  backOffice,
  user,
  onSessionChanged,
  saveFeature,
  onUpdateProperties,
  onPromoted,
  onClose,
}: PromoteFeatureModalProps) {
  const { i18n } = useTranslation();
  const lang = gisLang(i18n.language);
  const s = getPromoteStrings(lang);
  const catalog = useCatalog();
  const session = useOptionalSession();
  const titleId = useId();

  const effectiveData = backOffice !== undefined ? backOffice : (session?.data ?? null);
  const effectiveUser = user !== undefined ? user : (session?.user ?? null);
  const effectiveChanged = onSessionChanged ?? session?.changed;

  const defaults = useMemo(
    () => extractFeaturePromoteDefaults(feature, layerName, catalog),
    [feature, layerName, catalog],
  );

  const canWriteParcel =
    canEdit && (!effectiveUser || hasAccess(effectiveUser as User, "editor"));
  const canWriteListing =
    canEdit && (!effectiveUser || hasAccess(effectiveUser as User, "agent"));
  const hasAnyWriteAccess = canWriteParcel || canWriteListing;

  const resolvedInitialMode: PromoteMode =
    initialMode ??
    (defaults.linkedParcelId || (!defaults.canCreateParcel && defaults.canCreateListing)
      ? "listing"
      : "parcel");

  const [mode, setMode] = useState<PromoteMode>(resolvedInitialMode);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [parcelResult, setParcelResult] = useState<PromoteParcelResult | null>(null);
  const [listingResult, setListingResult] = useState<PromoteListingResult | null>(null);
  const [activeLinkedParcelId, setActiveLinkedParcelId] = useState<string | null>(
    defaults.linkedParcelId,
  );

  // Parcel form state
  const [parcelCode, setParcelCode] = useState(defaults.parcelCode);
  const [cadastralZone, setCadastralZone] = useState(
    defaults.cadastralZone || defaults.locationSummary,
  );
  const [parcelTitleAr, setParcelTitleAr] = useState(defaults.titleAr);
  const [parcelTitleEn, setParcelTitleEn] = useState(defaults.titleEn);
  const [ownerKind, setOwnerKind] = useState<OwnerKind>(defaults.ownerKind);
  const [legalClass, setLegalClass] = useState<LegalClass | "">(defaults.legalClass ?? "");
  const [source, setSource] = useState<ParcelInput["source"]>(defaults.source);
  const [confidence, setConfidence] = useState<ParcelInput["confidence"]>(defaults.confidence);
  const [zoningNotes, setZoningNotes] = useState(defaults.zoningNotes);

  // Listing form state
  const [listingTitleAr, setListingTitleAr] = useState(defaults.titleAr);
  const [listingTitleEn, setListingTitleEn] = useState(defaults.titleEn);
  const [category, setCategory] = useState(defaults.category);
  const [subtype, setSubtype] = useState(defaults.subtype);
  const [dealType, setDealType] = useState<DealType>("sale");
  const [rentPeriod, setRentPeriod] = useState<"month" | "year">("month");
  const [offerMethod, setOfferMethod] = useState<OfferMethod>("direct");
  const [offerDeadline, setOfferDeadline] = useState(defaultDeadlineDate);
  const [areaText, setAreaText] = useState(defaults.areaSqM > 0 ? String(defaults.areaSqM) : "");
  const [contactName, setContactName] = useState(effectiveUser?.displayName ?? "");
  const [contactPhone, setContactPhone] = useState("");
  const [listingNotes, setListingNotes] = useState(defaults.zoningNotes);
  const [createParcelIfMissing, setCreateParcelIfMissing] = useState(defaults.canCreateParcel);

  // Reset modal state whenever opened for a feature.
  useEffect(() => {
    if (!open) return;
    setMode(resolvedInitialMode);
    setBusy(false);
    setErrorMsg(null);
    setParcelResult(null);
    setListingResult(null);
    setActiveLinkedParcelId(defaults.linkedParcelId);
    setParcelCode(defaults.parcelCode);
    setCadastralZone(defaults.cadastralZone || defaults.locationSummary);
    setParcelTitleAr(defaults.titleAr);
    setParcelTitleEn(defaults.titleEn);
    setOwnerKind(defaults.ownerKind);
    setLegalClass(defaults.legalClass ?? "");
    setSource(defaults.source);
    setConfidence(defaults.confidence);
    setZoningNotes(defaults.zoningNotes);
    setListingTitleAr(defaults.titleAr);
    setListingTitleEn(defaults.titleEn);
    setCategory(defaults.category);
    setSubtype(defaults.subtype);
    setDealType("sale");
    setRentPeriod("month");
    setOfferMethod("direct");
    setOfferDeadline(defaultDeadlineDate());
    setAreaText(defaults.areaSqM > 0 ? String(defaults.areaSqM) : "");
    setContactName(effectiveUser?.displayName ?? "");
    setContactPhone("");
    setListingNotes(defaults.zoningNotes);
    setCreateParcelIfMissing(defaults.canCreateParcel);
  }, [open, feature.id, defaults, resolvedInitialMode, effectiveUser?.displayName]);

  // Close on Escape key when idle.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const categories = catalogCodes(catalog, "listing_category");
  const subtypes = subtypesOf(catalog, category);

  const geometryLabel =
    feature.geometry.type === "Polygon"
      ? s.modal.geometryBadge.polygon
      : feature.geometry.type === "MultiPolygon"
        ? s.modal.geometryBadge.multiPolygon
        : feature.geometry.type === "Point"
          ? s.modal.geometryBadge.point
          : s.modal.geometryBadge.line;

  const formattedArea =
    defaults.areaSqM > 0
      ? formatGisNumber(defaults.areaSqM, lang, { maximumFractionDigits: 1 })
      : "0";
  const formattedDunums =
    defaults.dunums > 0
      ? formatGisNumber(defaults.dunums, lang, { maximumFractionDigits: 2 })
      : "0";
  const formattedVertices = formatGisNumber(defaults.vertices, lang, { maximumFractionDigits: 0 });
  const centroidText = defaults.centroid
    ? `${defaults.centroid[1].toFixed(5)}, ${defaults.centroid[0].toFixed(5)}`
    : null;

  function errorTextFor(err: unknown): string {
    const code = toPromoteErrorCode(err);
    return s.modal.errors[code] ?? s.modal.errors.generic;
  }

  function handleCategoryChange(nextCategory: string) {
    setCategory(nextCategory);
    const nextSubs = subtypesOf(catalog, nextCategory);
    setSubtype(nextSubs[0] ?? "");
  }

  async function handleParcelSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!effectiveData || !canWriteParcel || busy) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const result = await promoteFeatureToParcel(
        {
          data: effectiveData,
          saveFeature,
          onUpdateProperties,
          changed: effectiveChanged,
          user: effectiveUser,
          catalog,
        },
        feature,
        {
          parcelCode: parcelCode.trim(),
          cadastralZone: cadastralZone.trim(),
          locationSummary: cadastralZone.trim(),
          titleAr: parcelTitleAr.trim(),
          titleEn: parcelTitleEn.trim(),
          ownerKind,
          legalClass: legalClass || null,
          source,
          confidence,
          zoningNotes: zoningNotes.trim(),
        },
      );
      setParcelResult(result);
      setActiveLinkedParcelId(result.parcelId);
      if (parcelTitleAr.trim() && !listingTitleAr.trim()) {
        setListingTitleAr(parcelTitleAr.trim());
      }
      onPromoted?.({
        mode: "parcel",
        parcelId: result.parcelId,
        updatedFeature: result.updatedFeature,
      });
    } catch (err) {
      setErrorMsg(errorTextFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleListingSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!effectiveData || !canWriteListing || busy) return;
    setErrorMsg(null);
    const parsedArea = Number(
      areaText
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/[,٬\s]/g, ""),
    );
    if (!Number.isFinite(parsedArea) || parsedArea <= 0) {
      setErrorMsg(s.modal.errors.area_required);
      return;
    }
    setBusy(true);
    try {
      const targetFeature: MapFeature = activeLinkedParcelId
        ? { ...feature, linkedParcelId: activeLinkedParcelId }
        : feature;
      const result = await promoteFeatureToListingDraft(
        {
          data: effectiveData,
          saveFeature,
          onUpdateProperties,
          changed: effectiveChanged,
          user: effectiveUser,
          catalog,
        },
        targetFeature,
        {
          titleAr: listingTitleAr.trim(),
          titleEn: listingTitleEn.trim() || undefined,
          descriptionAr: listingNotes.trim() || undefined,
          category,
          subtype,
          dealType,
          rentPeriod: dealType === "rent" ? rentPeriod : undefined,
          offerMethod,
          offerDeadline: offerMethod !== "direct" ? offerDeadline : undefined,
          ownerKind,
          areaM2: parsedArea,
          contactName: contactName.trim() || undefined,
          contactPhone: contactPhone.trim() || undefined,
          useExistingParcel: true,
          createParcelIfMissing: !activeLinkedParcelId && createParcelIfMissing,
          parcelInput: {
            parcelCode: parcelCode.trim(),
            cadastralZone: cadastralZone.trim(),
            titleAr: listingTitleAr.trim(),
            titleEn: listingTitleEn.trim() || undefined,
            ownerKind,
            legalClass: legalClass || null,
            source,
            confidence,
            zoningNotes: zoningNotes.trim(),
          },
        },
      );
      setListingResult(result);
      if (result.parcelId) setActiveLinkedParcelId(result.parcelId);
      onPromoted?.({
        mode: "listing",
        parcelId: result.parcelId,
        listingId: result.listingId,
        updatedFeature: result.updatedFeature,
      });
    } catch (err) {
      setErrorMsg(errorTextFor(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="promote-feature-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="gis-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="solid-panel flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[4px] border border-line-strong bg-surface-raised shadow-md dark:shadow-none">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[2px] bg-primary-subtle text-primary">
              <Building2 className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-lg font-bold text-ink">
                {s.modal.title}
              </h2>
              <p className="mt-0.5 text-sm text-ink-muted">{s.modal.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={s.modal.close}
            data-testid="promote-modal-close"
            className="flex size-8 shrink-0 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Geometry Preview Badge */}
          <div
            data-testid="promote-geometry-badge"
            className="rounded-[4px] border border-line bg-surface p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[2px] bg-primary-subtle px-2.5 py-1 text-sm font-bold text-primary-strong">
                {feature.geometry.type === "Point" ? (
                  <MapPin className="size-4" aria-hidden="true" />
                ) : (
                  <Layers className="size-4" aria-hidden="true" />
                )}
                {geometryLabel}
              </span>
              {defaults.parcelCode && (
                <span className="inline-flex items-center gap-1 rounded-[2px] bg-gold-subtle px-2.5 py-1 text-sm font-bold text-gold-ink">
                  <span>{s.modal.geometryBadge.cadCodeLabel}:</span>
                  <span dir="ltr" className="font-mono">
                    {defaults.parcelCode}
                  </span>
                </span>
              )}
              {layerName && (
                <span className="truncate text-sm font-medium text-ink-muted">{layerName}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
              {defaults.areaSqM > 0 && (
                <>
                  <span className="text-ink-muted">
                    {s.modal.geometryBadge.areaLabel}:{" "}
                    <strong className="font-bold text-ink tabular-nums">
                      {formattedArea} {s.modal.geometryBadge.squareMetersUnit}
                    </strong>
                  </span>
                  <span className="text-ink-muted">
                    {s.modal.geometryBadge.dunumLabel}:{" "}
                    <strong className="font-bold text-ink tabular-nums">
                      {formattedDunums} {s.modal.geometryBadge.dunumsUnit}
                    </strong>
                  </span>
                </>
              )}
              {feature.geometry.type !== "Point" && (
                <span className="text-ink-muted">
                  {s.modal.geometryBadge.verticesLabel}:{" "}
                  <strong className="font-bold text-ink tabular-nums">{formattedVertices}</strong>
                </span>
              )}
              {centroidText && (
                <span className="text-ink-muted">
                  {s.modal.geometryBadge.centroidLabel}:{" "}
                  <strong dir="ltr" className="font-mono font-bold text-ink">
                    {centroidText}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* RBAC or missing session gate */}
          {!hasAnyWriteAccess ? (
            <div
              role="alert"
              data-testid="promote-access-denied"
              className="flex items-start gap-2.5 rounded-[4px] border border-danger/30 bg-danger-subtle p-3.5 text-sm text-danger"
            >
              <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-bold">{s.modal.accessDeniedTitle}</p>
                <p className="mt-0.5">{s.modal.accessDeniedBody}</p>
              </div>
            </div>
          ) : !effectiveData ? (
            <div
              role="alert"
              data-testid="promote-no-session"
              className="flex items-start gap-2.5 rounded-[4px] border border-warn/30 bg-warn-subtle p-3.5 text-sm text-warn"
            >
              <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <p className="font-medium">{s.modal.noSessionNotice}</p>
            </div>
          ) : (
            <>
              {/* Mode Tabs */}
              <div
                role="tablist"
                aria-label={s.modal.tabsLabel}
                className="grid grid-cols-2 gap-1.5 rounded-[4px] border border-line bg-surface p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "parcel"}
                  data-testid="promote-tab-parcel"
                  disabled={busy}
                  onClick={() => {
                    setMode("parcel");
                    setErrorMsg(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[2px] px-3 py-2 text-[15px] font-bold transition-colors ${
                    mode === "parcel"
                      ? "bg-primary text-on-primary"
                      : "text-ink-body hover:bg-surface-elevated"
                  }`}
                >
                  <Landmark className="size-4" aria-hidden="true" />
                  <span>{s.modal.tabParcel}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "listing"}
                  data-testid="promote-tab-listing"
                  disabled={busy}
                  onClick={() => {
                    setMode("listing");
                    setErrorMsg(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[2px] px-3 py-2 text-[15px] font-bold transition-colors ${
                    mode === "listing"
                      ? "bg-primary text-on-primary"
                      : "text-ink-body hover:bg-surface-elevated"
                  }`}
                >
                  <FilePlus2 className="size-4" aria-hidden="true" />
                  <span>{s.modal.tabListing}</span>
                </button>
              </div>

              {/* Error Banner */}
              {errorMsg && (
                <div
                  role="alert"
                  data-testid="promote-error"
                  className="flex items-start gap-2 rounded-[4px] border border-danger/30 bg-danger-subtle px-3.5 py-2.5 text-sm font-medium text-danger"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* TAB 1: CREATE PARCEL */}
              {mode === "parcel" && (
                <div role="tabpanel" data-testid="promote-parcel-panel" className="space-y-4">
                  {parcelResult ? (
                    <div
                      data-testid="promote-parcel-success"
                      className="space-y-3 rounded-[4px] border border-ok/30 bg-ok-subtle p-4"
                    >
                      <div className="flex items-start gap-2.5 text-ok">
                        <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                        <div>
                          <h3 className="text-base font-bold">
                            {s.modal.success.parcelCreatedTitle}
                          </h3>
                          <p className="mt-0.5 text-sm text-ink-body">
                            {parcelResult.featureLinked
                              ? s.modal.success.parcelCreatedBody
                              : s.modal.success.parcelLinkWarning}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={parcelResult.parcelDetailUrl}
                          data-testid="promote-open-parcel-link"
                          className="inline-flex items-center gap-1.5 rounded-[4px] bg-primary px-3.5 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover"
                        >
                          <span>{s.modal.success.openParcelDetail}</span>
                          <ArrowUpRight className="size-4 gis-icon-rtl" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          data-testid="promote-switch-to-listing-after-parcel"
                          onClick={() => {
                            setMode("listing");
                            setErrorMsg(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface"
                        >
                          <FilePlus2 className="size-4" aria-hidden="true" />
                          <span>{s.modal.success.createListingNow}</span>
                        </button>
                      </div>
                    </div>
                  ) : !canWriteParcel ? (
                    <div className="rounded-[4px] border border-danger/30 bg-danger-subtle p-3.5 text-sm font-medium text-danger">
                      {s.modal.accessDeniedBody}
                    </div>
                  ) : !defaults.canCreateParcel ? (
                    <div
                      data-testid="promote-parcel-ineligible"
                      className="space-y-3 rounded-[4px] border border-warn/30 bg-warn-subtle p-4 text-sm text-warn"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                        <div>
                          <p className="font-bold">
                            {defaults.parcelEligibilityReason === "outside_region"
                              ? s.modal.eligibility.outsideRegion
                              : defaults.parcelEligibilityReason === "invalid_geometry"
                                ? s.modal.eligibility.invalidGeometry
                                : s.modal.eligibility.polygonRequiredTitle}
                          </p>
                          <p className="mt-1 text-ink-body">
                            {s.modal.eligibility.polygonRequiredBody}
                          </p>
                        </div>
                      </div>
                      {defaults.canCreateListing && (
                        <button
                          type="button"
                          onClick={() => setMode("listing")}
                          className="inline-flex items-center gap-1.5 rounded-[4px] bg-primary px-3.5 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover"
                        >
                          <span>{s.modal.eligibility.switchToListing}</span>
                          <ArrowUpRight className="size-4 gis-icon-rtl" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <form
                      id="promote-parcel-form"
                      onSubmit={(e) => void handleParcelSubmit(e)}
                      className="space-y-3.5"
                    >
                      {activeLinkedParcelId && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-ok/30 bg-ok-subtle px-3.5 py-2.5 text-sm">
                          <div className="flex items-center gap-2 text-ok font-bold">
                            <Link2 className="size-4 shrink-0" aria-hidden="true" />
                            <span>{s.modal.alreadyLinked.title}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <a
                              href={`/admin/parcels?id=${encodeURIComponent(activeLinkedParcelId)}`}
                              className="inline-flex items-center gap-1 font-bold text-link hover:underline"
                            >
                              <span>{s.modal.alreadyLinked.openParcel}</span>
                              <ArrowUpRight className="size-3.5 gis-icon-rtl" aria-hidden="true" />
                            </a>
                            <button
                              type="button"
                              onClick={() => setMode("listing")}
                              className="rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
                            >
                              {s.modal.alreadyLinked.createListingInstead}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.parcelCodeLabel}</span>
                          <input
                            type="text"
                            value={parcelCode}
                            onChange={(e) => setParcelCode(e.target.value)}
                            placeholder={s.modal.parcelForm.parcelCodePlaceholder}
                            disabled={busy}
                            data-testid="promote-parcel-code"
                            className={INPUT_CLASS}
                          />
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">
                            {s.modal.parcelForm.cadastralZoneLabel}
                          </span>
                          <input
                            type="text"
                            value={cadastralZone}
                            onChange={(e) => setCadastralZone(e.target.value)}
                            placeholder={s.modal.parcelForm.cadastralZonePlaceholder}
                            disabled={busy}
                            data-testid="promote-cadastral-zone"
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>
                      <p className="text-sm text-ink-muted">{s.modal.parcelForm.parcelCodeHint}</p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.titleArLabel}</span>
                          <input
                            type="text"
                            value={parcelTitleAr}
                            onChange={(e) => setParcelTitleAr(e.target.value)}
                            placeholder={s.modal.parcelForm.titleArPlaceholder}
                            disabled={busy}
                            className={INPUT_CLASS}
                          />
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.titleEnLabel}</span>
                          <input
                            type="text"
                            dir="ltr"
                            value={parcelTitleEn}
                            onChange={(e) => setParcelTitleEn(e.target.value)}
                            placeholder={s.modal.parcelForm.titleEnPlaceholder}
                            disabled={busy}
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.ownerKindLabel}</span>
                          <select
                            value={ownerKind}
                            onChange={(e) => setOwnerKind(e.target.value as OwnerKind)}
                            disabled={busy}
                            data-testid="promote-parcel-owner-kind"
                            className={INPUT_CLASS}
                          >
                            {OWNER_KINDS.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "owner_kind", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.legalClassLabel}</span>
                          <select
                            value={legalClass}
                            onChange={(e) => setLegalClass(e.target.value as LegalClass | "")}
                            disabled={busy}
                            className={INPUT_CLASS}
                          >
                            <option value="">{s.modal.parcelForm.legalClassUnknown}</option>
                            {LEGAL_CLASSES.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "legal_class", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.sourceLabel}</span>
                          <select
                            value={source}
                            onChange={(e) => setSource(e.target.value as ParcelInput["source"])}
                            disabled={busy}
                            className={INPUT_CLASS}
                          >
                            {PARCEL_SOURCES.map((code) => (
                              <option key={code} value={code}>
                                {s.modal.parcelForm.sources[code]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.parcelForm.confidenceLabel}</span>
                          <select
                            value={confidence}
                            onChange={(e) =>
                              setConfidence(e.target.value as ParcelInput["confidence"])
                            }
                            disabled={busy}
                            className={INPUT_CLASS}
                          >
                            {CONFIDENCE_LEVELS.map((code) => (
                              <option key={code} value={code}>
                                {s.modal.parcelForm.confidenceLevels[code]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="block text-sm font-bold text-ink-muted">
                        <span className="mb-1 block">{s.modal.parcelForm.zoningNotesLabel}</span>
                        <textarea
                          rows={2}
                          value={zoningNotes}
                          onChange={(e) => setZoningNotes(e.target.value)}
                          placeholder={s.modal.parcelForm.zoningNotesPlaceholder}
                          disabled={busy}
                          className={INPUT_CLASS}
                        />
                      </label>
                    </form>
                  )}
                </div>
              )}

              {/* TAB 2: CREATE LISTING DRAFT */}
              {mode === "listing" && (
                <div role="tabpanel" data-testid="promote-listing-panel" className="space-y-4">
                  {listingResult ? (
                    <div
                      data-testid="promote-listing-success"
                      className="space-y-3 rounded-[4px] border border-ok/30 bg-ok-subtle p-4"
                    >
                      <div className="flex items-start gap-2.5 text-ok">
                        <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                        <div>
                          <h3 className="text-base font-bold">
                            {s.modal.success.listingCreatedTitle}
                          </h3>
                          <p className="mt-0.5 text-sm text-ink-body">
                            {s.modal.success.listingCreatedBody}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={listingResult.listingDetailUrl}
                          data-testid="promote-open-listing-detail-link"
                          className="inline-flex items-center gap-1.5 rounded-[4px] bg-primary px-3.5 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover"
                        >
                          <span>{s.modal.success.openListingDetail}</span>
                          <ArrowUpRight className="size-4 gis-icon-rtl" aria-hidden="true" />
                        </a>
                        <a
                          href={listingResult.listingUrl}
                          data-testid="promote-open-listings-link"
                          className="inline-flex items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface"
                        >
                          <span>{s.modal.success.openListings}</span>
                          <ArrowUpRight className="size-4 gis-icon-rtl" aria-hidden="true" />
                        </a>
                        {listingResult.parcelDetailUrl && (
                          <a
                            href={listingResult.parcelDetailUrl}
                            className="inline-flex items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface"
                          >
                            <span>{s.modal.success.openParcelDetail}</span>
                            <ArrowUpRight className="size-4 gis-icon-rtl" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  ) : !defaults.canCreateListing ? (
                    <div
                      data-testid="promote-listing-ineligible"
                      className="flex items-start gap-2.5 rounded-[4px] border border-warn/30 bg-warn-subtle p-4 text-sm text-warn"
                    >
                      <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-bold">
                          {defaults.listingEligibilityReason === "outside_region"
                            ? s.modal.eligibility.outsideRegion
                            : s.modal.eligibility.pointOrPolygonRequiredTitle}
                        </p>
                        <p className="mt-1 text-ink-body">
                          {s.modal.eligibility.pointOrPolygonRequiredBody}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <form
                      id="promote-listing-form"
                      onSubmit={(e) => void handleListingSubmit(e)}
                      className="space-y-3.5"
                    >
                      {/* Linked Parcel Status Card */}
                      {activeLinkedParcelId ? (
                        <div
                          data-testid="promote-listing-linked-status"
                          className="flex items-start gap-2.5 rounded-[4px] border border-ok/30 bg-ok-subtle p-3 text-sm"
                        >
                          <Link2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-ok">
                              {s.modal.listingForm.linkedStatusExistingTitle}
                            </p>
                            <p className="text-ink-body">
                              {s.modal.listingForm.linkedStatusExistingBody}
                            </p>
                          </div>
                          <a
                            href={`/admin/parcels?id=${encodeURIComponent(activeLinkedParcelId)}`}
                            className="inline-flex shrink-0 items-center gap-1 font-bold text-link hover:underline"
                          >
                            <span>{s.modal.alreadyLinked.openParcel}</span>
                            <ArrowUpRight className="size-3.5 gis-icon-rtl" aria-hidden="true" />
                          </a>
                        </div>
                      ) : defaults.canCreateParcel && canWriteParcel ? (
                        <label className="flex items-start gap-2.5 rounded-[4px] border border-line bg-surface p-3 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={createParcelIfMissing}
                            onChange={(e) => setCreateParcelIfMissing(e.target.checked)}
                            disabled={busy}
                            data-testid="promote-auto-create-parcel"
                            className="mt-1 size-4 shrink-0 accent-primary"
                          />
                          <span>
                            <span className="block font-bold text-ink">
                              {s.modal.listingForm.linkedStatusAutoParcelLabel}
                            </span>
                            <span className="block text-ink-muted">
                              {s.modal.listingForm.linkedStatusAutoParcelHint}
                            </span>
                          </span>
                        </label>
                      ) : (
                        <div className="flex items-start gap-2.5 rounded-[4px] border border-line bg-gold-subtle p-3 text-sm text-gold-ink">
                          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <div>
                            <p className="font-bold">
                              {s.modal.listingForm.linkedStatusPointTitle}
                            </p>
                            <p className="mt-0.5 text-ink-body">
                              {s.modal.listingForm.linkedStatusPointBody}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.titleArLabel}</span>
                          <input
                            type="text"
                            required
                            value={listingTitleAr}
                            onChange={(e) => setListingTitleAr(e.target.value)}
                            placeholder={s.modal.listingForm.titleArPlaceholder}
                            disabled={busy}
                            data-testid="promote-listing-title-ar"
                            className={INPUT_CLASS}
                          />
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.titleEnLabel}</span>
                          <input
                            type="text"
                            dir="ltr"
                            value={listingTitleEn}
                            onChange={(e) => setListingTitleEn(e.target.value)}
                            placeholder={s.modal.listingForm.titleEnPlaceholder}
                            disabled={busy}
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.categoryLabel}</span>
                          <select
                            value={category}
                            onChange={(e) => handleCategoryChange(e.target.value)}
                            disabled={busy}
                            data-testid="promote-listing-category"
                            className={INPUT_CLASS}
                          >
                            {categories.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "listing_category", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.subtypeLabel}</span>
                          <select
                            value={subtype}
                            onChange={(e) => setSubtype(e.target.value)}
                            disabled={busy}
                            data-testid="promote-listing-subtype"
                            className={INPUT_CLASS}
                          >
                            {subtypes.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "listing_subtype", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.dealTypeLabel}</span>
                          <select
                            value={dealType}
                            onChange={(e) => setDealType(e.target.value as DealType)}
                            disabled={busy}
                            data-testid="promote-listing-deal-type"
                            className={INPUT_CLASS}
                          >
                            {DRAFT_DEAL_TYPES.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "deal_type", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.offerMethodLabel}</span>
                          <select
                            value={offerMethod}
                            onChange={(e) => setOfferMethod(e.target.value as OfferMethod)}
                            disabled={busy}
                            data-testid="promote-listing-offer-method"
                            className={INPUT_CLASS}
                          >
                            {OFFER_METHODS.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "offer_method", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.areaLabel}</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            required
                            value={areaText}
                            onChange={(e) => setAreaText(e.target.value)}
                            placeholder={s.modal.listingForm.areaPlaceholder}
                            disabled={busy}
                            data-testid="promote-listing-area"
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>

                      {(dealType === "rent" || offerMethod !== "direct") && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {dealType === "rent" && (
                            <label className="block text-sm font-bold text-ink-muted">
                              <span className="mb-1 block">
                                {s.modal.listingForm.rentPeriodLabel}
                              </span>
                              <select
                                value={rentPeriod}
                                onChange={(e) =>
                                  setRentPeriod(e.target.value as "month" | "year")
                                }
                                disabled={busy}
                                className={INPUT_CLASS}
                              >
                                <option value="month">{s.modal.listingForm.rentPeriodMonth}</option>
                                <option value="year">{s.modal.listingForm.rentPeriodYear}</option>
                              </select>
                            </label>
                          )}
                          {offerMethod !== "direct" && (
                            <label className="block text-sm font-bold text-ink-muted">
                              <span className="mb-1 block">
                                {s.modal.listingForm.offerDeadlineLabel}
                              </span>
                              <input
                                type="date"
                                dir="ltr"
                                value={offerDeadline}
                                onChange={(e) => setOfferDeadline(e.target.value)}
                                disabled={busy}
                                className={INPUT_CLASS}
                              />
                            </label>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.ownerKindLabel}</span>
                          <select
                            value={ownerKind}
                            onChange={(e) => setOwnerKind(e.target.value as OwnerKind)}
                            disabled={busy}
                            className={INPUT_CLASS}
                          >
                            {OWNER_KINDS.map((code) => (
                              <option key={code} value={code}>
                                {catalogLabel(catalog, "owner_kind", code, lang) ?? code}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">{s.modal.listingForm.contactNameLabel}</span>
                          <input
                            type="text"
                            value={contactName}
                            onChange={(e) => setContactName(e.target.value)}
                            placeholder={s.modal.listingForm.contactNamePlaceholder}
                            disabled={busy}
                            className={INPUT_CLASS}
                          />
                        </label>
                        <label className="block text-sm font-bold text-ink-muted">
                          <span className="mb-1 block">
                            {s.modal.listingForm.contactPhoneLabel}
                          </span>
                          <input
                            type="tel"
                            dir="ltr"
                            value={contactPhone}
                            onChange={(e) => setContactPhone(e.target.value)}
                            placeholder={s.modal.listingForm.contactPhonePlaceholder}
                            disabled={busy}
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>

                      <label className="block text-sm font-bold text-ink-muted">
                        <span className="mb-1 block">{s.modal.listingForm.notesLabel}</span>
                        <textarea
                          rows={2}
                          value={listingNotes}
                          onChange={(e) => setListingNotes(e.target.value)}
                          placeholder={s.modal.listingForm.notesPlaceholder}
                          disabled={busy}
                          className={INPUT_CLASS}
                        />
                      </label>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-line bg-surface px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-[4px] border border-line-strong bg-surface-elevated px-4 py-2 text-[15px] font-bold text-ink hover:bg-surface disabled:opacity-50"
          >
            {parcelResult || listingResult ? s.modal.success.done : s.modal.cancel}
          </button>

          {hasAnyWriteAccess &&
            effectiveData &&
            mode === "parcel" &&
            !parcelResult &&
            canWriteParcel &&
            defaults.canCreateParcel && (
              <button
                type="submit"
                form="promote-parcel-form"
                disabled={busy}
                data-testid="promote-parcel-submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-primary px-4 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover disabled:opacity-50"
              >
                <Landmark className="size-4" aria-hidden="true" />
                <span>{busy ? s.modal.parcelForm.submitting : s.modal.parcelForm.submit}</span>
              </button>
            )}

          {hasAnyWriteAccess &&
            effectiveData &&
            mode === "listing" &&
            !listingResult &&
            canWriteListing &&
            defaults.canCreateListing && (
              <button
                type="submit"
                form="promote-listing-form"
                disabled={busy}
                data-testid="promote-listing-submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-primary px-4 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover disabled:opacity-50"
              >
                <FilePlus2 className="size-4" aria-hidden="true" />
                <span>{busy ? s.modal.listingForm.submitting : s.modal.listingForm.submit}</span>
              </button>
            )}
        </div>
      </div>
    </div>
  );
}
