import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { MapPin, Send } from "lucide-react";
import {
  canTransition,
  catalogCodes,
  CURRENCIES,
  LISTING_TRANSITIONS,
  subtypesOf,
  type Layer,
  type Listing,
  type ListingCategory,
  type MapFeature,
} from "@damascus/shared";
import MapCanvas, { type MapHandle } from "../map/MapCanvas";
import "../map/workspace.css";
import { RequireAccess } from "./AdminLayout";
import { useCatalog } from "../lib/catalog";
import { useFormat } from "./format";
import {
  buildListingInput,
  dealTypesOf,
  LISTING_DAYS,
  listingForm,
  newListingForm,
  type ListingForm,
} from "./listing-form";
import AgentListingWizard from "./AgentListingWizard";
import PhotoGallery, { photoError, PhotoQueue } from "./PhotoGallery";
import { uploadPhotos } from "./photos";
import OfferFields from "./OfferFields";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";

/** /admin/listings/:id ("new" for a new listing). */
export default function ListingEditorPage() {
  const { id = "new" } = useParams();
  return (
    <RequireAccess page="listings">
      <Loaded key={id} id={id} />
    </RequireAccess>
  );
}

function Loaded({ id }: { id: string }) {
  const { t } = useTranslation();
  const { user } = useSession();
  const state = useLoad(
    (back) => (id === "new" ? Promise.resolve(undefined) : back.listing(id)),
    [id],
  );
  if (state.error)
    return <FormMessage tone="error">{t(`admin.errors.${state.error}`)}</FormMessage>;
  // A licensed agent starts a listing from the land (V4-6).
  if (id === "new" && user?.role === "agent") return <AgentListingWizard />;
  if (id !== "new" && !state.data)
    return <p className="p-4 text-sm text-ink-muted">{t("admin.loading")}</p>;
  return <ListingEditor stored={state.data} />;
}

const LOCATION_LAYER: Layer = {
  id: "00000000-0000-4000-8000-00000000b001",
  name: "listing",
  color: "#037E87",
  kind: "general",
  published: false,
  version: 1,
  updatedAt: "2026-10-29T00:00:00Z",
};

