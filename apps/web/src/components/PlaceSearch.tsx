import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Banknote,
  BedDouble,
  Briefcase,
  Building,
  Building2,
  BusFront,
  Castle,
  Coffee,
  Drama,
  Droplet,
  Dumbbell,
  Fuel,
  GraduationCap,
  Hospital,
  House,
  Landmark,
  Library,
  LoaderCircle,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  MapPinned,
  Mountain,
  Pill,
  Plane,
  School,
  Search,
  Shield,
  ShoppingBag,
  Sprout,
  Stethoscope,
  Tractor,
  Trees,
  Users,
  Utensils,
  Waves,
  X,
  type LucideIcon,
} from "lucide-react";
import type { PlaceKind } from "@damascus/shared";
import {
  inLanguage,
  loadPlaceIndex,
  parseCoordinates,
  searchPlaces,
  type Place,
  type PlaceIndex,
} from "../map/place-search";

const ICONS: Record<PlaceKind, LucideIcon> = {
  governorate: MapIcon,
  district: MapIcon,
  subdistrict: MapIcon,
  city: Building2,
  town: Building,
  neighbourhood: MapPinned,
  village: House,
  hamlet: House,
  mountain: Mountain,
  valley: Waves,
  terrain: Mountain,
  heritage: Castle,
  museum: Library,
  airport: Plane,
  university: GraduationCap,
  school: School,
  hospital: Hospital,
  government: Landmark,
  police: Shield,
  station: BusFront,
  spring: Droplet,
  well: Droplet,
  water: Waves,
  park: Trees,
  area: Sprout,
  farm: Tractor,
  cemetery: MapPin,
  mosque: MapPin,
  church: MapPin,
  worship: MapPin,
  hotel: BedDouble,
  restaurant: Utensils,
  cafe: Coffee,
  pharmacy: Pill,
  clinic: Stethoscope,
  bank: Banknote,
  fuel: Fuel,
  shop: ShoppingBag,
  sport: Dumbbell,
  entertainment: Drama,
  organization: Users,
  business: Briefcase,
};

type Option = { type: "coordinates"; point: [number, number] } | { type: "place"; place: Place };

type Props = {
  disabled?: boolean;
  /** The map centre, so nearer places with the same name come first. */
  near(): [number, number] | undefined;
  onPlace(place: Place): void;
  onCoordinates(point: [number, number]): void;
  onClear(): void;
};

/**
 * Place search in the top bar: a field on wide screens, a button that opens the field over
 * the bar on phones. The index loads on first use. Typed coordinates offer a jump instead.
 */
