import type { ListingSearchQuery } from "@damascus/shared";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { catalogLabel, formatMoney, formatNumber } from "../lib/format";
import { useClientAccess } from "../lib/access";
import {
  AreaSection,
  CategorySection,
  type SectionProps,
  OwnerSection,
  PriceSection,
} from "./Filters";

/** The filters the chip row does not cover, for the "More filters (n)" chip. */
export function moreFilterCount(query: ListingSearchQuery): number {
  let count = 0;
  if (query.offerMethod?.length) count++;
  if (query.subtype?.length) count++;
  if (query.availability?.length) count++;
  if (query.legalClass?.length) count++;
  if (query.deadlineBefore !== undefined) count++;
  if (query.roomsMin !== undefined || query.roomsMax !== undefined) count++;
  if (query.areaMin !== undefined || query.areaMax !== undefined) count++;
  return count;
}

/** "Waqf +1" for more than one chosen value. */
const summary = (labels: string[], more: string) =>
  labels.length <= 1
    ? (labels[0] ?? "")
    : `${labels[0]} ${more.replace("{{value}}", String(labels.length - 1))}`;

function ChipButton({
  label,
  value,
  pressed,
  onClick,
  buttonRef,
}: {
  label: string;
  value: string;
  pressed: boolean;
  onClick: () => void;
  buttonRef: (node: HTMLButtonElement | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-expanded={pressed}
      onClick={onClick}
      className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-[4px] border px-3 text-sm font-bold transition-colors ${
        pressed || value
          ? "border-primary bg-primary-subtle text-primary-strong"
          : "border-line-strong bg-surface-elevated text-ink hover:border-primary"
      }`}
    >
      <span>{value ? t("filters.chip", { label, value }) : label}</span>
      <ChevronDown className="size-4 opacity-70" aria-hidden />
    </button>
  );
}

/** A small panel under a chip; it closes on Escape and on a click outside. */
function Popover({
  anchor,
  title,
  onClose,
  children,
}: {
  anchor: HTMLElement | null;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );

  useEffect(() => {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    setPosition({
      top: Math.min(rect.bottom + 6, window.innerHeight - 80),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
    });
    panel.current?.focus();
    const pointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onClose();
      anchor.focus();
    };
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", pointer);
      document.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      className="fixed z-50 max-h-[70vh] overflow-y-auto rounded-[4px] border border-line-strong bg-surface-raised p-3 shadow-lg outline-none dark:shadow-none"
      style={
        position ? { top: position.top, left: position.left, width: position.width } : undefined
      }
    >
      {children}
    </div>,
    document.body,
  );
}

type ChipKey = "owner" | "category" | "price" | "area";

/**
 * The desktop chips under the offer-type tabs. On phones the row scrolls sideways; the full
 * filter sheet stays the main way in there.
 */
export default function QuickFilters({
  query,
  facets,
  update,
  areaName,
  onMore,
}: SectionProps & { onMore: () => void }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [open, setOpen] = useState<ChipKey | null>(null);
  const anchors = useRef<Partial<Record<ChipKey, HTMLButtonElement | null>>>({});
  const more = moreFilterCount(query);
  const { rules } = useClientAccess();

  const ownerLabels = (query.ownerKind ?? []).map((code) =>
    catalogLabel("owner_kind", code, language),
  );
  const categoryLabels = (query.category ?? []).map((code) =>
    catalogLabel("listing_category", code, language),
  );
  const areaLabels = (query.adminArea ?? []).map((code) => areaName(code) ?? code);
  const money = (amount: number) =>
    formatMoney({ amount, currency: query.currency ?? "SYP" }, t, language, true);
  const priceValue =
    query.priceMin !== undefined && query.priceMax !== undefined
      ? `${money(query.priceMin)} – ${money(query.priceMax)}`
      : query.priceMin !== undefined
        ? t("filters.priceFrom", { value: money(query.priceMin) })
        : query.priceMax !== undefined
          ? t("filters.priceUnder", { value: money(query.priceMax) })
          : "";

  const sections: Record<ChipKey, { label: string; value: string; node: ReactNode }> = {
    owner: {
      label: t("filters.ownerKind"),
      value: summary(ownerLabels, t("filters.chipMore")),
      node: <OwnerSection query={query} facets={facets} update={update} areaName={areaName} />,
    },
    category: {
      label: t("filters.category"),
      value: summary(categoryLabels, t("filters.chipMore")),
      node: <CategorySection query={query} facets={facets} update={update} areaName={areaName} />,
    },
    price: {
      label: t("filters.price"),
      value: priceValue,
      node: <PriceSection query={query} facets={facets} update={update} areaName={areaName} />,
    },
    area: {
      label: t("filters.area"),
      value: summary(areaLabels, t("filters.chipMore")),
      node: <AreaSection query={query} facets={facets} update={update} areaName={areaName} />,
    },
  };

  return (
    <div
      className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]"
      role="group"
      aria-label={t("filters.title")}
    >
      {(Object.keys(sections) as ChipKey[])
        .filter((key) => key !== "price" || rules.prices)
        .map((key) => (
          <ChipButton
            key={key}
            label={sections[key].label}
            value={sections[key].value}
            pressed={open === key}
            buttonRef={(node) => {
              anchors.current[key] = node;
            }}
            onClick={() => setOpen(open === key ? null : key)}
          />
        ))}
      <button
        type="button"
        onClick={onMore}
        className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-[4px] border px-3 text-sm font-bold transition-colors ${
          more > 0
            ? "border-primary bg-primary-subtle text-primary-strong"
            : "border-line-strong bg-surface-elevated text-ink hover:border-primary"
        }`}
      >
        <SlidersHorizontal className="size-4" aria-hidden />
        {more > 0
          ? t("filters.moreCount", { value: formatNumber(more, language) })
          : t("filters.more")}
      </button>
      {open && (
        <Popover
          anchor={anchors.current[open] ?? null}
          title={sections[open].label}
          onClose={() => setOpen(null)}
        >
          {sections[open].node}
        </Popover>
      )}
    </div>
  );
}
