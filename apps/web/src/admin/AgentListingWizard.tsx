import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { FileText, PenLine, Send } from "lucide-react";
import { Stepper } from "@damascus/ui";
import {
  catalogCodes,
  CURRENCIES,
  subtypesOf,
  type Listing,
  type ListingCategory,
  type SelectableParcel,
} from "@damascus/shared";
import MapCanvas, { type MapHandle } from "../map/MapCanvas";
import "../map/workspace.css";
import { useCatalog } from "../lib/catalog";
import { useFormat } from "./format";
import { areaM2, pointOnSurface } from "./geometry";
import { buildListingInput, dealTypesOf, newListingForm, type ListingForm } from "./listing-form";
import PhotoGallery from "./PhotoGallery";
import { MINE, outlineFeatures, PUBLISHED } from "./outline-map";
import OfferFields from "./OfferFields";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

// The licensed agent's new listing (V4-6), in four steps: choose or draw the land, classify
// and offer, photos and contact with the authority document, send to review.

const STEPS = ["land", "offer", "photos", "send"] as const;

export default function AgentListingWizard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, user, changed } = useSession();
  const format = useFormat();
  const catalog = useCatalog();
  const canvas = useRef<MapHandle>(null);
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [form, setForm] = useState<ListingForm>(() => newListingForm(user?.displayName ?? ""));
  const [stored, setStored] = useState<Listing | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [drawn, setDrawn] = useState<SelectableParcel[]>([]);
  const loaded = useLoad((back) => back.selectableParcels(), []).data ?? [];
  const parcels = [...loaded, ...drawn.filter((d) => !loaded.some((p) => p.id === d.id))];
  const chosen = parcels.find((p) => p.id === form.parcelId);
  const documents = (
    useLoad((back) => (stored ? back.listing(stored.id) : Promise.resolve(null)), [stored?.id]).data
      ?.media ?? []
  ).filter((m) => m.kind === "document");
  const today = new Date().toISOString().slice(0, 10);
  const { input, invalid } = buildListingInput(form, stored, today);

  const set = (patch: Partial<ListingForm>) => {
    setMessage(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const fail = (error: unknown) =>
    setMessage({ tone: "error", text: t(`admin.errors.${errorCode(error)}`) });

  function choose(parcel: SelectableParcel) {
    set({
      parcelId: parcel.id,
      location: pointOnSurface(parcel.geometry),
      area: form.area || String(Math.round(parcel.areaMeasuredM2)),
    });
  }

  /** Saves the draft; false when the form is not complete enough for the contract. */
  async function save(): Promise<Listing | null> {
    if (invalid.length) {
      setMessage({
        tone: "error",
        text: t("admin.listings.check", {
          fields: format.list(invalid.map((key) => t(`admin.listings.fields.${key}`))),
        }),
      });
      return null;
    }
    setBusy(true);
    try {
      const saved = await data.putListing(stored?.id ?? crypto.randomUUID(), {
        ...input,
        version: stored?.version ?? 0,
      });
      setStored(saved);
      changed();
      return saved;
    } catch (error) {
      fail(error);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    if (step === 0 && !form.parcelId) {
      setMessage({ tone: "error", text: t("admin.agentFlow.chooseFirst") });
      return;
    }
    // From the offer on, the listing is saved so photos and the document can join it.
    if (step >= 1 && !(await save())) return;
    setMessage(null);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  async function saveDraft() {
    if (await save()) setMessage({ tone: "ok", text: t("admin.agentFlow.draftSaved") });
  }

  async function send() {
    const saved = await save();
    if (!saved) return;
    setBusy(true);
    try {
      await data.listingStatus(saved.id, { to: "in_review", note: null, version: saved.version });
      changed();
      navigate(`/admin/listings/${saved.id}`, { replace: true });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }

  async function uploadDocument(file: File) {
    if (!stored) return;
    setBusy(true);
    setMessage(null);
    try {
      await data.uploadMedia(file, {
        ownerType: "listing",
        ownerId: stored.id,
        kind: "document",
        caption: null,
        position: 0,
        visibility: "staff",
      });
      changed();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }

  function category(next: ListingCategory) {
    set({ category: next, subtype: subtypesOf(catalog, next)[0] ?? "" });
  }

  return (
    <section className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <h1 className="text-2xl font-bold text-ink">{t("admin.agentFlow.title")}</h1>
      <Stepper steps={STEPS.map((key) => t(`admin.agentFlow.steps.${key}`))} current={step} />

      {step === 0 && (
        <div className="space-y-2.5">
          <p className="text-base font-medium text-ink-body">{t("admin.agentFlow.landHint")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => {
                if (!ready) return;
                canvas.current?.begin("Polygon");
                setDrawing(true);
              }}
              disabled={!ready || drawing || busy}
            >
              <PenLine className="size-4" aria-hidden="true" />
              {t("admin.agentFlow.drawNew")}
            </Button>
            {drawing && (
              <span className="text-sm font-medium text-primary">
                {t("admin.agentFlow.drawHint")}
              </span>
            )}
          </div>
          <div className="gis-map-plain relative h-80 overflow-hidden rounded-[4px] border border-line">
            <MapCanvas
              ref={canvas}
              features={outlineFeatures(parcels)}
              layers={[PUBLISHED, MINE]}
              selected={form.parcelId}
              editing={null}
              onSelect={(id) => {
                const parcel = parcels.find((p) => p.id === id);
                if (parcel && !drawing) choose(parcel);
              }}
              onCreated={(geometry) => {
                if (geometry.type !== "Polygon") return;
                setDrawing(false);
                setTimeout(() => canvas.current?.cancel());
                const id = crypto.randomUUID();
                setBusy(true);
                data
                  .createAgentParcel({ id, geometry, notes: null })
                  .then((parcel) => {
                    const outline: SelectableParcel = {
                      id: parcel.id,
                      geometry: parcel.geometry,
                      areaMeasuredM2: areaM2(parcel.geometry),
                      adminArea: parcel.adminArea,
                      legalClass: parcel.legalClass,
                      status: parcel.status,
                      source: parcel.source,
                      approximate: parcel.approximate,
                      mine: true,
                    };
                    setDrawn((list) => [...list, outline]);
                    choose(outline);
                  })
                  .catch(fail)
                  .finally(() => setBusy(false));
              }}
              onReady={setReady}
            />
          </div>
          <p className="text-base font-medium text-ink" data-testid="chosen-land">
            {chosen
              ? t(chosen.mine ? "admin.agentFlow.chosenMine" : "admin.agentFlow.chosen", {
                  area: format.number(Math.round(chosen.areaMeasuredM2)),
                })
              : t("admin.agentFlow.noneChosen")}
          </p>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("admin.listings.fields.category")}>
              <select
                className={inputClass}
                value={form.category}
                onChange={(e) => category(e.target.value as ListingCategory)}
              >
                {catalogCodes(catalog, "listing_category").map((code) => (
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
                {subtypesOf(catalog, form.category).map((code) => (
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
                {dealTypesOf(form.category)
                  .filter((code) => code !== "project")
                  .map((code) => (
                    <option key={code} value={code}>
                      {format.label("deal_type", code)}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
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
              className={`${inputClass} min-h-24`}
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
            <Field label={t("admin.listings.fields.areaM2")}>
              <input
                className={inputClass}
                inputMode="decimal"
                value={form.area}
                onChange={(e) => set({ area: e.target.value })}
              />
            </Field>
          </div>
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
        </div>
      )}

      {step === 2 && stored && (
        <div className="space-y-4">
          <PhotoGallery owner={{ type: "listing", id: stored.id }} />
          <div className="space-y-2 rounded-[4px] border border-line bg-surface-elevated p-4">
            <h2 className="text-base font-bold text-ink">{t("admin.agentFlow.document")}</h2>
            <p className="text-sm text-ink-muted">{t("admin.agentFlow.documentHint")}</p>
            {documents.length > 0 ? (
              <p className="flex items-center gap-1.5 text-base font-medium text-ok" data-testid="authority">
                <FileText className="size-4" aria-hidden="true" />
                {t("admin.agentFlow.documentAdded")}
              </p>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] border border-line bg-surface px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface-elevated">
                <FileText className="size-4" aria-hidden="true" />
                {t("admin.agentFlow.documentUpload")}
                <input
                  type="file"
                  className="sr-only"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadDocument(file);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>
      )}

      {step === 3 && stored && (
        <div className="space-y-2 rounded-[4px] border border-line bg-surface-elevated p-4 text-base text-ink-body">
          <p>{t("admin.agentFlow.sendHint")}</p>
          <p className="font-bold text-ink">{form.title}</p>
          <p className="text-sm text-ink-muted">
            {format.label("deal_type", form.dealType)} ·{" "}
            {format.label("offer_method", form.offerMethod)} ·{" "}
            {format.label("owner_kind", form.ownerKind)}
          </p>
        </div>
      )}

      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      <div className="flex flex-wrap gap-2">
        {step > 0 && (
          <Button onClick={() => setStep((s) => s - 1)} disabled={busy}>
            {t("admin.agentFlow.previous")}
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button tone="primary" onClick={() => void next()} disabled={busy}>
            {t("admin.agentFlow.next")}
          </Button>
        ) : (
          <Button tone="primary" onClick={() => void send()} disabled={busy}>
            <Send className="size-4 gis-icon-rtl" aria-hidden="true" />
            {t("admin.sendToReview")}
          </Button>
        )}
        {step > 0 && (
          <Button onClick={() => void saveDraft()} disabled={busy}>
            {t("admin.agentFlow.saveDraft")}
          </Button>
        )}
        <Button onClick={() => navigate("/admin/listings")}>{t("admin.back")}</Button>
      </div>
    </section>
  );
}
