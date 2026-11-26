import {
  categoryShown,
  subtypesOf,
  typeAllowed,
  type CatalogList,
  type FacetCounts,
  type ListingSearchQuery,
  type ListingSearchQueryInput,
  ROOM_BUCKETS,
} from "@damascus/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCatalog } from "../lib/catalog";
import { useClientAccess } from "../lib/access";
import { catalogCodes, catalogColor, catalogLabel, formatMoney } from "../lib/format";

type Patch = Partial<ListingSearchQueryInput>;

/** What every filter section needs. */
export type SectionProps = {
  query: ListingSearchQuery;
  facets: FacetCounts | undefined;
  update: (patch: Patch) => void;
  areaName: (pcode: string) => string | null;
};

/** How far ahead "closes soon" looks. */
export const DEADLINE_SOON_DAYS = 30;
/** The `deadlineBefore` day for "closes within 30 days", from today. */
export function deadlineSoon(now = new Date()): string {
  return new Date(now.getTime() + DEADLINE_SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-b border-line py-4 last:border-b-0">
      <legend className="mb-2 text-base font-bold text-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

function Count({ value }: { value: number | undefined }) {
  return (
    <span className="ms-auto text-sm text-ink-muted">
      <span className="ltr-nums">{value ?? 0}</span>
    </span>
  );
} /** Checkbox options with their counts; options with no results hide behind "Show all". */
function Options({
  codes,
  label,
  counts,
  chosen,
  onChange,
  color,
}: {
  color?: (code: string) => string | undefined;
  codes: readonly string[];
  label: (code: string) => string;
  counts: Record<string, number> | undefined;
  chosen: readonly string[] | undefined;
  onChange: (next: string[] | undefined) => void;
}) {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const countOf = (code: string) => counts?.[code] ?? 0;
  // Before the first answer no option has a count, so nothing is hidden yet.
  const hidden = counts
    ? codes.filter((code) => !chosen?.includes(code) && countOf(code) === 0)
    : [];
  const visible = showAll ? codes : codes.filter((code) => !hidden.includes(code));
  return (
    <ul className="flex flex-col gap-1">
      {visible.map((code) => {
        const checked = chosen?.includes(code) ?? false;
        const count = countOf(code);
        return (
          <li key={code}>
            <label
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-[4px] px-1.5 py-1 text-sm text-ink-body hover:bg-surface ${
                count === 0 && !checked ? "opacity-50" : ""
              }`}
            >
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={checked}
                onChange={() => {
                  const next = checked
                    ? (chosen ?? []).filter((item) => item !== code)
                    : [...(chosen ?? []), code];
                  onChange(next.length ? next : undefined);
                }}
              />
              {color && (
                <span
                  className="size-3 shrink-0 rounded-sm"
                  style={{ background: color(code) }}
                  aria-hidden
                />
              )}
              <span>{label(code)}</span>
              <Count value={count} />
            </label>
          </li>
        );
      })}
      {!showAll && hidden.length > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="min-h-10 px-1.5 text-sm font-bold text-link hover:text-primary-hover"
          >
            {t("filters.showAll", { value: hidden.length })}
          </button>
        </li>
      )}
    </ul>
  );
}

/** A number box that applies its value on Enter or when it loses focus. */
function NumberBox({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => setText(value === undefined ? "" : String(value)), [value]);
  const commit = () => {
    const number = Number(text);
    onCommit(
      text.trim() === "" || !Number.isFinite(number) || number < 0 ? undefined : Math.round(number),
    );
  };
  return (
    <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-ink-muted">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === "Enter" && commit()}
        className="gis-input ltr-nums"
      />
    </label>
  );
}

function useCatalogLabels() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const currentCatalog = useCatalog();
  const catalog = (list: CatalogList) => (code: string) => catalogLabel(list, code, language);
  return { language, currentCatalog, catalog };
}

/** The area codes worth listing: those with results, then the chosen ones. */
function areaCodesOf(query: ListingSearchQuery, facets: FacetCounts | undefined) {
  const codes = Object.entries(facets?.adminArea ?? {})
    .sort(([, a], [, b]) => b - a)
    .map(([code]) => code);
  // Keep chosen areas listed even when another filter leaves them without results.
  for (const code of query.adminArea ?? []) if (!codes.includes(code)) codes.push(code);
  return codes;
}

export function OwnerSection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const { catalog } = useCatalogLabels();
  return (
    <Section title={t("filters.ownerKind")}>
      <Options
        codes={catalogCodes("owner_kind")}
        label={catalog("owner_kind")}
        color={(code) => catalogColor("owner_kind", code)}
        counts={facets?.ownerKind}
        chosen={query.ownerKind}
        onChange={(ownerKind) =>
          update({ ownerKind: ownerKind as ListingSearchQuery["ownerKind"] })
        }
      />
    </Section>
  );
}

export function OfferMethodSection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const { catalog } = useCatalogLabels();
  const soon = deadlineSoon();
  return (
    <Section title={t("filters.offerMethod")}>
      <Options
        codes={catalogCodes("offer_method")}
        label={catalog("offer_method")}
        counts={facets?.offerMethod}
        chosen={query.offerMethod}
        onChange={(offerMethod) =>
          update({ offerMethod: offerMethod as ListingSearchQuery["offerMethod"] })
        }
      />
      <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-[4px] px-1 py-1 hover:bg-surface">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={query.deadlineBefore !== undefined}
          onChange={() =>
            update({ deadlineBefore: query.deadlineBefore === undefined ? soon : undefined })
          }
        />
        <span>{t("filters.deadlineSoon")}</span>
      </label>
    </Section>
  );
}

export function AvailabilitySection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const { catalog } = useCatalogLabels();
  return (
    <Section title={t("filters.availability")}>
      <Options
        codes={catalogCodes("availability")}
        label={catalog("availability")}
        counts={facets?.availability}
        chosen={query.availability}
        onChange={(availability) =>
          update({ availability: availability as ListingSearchQuery["availability"] })
        }
      />
    </Section>
  );
}

/** The legal class of the parcel under the listing (مُلك, أميرية, وقف…). */
export function LegalClassSection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const { catalog } = useCatalogLabels();
  return (
    <Section title={t("filters.legalClass")}>
      <Options
        codes={catalogCodes("legal_class")}
        label={catalog("legal_class")}
        counts={facets?.legalClass}
        chosen={query.legalClass}
        onChange={(legalClass) =>
          update({ legalClass: legalClass as ListingSearchQuery["legalClass"] })
        }
      />
    </Section>
  );
}

export function CategorySection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const { catalog, currentCatalog } = useCatalogLabels();
  const { rules } = useClientAccess();
  return (
    <Section title={t("filters.category")}>
      <Options
        codes={[
          // Only the categories this client's access shows (lib/access.ts).
          ...catalogCodes("listing_category").filter((code) =>
            categoryShown(rules, code, subtypesOf(currentCatalog, code)),
          ),
          // A chosen code stays listed even once hidden.
          ...(query.category ?? []).filter((c) => !catalogCodes("listing_category").includes(c)),
        ]}
        label={catalog("listing_category")}
        counts={facets?.category}
        chosen={query.category}
        onChange={(category) => update({ category: category as ListingSearchQuery["category"] })}
      />
    </Section>
  );
}

export function SubtypeSection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const { currentCatalog, catalog } = useCatalogLabels();
  const { rules } = useClientAccess();
  const parentOf = (code: string) =>
    currentCatalog.lists.listing_subtype.find((entry) => entry.code === code)?.parent ?? "";
  return (
    <Section title={t("filters.subtype")}>
      <Options
        codes={[
          ...catalogCodes("listing_subtype").filter(
            (code) =>
              typeAllowed(rules, parentOf(code), code) &&
              (!query.category?.length ||
                currentCatalog.lists.listing_subtype.some(
                  (entry) =>
                    entry.code === code && entry.parent && query.category?.includes(entry.parent),
                )),
          ),
          ...(query.subtype ?? []).filter(
            (code) => !catalogCodes("listing_subtype").includes(code),
          ),
        ]}
        label={catalog("listing_subtype")}
        counts={facets?.subtype}
        chosen={query.subtype}
        onChange={(subtype) => update({ subtype })}
      />
    </Section>
  );
}

export function AreaSection({ query, facets, update, areaName }: SectionProps) {
  const { t } = useTranslation();
  const codes = areaCodesOf(query, facets);
  return (
    <Section title={t("filters.area")}>
      {codes.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("filters.noAreas")}</p>
      ) : (
        <Options
          codes={codes}
          label={(code) => areaName(code) ?? code}
          counts={facets?.adminArea}
          chosen={query.adminArea}
          onChange={(adminArea) => update({ adminArea })}
        />
      )}
    </Section>
  );
}

export function PriceSection({ query, facets, update }: SectionProps) {
  const { t, i18n } = useTranslation();
  // Without price access the API ignores price filters; the section would lead nowhere.
  if (!useClientAccess().rules.prices) return null;
  const language = i18n.language;
  const money = (amount: number) =>
    formatMoney({ amount: Math.max(amount, 1), currency: query.currency }, t, language, true);
  return (
    <Section title={t("filters.price")}>
      <div className="mb-3 flex gap-1 rounded-[4px] border border-line bg-surface-sunken p-1" role="radiogroup">
        {(["USD", "SYP"] as const).map((currency) => (
          <button
            key={currency}
            type="button"
            role="radio"
            aria-checked={query.currency === currency}
            onClick={() => update({ currency, priceMin: undefined, priceMax: undefined })}
            className={`min-h-9 flex-1 rounded-[2px] py-1.5 text-sm transition-colors ${
              query.currency === currency
                ? "border border-line bg-surface-elevated font-bold text-primary shadow-sm dark:shadow-none"
                : "font-medium text-ink-muted hover:text-ink"
            }`}
          >
            {t(`filters.currency.${currency}`)}
          </button>
        ))}
      </div>
      <ul className="flex flex-col gap-1">
        {(facets?.price ?? []).map((bucket) => {
          const max = bucket.max === null ? undefined : bucket.max - 1;
          const checked = query.priceMin === bucket.min && query.priceMax === max;
          return (
            <li key={bucket.min}>
              <label
                className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-[4px] px-1.5 py-1 text-sm text-ink-body hover:bg-surface ${
                  bucket.count === 0 && !checked ? "opacity-50" : ""
                }`}
              >
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={checked}
                  onChange={() =>
                    update(
                      checked
                        ? { priceMin: undefined, priceMax: undefined }
                        : { priceMin: bucket.min, priceMax: max },
                    )
                  }
                />
                <span className="ltr-nums">
                  {bucket.max === null
                    ? t("filters.priceFrom", { value: money(bucket.min) })
                    : bucket.min === 0
                      ? t("filters.priceUnder", { value: money(bucket.max) })
                      : `${money(bucket.min)} – ${money(bucket.max)}`}
                </span>
                <Count value={bucket.count} />
              </label>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex gap-2">
        <NumberBox
          label={t("filters.min")}
          value={query.priceMin}
          onCommit={(priceMin) => update({ priceMin })}
        />
        <NumberBox
          label={t("filters.max")}
          value={query.priceMax}
          onCommit={(priceMax) => update({ priceMax })}
        />
      </div>
    </Section>
  );
}

export function RoomsSection({ query, facets, update }: SectionProps) {
  const { t } = useTranslation();
  const roomBucket = (bucket: string) =>
    bucket === "5+"
      ? query.roomsMin === 5 && query.roomsMax === undefined
      : query.roomsMin === Number(bucket) && query.roomsMax === Number(bucket);
  return (
    <Section title={t("filters.rooms")}>
      <div className="flex flex-wrap gap-1.5">
        {ROOM_BUCKETS.map((bucket) => {
          const checked = roomBucket(bucket);
          const count = facets?.rooms[bucket] ?? 0;
          return (
            <button
              key={bucket}
              type="button"
              aria-pressed={checked}
              onClick={() =>
                update(
                  checked
                    ? { roomsMin: undefined, roomsMax: undefined }
                    : bucket === "5+"
                      ? { roomsMin: 5, roomsMax: undefined }
                      : { roomsMin: Number(bucket), roomsMax: Number(bucket) },
                )
              }
              className={`flex min-w-12 flex-col items-center rounded-[4px] border px-2.5 py-1.5 text-sm transition-colors ${
                checked
                  ? "border-primary bg-primary-subtle font-bold text-primary-strong"
                  : "border-line bg-surface-elevated text-ink hover:border-line-strong"
              } ${count === 0 && !checked ? "opacity-50" : ""}`}
            >
              <span className="ltr-nums">{bucket}</span>
              <span className="text-sm font-normal text-ink-muted ltr-nums">{count}</span>
            </button>
          );
        })}
      </div>
    </Section>
  );
}

export function SizeSection({ query, update }: SectionProps) {
  const { t } = useTranslation();
  return (
    <Section title={t("filters.areaM2")}>
      <div className="flex gap-2">
        <NumberBox
          label={t("filters.min")}
          value={query.areaMin}
          onCommit={(areaMin) => update({ areaMin })}
        />
        <NumberBox
          label={t("filters.max")}
          value={query.areaMax}
          onCommit={(areaMax) => update({ areaMax })}
        />
      </div>
    </Section>
  );
}

/**
 * Rooms belong to homes, not to land: the section shows for a chosen residential category, or
 * with no category chosen while some result still has rooms.
 */
export function showsRooms(query: ListingSearchQuery, facets: FacetCounts | undefined) {
  if (query.category?.length) return query.category.includes("residential");
  return Object.values(facets?.rooms ?? {}).some((count) => count > 0);
}

/** The full stack, for the drawer and the phone sheet. */
export default function Filters(props: SectionProps) {
  return (
    <div className="flex flex-col">
      <OwnerSection {...props} />
      <OfferMethodSection {...props} />
      <CategorySection {...props} />
      <SubtypeSection {...props} />
      <AvailabilitySection {...props} />
      <LegalClassSection {...props} />
      <AreaSection {...props} />
      <PriceSection {...props} />
      {showsRooms(props.query, props.facets) && <RoomsSection {...props} />}
      <SizeSection {...props} />
    </div>
  );
}
