import { useTranslation } from "react-i18next";
import {
  AVAILABILITY,
  catalogCodes,
  hasAccess,
  INVESTMENT_DEALS,
  OFFER_METHODS,
  OWNER_KINDS,
  OWNER_PARTY_KINDS,
  type DealType,
} from "@damascus/shared";
import { useCatalog } from "../lib/catalog";
import { useFormat } from "./format";
import type { ListingForm } from "./listing-form";
import { useLoad, useSession } from "./session";
import { Field, inputClass } from "./ui";

/**
 * The plan v4 fields of a listing: how it is offered (method, deadline, announcement, terms,
 * investment form and term, availability) and who owns it. Staff link a public owner's party;
 * agents leave it to the reviewer (they cannot read parties).
 */
export default function OfferFields({
  form,
  set,
}: {
  form: ListingForm;
  set: (patch: Partial<ListingForm>) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const catalog = useCatalog();
  const { user } = useSession();
  const staff = user ? hasAccess(user, "editor") : false;
  const parties = useLoad((data) => (staff ? data.parties("") : Promise.resolve([])), [staff]);
  const timed = form.offerMethod !== "direct";
  const investment = (INVESTMENT_DEALS as readonly DealType[]).includes(form.dealType);
  const partyKind = form.ownerKind === "private" ? null : OWNER_PARTY_KINDS[form.ownerKind];
  const owners = (parties.data ?? []).filter((party) => party.kind === partyKind);
  const forms = catalogCodes(catalog, "investment_form");

  return (
    <fieldset className="space-y-3 rounded-[4px] border border-line bg-surface-elevated p-4">
      <legend className="px-1 text-base font-bold text-ink">{t("admin.listings.offer")}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("admin.listings.fields.offerMethod")}>
          <select
            className={inputClass}
            value={form.offerMethod}
            onChange={(e) => set({ offerMethod: e.target.value as ListingForm["offerMethod"] })}
          >
            {OFFER_METHODS.map((code) => (
              <option key={code} value={code}>
                {format.label("offer_method", code)}
              </option>
            ))}
          </select>
        </Field>
        {timed && (
          <Field label={t("admin.listings.fields.offerDeadline")}>
            <input
              type="date"
              className={inputClass}
              value={form.deadline}
              onChange={(e) => set({ deadline: e.target.value })}
            />
          </Field>
        )}
        {timed && (
          <Field label={t("admin.listings.fields.announcementRef")}>
            <input
              className={inputClass}
              dir="ltr"
              maxLength={60}
              value={form.announcementRef}
              onChange={(e) => set({ announcementRef: e.target.value })}
            />
          </Field>
        )}
      </div>
      {investment && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("admin.listings.fields.investmentForm")}>
            <select
              className={inputClass}
              value={form.investmentForm ?? ""}
              onChange={(e) => set({ investmentForm: e.target.value || null })}
            >
              <option value="">{t("admin.choose")}</option>
              {(form.investmentForm && !forms.includes(form.investmentForm)
                ? [form.investmentForm, ...forms]
                : forms
              ).map((code) => (
                <option key={code} value={code}>
                  {format.label("investment_form", code)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("admin.listings.fields.investmentYears")}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.investmentYears}
              onChange={(e) => set({ investmentYears: e.target.value })}
            />
          </Field>
        </div>
      )}
      <Field label={t("admin.listings.fields.terms")}>
        <textarea
          className={`${inputClass} min-h-20`}
          maxLength={5000}
          value={form.terms}
          onChange={(e) => set({ terms: e.target.value })}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("admin.listings.fields.availability")}>
          <select
            className={inputClass}
            value={form.availability}
            onChange={(e) => set({ availability: e.target.value as ListingForm["availability"] })}
          >
            {AVAILABILITY.map((code) => (
              <option key={code} value={code}>
                {format.label("availability", code)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("admin.listings.fields.ownerKind")}>
          <select
            className={inputClass}
            value={form.ownerKind}
            onChange={(e) =>
              set({ ownerKind: e.target.value as ListingForm["ownerKind"], ownerPartyId: null })
            }
          >
            {OWNER_KINDS.map((code) => (
              <option key={code} value={code}>
                {format.label("owner_kind", code)}
              </option>
            ))}
          </select>
        </Field>
        {partyKind && staff && (
          <Field label={t("admin.listings.fields.ownerPartyId")}>
            <select
              className={inputClass}
              value={form.ownerPartyId ?? ""}
              onChange={(e) => set({ ownerPartyId: e.target.value || null })}
            >
              <option value="">{t("admin.listings.noParty")}</option>
              {owners.map((party) => (
                <option key={party.id} value={party.id}>
                  {party.name.ar}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <p className="text-sm text-ink-muted">
        {t(partyKind ? "admin.listings.partyHint" : "admin.listings.privateHint")}
      </p>
    </fieldset>
  );
}
