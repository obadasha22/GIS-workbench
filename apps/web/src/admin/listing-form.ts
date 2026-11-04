import {
  catalogStore,
  DEAL_TYPES,
  INVESTMENT_DEALS,
  listingInputSchema,
  subtypesOf,
  type Availability,
  type Currency,
  type DealType,
  type OfferMethod,
  type OwnerKind,
  type Listing,
  type ListingCategory,
  type ListingInput,
  type Point,
} from "@damascus/shared";
import { listingInput } from "./listing-input";

// The listing editor's form: only the fields a listing needs, kept as typed text until saved.
// Optional contract fields (rooms, floor, amenities...) keep their stored values untouched.

/** Days a new listing stays valid (the contract allows up to a year). */
export const LISTING_DAYS = 90;

export type ListingForm = {
  category: ListingCategory;
  subtype: string;
  dealType: DealType;
  projectId: string | null;
  rentPeriod: "month" | "year";
  title: string;
  description: string;
  onRequest: boolean;
  amount: string;
  currency: Currency;
  area: string;
  location: Point | null;
  contactName: string;
  contactPhone: string;
  whatsapp: boolean;
  // Plan v4 (V4-6).
  offerMethod: OfferMethod;
  /** The day offers close (YYYY-MM-DD), for an auction or tender. */
  deadline: string;
  announcementRef: string;
  terms: string;
  investmentForm: string | null;
  investmentYears: string;
  availability: Availability;
  ownerKind: OwnerKind;
  ownerPartyId: string | null;
  parcelId: string | null;
};

/**
 * Offers close at the end of the deadline day in Damascus (UTC+3): 23:59 there is 20:59 UTC,
 * the same calendar day, so the day reads back unchanged.
 */
export function deadlineIso(day: string): string {
  return `${day}T20:59:00Z`;
}

/**
 * Deal types offered for a category. Plan v4: the category no longer decides the deal (state
 * land can be sold, leased long-term or offered in partnership), so every category gets all.
 */
export function dealTypesOf(_category: ListingCategory): DealType[] {
  return [...DEAL_TYPES];
}

export function newListingForm(contactName: string): ListingForm {
  return {
    category: "residential",
    subtype: subtypesOf(catalogStore.get(), "residential")[0] ?? "",
    dealType: "sale",
    projectId: null,
    rentPeriod: "month",
    title: "",
    description: "",
    onRequest: false,
    amount: "",
    currency: "USD",
    area: "",
    location: null,
    contactName,
    contactPhone: "",
    whatsapp: true,
    // A direct offer by a private owner: the safe default, since a private owner is never named.
    offerMethod: "direct",
    deadline: "",
    announcementRef: "",
    terms: "",
    investmentForm: null,
    investmentYears: "",
    availability: "available",
    ownerKind: "private",
    ownerPartyId: null,
    parcelId: null,
  };
}

export function listingForm(listing: Listing): ListingForm {
  return {
    category: listing.category,
    subtype: listing.subtype,
    dealType: listing.dealType,
    projectId: listing.projectId,
    rentPeriod: listing.rentPeriod ?? "month",
    title: listing.title.ar,
    description: listing.description.ar,
    onRequest: listing.price === null,
    amount: listing.price ? String(listing.price.amount) : "",
    currency: listing.price?.currency ?? "USD",
    area: String(listing.areaM2),
    location: listing.location,
    contactName: listing.contact.name,
    contactPhone: listing.contact.phone,
    whatsapp: listing.contact.whatsapp,
    offerMethod: listing.offerMethod,
    deadline: listing.offerDeadline?.slice(0, 10) ?? "",
    announcementRef: listing.announcementRef ?? "",
    terms: listing.terms?.ar ?? "",
    investmentForm: listing.investmentForm,
    investmentYears: listing.investmentYears === null ? "" : String(listing.investmentYears),
    availability: listing.availability,
    ownerKind: listing.ownerKind,
    ownerPartyId: listing.ownerPartyId,
    parcelId: listing.parcelId,
  };
}

/** A Syrian number as typed ("0944 123 456", "00963...") in the E.164 form the contract uses. */
export function normalizePhone(value: string): string {
  const digits = value
    .replace(/[\s()-]/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("0")) return `+963${digits.slice(1)}`;
  return digits;
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Digits typed in Arabic or Latin, as a number; NaN when empty or not a number. */
function toNumber(value: string): number {
  const latin = value
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[,٬\s]/g, "");
  return latin === "" ? NaN : Number(latin);
}

/**
 * The full input for the form, on top of the stored listing (or the defaults of a new one), and
 * the names of the fields the contract refuses.
 */
export function buildListingInput(
  form: ListingForm,
  stored: Listing | undefined,
  today: string,
): { input: ListingInput; invalid: string[] } {
  const base: Partial<ListingInput> = stored
    ? listingInput(stored)
    : {
        validFrom: today,
        validUntil: addDays(today, LISTING_DAYS),
        version: 0,
      };
  const investment = (INVESTMENT_DEALS as readonly DealType[]).includes(form.dealType);
  const timed = form.offerMethod !== "direct";
  const input = {
    ...base,
    category: form.category,
    subtype: form.subtype,
    dealType: form.dealType,
    projectId: form.dealType === "project" ? form.projectId : null,
    rentPeriod: form.dealType === "rent" ? form.rentPeriod : null,
    offerMethod: form.offerMethod,
    offerDeadline: timed && form.deadline ? deadlineIso(form.deadline) : null,
    announcementRef: timed ? form.announcementRef.trim() || null : null,
    terms: form.terms.trim() ? { ...stored?.terms, ar: form.terms.trim() } : null,
    investmentForm: investment ? form.investmentForm : null,
    investmentYears: investment && form.investmentYears ? toNumber(form.investmentYears) : null,
    availability: form.availability,
    ownerKind: form.ownerKind,
    ownerPartyId: form.ownerKind === "private" ? null : form.ownerPartyId,
    parcelId: form.parcelId,
    title: { ...stored?.title, ar: form.title.trim() },
    description: { ...stored?.description, ar: form.description.trim() },
    price: form.onRequest ? null : { amount: toNumber(form.amount), currency: form.currency },
    areaM2: toNumber(form.area),
    location: form.location,
    contact: {
      name: form.contactName.trim(),
      phone: normalizePhone(form.contactPhone),
      whatsapp: form.whatsapp,
    },
  } as ListingInput;
  const result = listingInputSchema.safeParse(input);
  const invalid = result.success
    ? []
    : [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "form")))];
  return { input, invalid };
}