export default function PlaceSearch({ disabled, near, onPlace, onCoordinates, onClear }: Props) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const listId = `${id}-results`;
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(0);
  const [index, setIndex] = useState<PlaceIndex | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "failed">("idle");

  function ensureIndex() {
    if (status === "loading" || status === "ready") return;
    setStatus("loading");
    loadPlaceIndex().then(
      (loaded) => {
        setIndex(loaded);
        setStatus("ready");
      },
      () => setStatus("failed"),
    );
  }

  const options = useMemo<Option[]>(() => {
    const point = parseCoordinates(query);
    if (point) return [{ type: "coordinates", point }];
    if (!index || !query.trim()) return [];
    return searchPlaces(index, query, { language: i18n.language, near: near() }).map((place) => ({
      type: "place",
      place,
    }));
    // The map centre is read when the query changes, not on every pan.
  }, [index, query, i18n.language]);

  // "/" opens the search from anywhere outside a text field.
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      setExpanded(true);
      input.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (expanded) input.current?.focus();
  }, [expanded]);

  function collapse() {
    setOpen(false);
    setExpanded(false);
  }

  // A chosen place's name in the field follows a language switch, as its card on the map does.
  const chosen = useRef<Place | null>(null);
  useEffect(() => {
    const place = chosen.current;
    if (!place) return;
    const next = inLanguage(place, i18n.language);
    chosen.current = next;
    setQuery((text) => (text === place.name ? next.name : text));
  }, [i18n.language]);

  function choose(option: Option) {
    chosen.current = option.type === "place" ? option.place : null;
    if (option.type === "coordinates") onCoordinates(option.point);
    else {
      onPlace(option.place);
      setQuery(option.place.name);
    }
    collapse();
    input.current?.blur();
  }

  function clear() {
    chosen.current = null;
    setQuery("");
    setOpen(false);
    onClear();
    input.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.min(Math.max(i + step, 0), Math.max(options.length - 1, 0)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[active] ?? options[0];
      if (option && !disabled) choose(option);
    } else if (event.key === "Escape") {
      if (open && query) setOpen(false);
      else if (query) clear();
      else collapse();
    }
  }

  const format = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 5,
    minimumFractionDigits: 5,
    useGrouping: false,
  });
  const panel = open && query.trim().length > 0;
  const empty = status === "ready" && options.length === 0;

  return (
    <div
      ref={root}
      className="flex w-full justify-end md:max-w-md"
      onBlur={(event) => {
        // Switching to another window or app keeps the search as it was.
        if (!document.hasFocus()) return;
        if (!root.current?.contains(event.relatedTarget as Node | null)) collapse();
      }}
    >
      {/* Phones: a button opens the field over the top bar. */}
      <button
        type="button"
        onClick={() => {
          setExpanded(true);
          ensureIndex();
        }}
        aria-label={t("search.label")}
        title={t("search.label")}
        className={`${expanded ? "hidden" : "flex"} size-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-elevated hover:text-ink md:hidden`}
      >
        <Search className="size-4" />
      </button>

      <div
        className={`${expanded ? "flex" : "hidden"} absolute inset-0 z-50 items-center gap-1.5 bg-surface-elevated px-2 md:static md:z-auto md:flex md:w-full md:bg-transparent md:px-0`}
      >
        <button
          type="button"
          onClick={collapse}
          aria-label={t("search.close")}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:text-ink md:hidden"
        >
          <ArrowLeft className="size-4 rtl:rotate-180" />
        </button>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            ref={input}
            type="text"
            // Typed coordinates are digits: they read left to right, Arabic names right to left.
            // Empty, it follows the page, so the Arabic placeholder stays beside the icon.
            dir={query ? "auto" : undefined}
            role="combobox"
            aria-label={t("search.label")}
            aria-expanded={panel}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={panel && options[active] ? `${id}-option-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            placeholder={t("search.placeholder")}
            title={t("search.shortcut")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
              setActive(0);
              ensureIndex();
            }}
            onFocus={() => {
              ensureIndex();
              if (query) setOpen(true);
            }}
            onKeyDown={onKeyDown}
            className="w-full rounded-lg border border-line bg-surface-elevated py-1.5 ps-8 pe-8 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-primary/40 md:text-xs"
          />
          {query && (
            <button
              type="button"
              onClick={clear}
              aria-label={t("search.clear")}
              title={t("search.clear")}
              /* Phones: a 32px hit area, which the field's pe-8 already reserves; wider
                 screens keep the smaller button and their exact current look. */
              className="absolute end-1.5 top-1/2 flex size-6 max-md:end-0.5 max-md:size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          )}

          {panel && (
            // Opaque: a see-through panel inside the blurred top bar shows the map controls
            // under it unblurred.
            <div className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-surface-elevated p-1 shadow-2xl">
              {status === "loading" && options.length === 0 && (
                <p className="flex items-center gap-2 px-3 py-2 text-xs text-ink-muted">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  {t("search.loading")}
                </p>
              )}
              {status === "failed" && options.length === 0 && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-ink-muted">
                  <span>{t("search.failed")}</span>
                  <button
                    type="button"
                    onClick={ensureIndex}
                    className="rounded-md px-2 py-1 font-semibold text-primary hover:bg-primary/10"
                  >
                    {t("map.retry")}
                  </button>
                </div>
              )}
              {empty && (
                <p className="px-3 py-2 text-xs text-ink-muted">{t("search.empty", { query })}</p>
              )}
              <ul id={listId} role="listbox" aria-label={t("search.results")}>
                {options.map((option, i) => {
                  const Icon = option.type === "place" ? ICONS[option.place.kind] : LocateFixed;
                  return (
                    <li
                      key={option.type === "place" ? `${i}:${option.place.name}` : "point"}
                      id={`${id}-option-${i}`}
                      role="option"
                      aria-selected={i === active}
                      aria-disabled={disabled}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => setActive(i)}
                      onClick={() => !disabled && choose(option)}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 ${
                        i === active ? "bg-primary/10" : "hover:bg-surface"
                      }`}
                    >
                      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                      {option.type === "place" ? (
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-baseline gap-1.5">
                            <span dir="auto" className="truncate text-sm font-semibold text-ink">
                              {option.place.name}
                            </span>
                            {option.place.otherName && (
                              <span dir="auto" className="truncate text-[11px] text-ink-muted">
                                {option.place.otherName}
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-[11px] text-ink-muted">
                            {t(`search.kinds.${option.place.kind}`)}
                            {option.place.context && ` · ${option.place.context}`}
                          </span>
                        </span>
                      ) : (
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-ink">
                            {t("search.goTo", {
                              lat: format.format(option.point[1]),
                              lon: format.format(option.point[0]),
                            })}
                          </span>
                          <span className="block text-[11px] text-ink-muted">
                            {t("search.coordinatesHint")}
                          </span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {panel && status === "ready" ? t("search.count", { n: options.length }) : ""}
      </p>
    </div>
  );
}