function ListingEditor({ stored }: { stored: Listing | undefined }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, user, changed } = useSession();
  const format = useFormat();
  const catalog = useCatalog();
  // Hidden codes are not offered, except the one the listing already holds.
  const offered = (codes: string[], held: string) =>
    codes.includes(held) || !held ? codes : [held, ...codes];
  const canvas = useRef<MapHandle>(null);
  const [ready, setReady] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [form, setForm] = useState<ListingForm>(() =>
    stored ? listingForm(stored) : newListingForm(user?.displayName ?? ""),
  );
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Photos picked before the first save; uploaded right after it.
  const [queued, setQueued] = useState<File[]>([]);
  const projects = useLoad((back) => back.projects(), []).data ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const { input, invalid } = buildListingInput(form, stored, today);
  const unsaved =
    !stored ||
    JSON.stringify(buildListingInput(listingForm(stored), stored, today).input) !==
      JSON.stringify(input);
  const set = (patch: Partial<ListingForm>) => {
    setMessage(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const id = stored?.id;
  const features: MapFeature[] =
    form.location && !placing
      ? [
          {
            id: id ?? LOCATION_LAYER.id,
            layerId: LOCATION_LAYER.id,
            geometry: form.location,
            properties: {},
            version: 1,
            updatedAt: "2026-10-29T00:00:00Z",
          },
        ]
      : [];
  const canSend =
    stored &&
    user &&
    canTransition(LISTING_TRANSITIONS, stored.status, "in_review", {
      role: user.role,
      isAuthor: stored.authorId === user.id,
    });

  function category(next: ListingCategory) {
    const deals = dealTypesOf(next);
    set({
      category: next,
      subtype: subtypesOf(catalog, next)[0] ?? "",
      dealType: deals.includes(form.dealType) ? form.dealType : deals[0]!,
    });
  }
  async function save() {
    if (invalid.length) {
      setMessage({
        tone: "error",
        text: t("admin.listings.check", {
          fields: format.list(invalid.map((key) => t(`admin.listings.fields.${key}`))),
        }),
      });
      return;
    }
    setBusy(true);
    try {
      const listingId = id ?? crypto.randomUUID();
      const saved = await data.putListing(listingId, input);
      changed();
      if (!id && queued.length) {
        try {
          await uploadPhotos(data, { type: "listing", id: saved.id }, queued, 0);
        } catch (error) {
          // The listing is saved; its page shows the photos that made it, to add the rest.
          alert(photoError(t, error));
        }
        changed();
      }
      if (!id) navigate(`/admin/listings/${saved.id}`, { replace: true });
      else setMessage({ tone: "ok", text: t("admin.listings.saved") });
    } catch (error) {
      setMessage({ tone: "error", text: t(`admin.errors.${errorCode(error)}`) });
    } finally {
      setBusy(false);
    }
  }
  async function sendToReview(listing: Listing) {
    setBusy(true);
    try {
      await data.listingStatus(listing.id, {
        to: "in_review",
        note: null,
        version: listing.version,
      });
      changed();
      setMessage({ tone: "ok", text: t("admin.listings.sentToReview") });
    } catch (error) {
      setMessage({ tone: "error", text: t(`admin.errors.${errorCode(error)}`) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <div className="flex items-center gap-2">
        <h1 className="min-w-0 flex-1 truncate text-2xl font-bold text-ink">
          {stored ? stored.title.ar : t("admin.listings.new")}
        </h1>
        {stored && <StatusBadge status={stored.status} />}
      </div>
      {stored &&
        (stored.status === "active" || stored.status === "under_offer") &&
        user?.role === "agent" && (
          <p className="text-sm text-ink-muted">{t("admin.listings.editGoesToReview")}</p>
        )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("admin.listings.fields.category")}>
          <select
            className={inputClass}
            value={form.category}
            onChange={(e) => category(e.target.value as ListingCategory)}
          >
            {offered(catalogCodes(catalog, "listing_category"), form.category).map((code) => (
              <option key={code} value={code}>
                {format.label("listing_category", code)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("admin.listings.fields.subtype")}>
          <select
            className={inputClass}
            value={form.subtype}
            onChange={(e) => set({ subtype: e.target.value })}
          >
            {offered(subtypesOf(catalog, form.category), form.subtype).map((code) => (
              <option key={code} value={code}>
                {format.label("listing_subtype", code)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("admin.listings.fields.dealType")}>
          <select
            className={inputClass}
            value={form.dealType}
            onChange={(e) => set({ dealType: e.target.value as ListingForm["dealType"] })}
          >
            {dealTypesOf(form.category).map((code) => (
              <option key={code} value={code}>
                {format.label("deal_type", code)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {form.dealType === "project" && (
        <Field label={t("admin.listings.fields.projectId")}>
          <select
            className={inputClass}
            value={form.projectId ?? ""}
            onChange={(e) => set({ projectId: e.target.value || null })}
          >
            <option value="" disabled>
              {t("admin.choose")}
            </option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name.ar}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label={t("admin.listings.fields.title")}>
        <input
          className={inputClass}
          value={form.title}
          maxLength={160}
          onChange={(e) => set({ title: e.target.value })}
        />
      </Field>
      <Field label={t("admin.listings.fields.description")}>
        <textarea
          className={`${inputClass} min-h-28`}
          value={form.description}
          maxLength={5000}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("admin.listings.fields.price")}>
          <div className="flex gap-2">
            <input
              className={`${inputClass} min-w-0`}
              inputMode="numeric"
              value={form.amount}
              disabled={form.onRequest}
              onChange={(e) => set({ amount: e.target.value })}
            />
            <select
              className={`${inputClass.replace("w-full", "w-24")} shrink-0`}
              value={form.currency}
              disabled={form.onRequest}
              aria-label={t("admin.listings.currency")}
              onChange={(e) => set({ currency: e.target.value as ListingForm["currency"] })}
            >
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {t(`admin.listings.currencies.${code}`)}
                </option>
              ))}
            </select>
          </div>
        </Field>
        {form.dealType === "rent" && (
          <Field label={t("admin.listings.fields.rentPeriod")}>
            <select
              className={inputClass}
              value={form.rentPeriod}
              onChange={(e) => set({ rentPeriod: e.target.value as ListingForm["rentPeriod"] })}
            >
              <option value="month">{t("admin.listings.perMonth")}</option>
              <option value="year">{t("admin.listings.perYear")}</option>
            </select>
          </Field>
        )}
        <Field label={t("admin.listings.fields.areaM2")}>
          <input
            className={inputClass}
            inputMode="decimal"
            value={form.area}
            onChange={(e) => set({ area: e.target.value })}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-base font-medium text-ink-body">
        <input
          type="checkbox"
          checked={form.onRequest}
          onChange={(e) => set({ onRequest: e.target.checked })}
          className="size-4 accent-primary"
        />
        {t(form.offerMethod === "direct" ? "admin.listings.onRequest" : "admin.listings.byBid")}
      </label>

      <OfferFields form={form} set={set} />

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-ink-muted">
            {t("admin.listings.fields.location")}
          </span>
          <Button
            onClick={() => {
              if (!ready) return;
              canvas.current?.begin("Point");
              setPlacing(true);
            }}
            disabled={!ready || placing}
          >
            <MapPin className="size-4" aria-hidden="true" />
            {t(form.location ? "admin.listings.moveLocation" : "admin.listings.setLocation")}
          </Button>
        </div>
        {placing && (
          <p className="mb-1.5 text-sm font-medium text-primary">
            {t("admin.listings.locationHint")}
          </p>
        )}
        <div className="gis-map-plain relative h-72 overflow-hidden rounded-[4px] border border-line">
          <MapCanvas
            ref={canvas}
            features={features}
            layers={[LOCATION_LAYER]}
            selected={form.location && !placing ? (id ?? LOCATION_LAYER.id) : null}
            editing={null}
            onSelect={() => undefined}
            onCreated={(geometry) => {
              if (geometry.type !== "Point") return;
              set({ location: { type: "Point", coordinates: geometry.coordinates } });
              setPlacing(false);
              setTimeout(() => canvas.current?.cancel());
            }}
            onReady={setReady}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("admin.listings.contactName")}>
          <input
            className={inputClass}
            value={form.contactName}
            maxLength={100}
            onChange={(e) => set({ contactName: e.target.value })}
          />
        </Field>
        <Field label={t("admin.listings.contactPhone")}>
          <input
            className={inputClass}
            dir="ltr"
            type="tel"
            placeholder="+963 9xx xxx xxx"
            value={form.contactPhone}
            onChange={(e) => set({ contactPhone: e.target.value })}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-base font-medium text-ink-body">
        <input
          type="checkbox"
          checked={form.whatsapp}
          onChange={(e) => set({ whatsapp: e.target.checked })}
          className="size-4 accent-primary"
        />
        {t("admin.listings.whatsapp")}
      </label>
      <p className="text-sm text-ink-muted">
        {stored
          ? t("admin.listings.validUntil", { day: format.date(stored.validUntil) })
          : t("admin.listings.validDays", { days: format.number(LISTING_DAYS) })}
      </p>

      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      <div className="flex flex-wrap gap-2">
        <Button tone="primary" onClick={save} disabled={busy || !unsaved}>
          {t("admin.save")}
        </Button>
        {canSend && !unsaved && (
          <Button onClick={() => sendToReview(stored)} disabled={busy}>
            <Send className="size-4 gis-icon-rtl" aria-hidden="true" />
            {t("admin.sendToReview")}
          </Button>
        )}
        <Button onClick={() => navigate("/admin/listings")}>{t("admin.back")}</Button>
      </div>

      {stored ? (
        <PhotoGallery owner={{ type: "listing", id: stored.id }} />
      ) : (
        <PhotoQueue files={queued} onChange={setQueued} />
      )}
    </section>
  );
}
