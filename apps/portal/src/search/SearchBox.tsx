import {
  loadPlaceIndex,
  searchPlaces,
  type NamedAreaPublic,
  type Place,
  type PlaceIndex,
} from "@damascus/shared";
import { LandPlot, MapPin, Search } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { matchNamedAreas } from "../map/named-areas";

/** The members map's index: places only, no businesses (scripts/basemap/places-index.mjs). */
export const PLACES_INDEX_URL = "/data/places-index.json";
const MIN_LENGTH = 2;
const MAX_PLACES = 6;
/** Central Damascus: equal matches nearer to it are listed first. */
const NEAR: [number, number] = [36.29, 33.51];

type Props = {
  text: string;
  onText: (text: string) => void;
  /** Today's listing search with the box's text (the first row, or Enter with no row chosen). */
  onSearch: () => void;
  onPlace: (place: Place) => void;
  /** The named areas the team drew; listed before the other places. */
  areas?: NamedAreaPublic[];
  onArea?: (area: NamedAreaPublic) => void;
};

const NO_AREAS: NamedAreaPublic[] = [];

/**
 * The search box with place suggestions (an ARIA combobox). The first row always searches the
 * opportunities by text; the named areas and places below it move the map. The place index
 * loads on the first focus.
 */
export default function SearchBox({
  text,
  onText,
  onSearch,
  onPlace,
  areas = NO_AREAS,
  onArea,
}: Props) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [index, setIndex] = useState<PlaceIndex | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = text.trim();

  const load = () => {
    if (index || status === "loading") return;
    setStatus("loading");
    loadPlaceIndex(PLACES_INDEX_URL).then(
      (loaded) => {
        setIndex(loaded);
        setStatus("idle");
      },
      () => setStatus("failed"),
    );
  };

  const places = useMemo(
    () =>
      index && query.length >= MIN_LENGTH
        ? searchPlaces(index, query, { language: i18n.language, near: NEAR, limit: MAX_PLACES })
        : [],
    [index, query, i18n.language],
  );
  const matches = useMemo(
    () => (query.length >= MIN_LENGTH ? matchNamedAreas(areas, query) : NO_AREAS),
    [areas, query],
  );
  useEffect(() => setActive(-1), [query]);

  const shown = open && query.length >= MIN_LENGTH;
  const rows = 1 + matches.length + places.length;
  const en = i18n.language.startsWith("en");
  const optionId = (row: number) => `${id}-option-${row}`;

  const choose = (place: Place) => {
    setOpen(false);
    setActive(-1);
    onPlace(place);
  };
  const chooseArea = (area: NamedAreaPublic) => {
    setOpen(false);
    setActive(-1);
    onArea?.(area);
  };
  const searchText = () => {
    setOpen(false);
    setActive(-1);
    onSearch();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!shown) {
      if (event.key === "ArrowDown" && query.length >= MIN_LENGTH) setOpen(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((row) => (row + 1) % rows);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((row) => (row <= 0 ? rows - 1 : row - 1));
    } else if (event.key === "Escape") {
      // Also keeps the browser from clearing a search field on Escape.
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    } else if (event.key === "Enter" && active > 0) {
      event.preventDefault();
      if (active <= matches.length) chooseArea(matches[active - 1]!);
      else choose(places[active - 1 - matches.length]!);
    } else if (event.key === "Enter") {
      // No place chosen: the form submits today's listing search.
      setOpen(false);
    }
  };

  const row = (on: boolean) =>
    `flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-ink-body ${on ? "bg-primary-subtle text-ink" : ""}`;

  return (
    <div className="relative min-w-0 flex-1">
      <label className="flex min-h-11 items-center gap-2 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-1.5 focus-within:border-primary">
        <Search className="size-5 shrink-0 text-ink-muted" aria-hidden />
        <span className="sr-only">{t("search.box")}</span>
        <input
          type="search"
          role="combobox"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
          value={text}
          onChange={(event) => {
            onText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            load();
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          placeholder={t("search.placeholder")}
          maxLength={200}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-base font-medium text-ink outline-none placeholder:text-ink-muted"
        />
      </label>
      {shown && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={t("places.label")}
          // Keeps the focus in the box while a row is clicked.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-[60svh] overflow-y-auto rounded-[4px] border border-line-strong bg-surface-raised py-1 shadow-lg dark:shadow-none"
        >
          <li
            id={optionId(0)}
            role="option"
            aria-selected={active === 0}
            onClick={searchText}
            onMouseMove={() => setActive(0)}
            className={row(active === 0)}
          >
            <Search className="size-4 shrink-0 text-primary" aria-hidden />
            <span className="truncate font-bold text-ink">
              {t("places.opportunities", { q: query })}
            </span>
          </li>
          {matches.map((area, i) => {
            const n = i + 1;
            const [name, otherName] = en
              ? [area.name.en, area.name.ar]
              : [area.name.ar, area.name.en];
            return (
              <li
                key={`area:${area.id}`}
                id={optionId(n)}
                role="option"
                aria-selected={active === n}
                onClick={() => chooseArea(area)}
                onMouseMove={() => setActive(n)}
                className={row(active === n)}
              >
                <LandPlot className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-ink">
                    {name}
                    {otherName !== name && (
                      <span className="text-sm font-medium text-ink-muted"> {otherName}</span>
                    )}
                  </span>
                  <span className="block truncate text-sm text-ink-muted">
                    {t(`places.kinds.${area.kind}`)}
                  </span>
                </span>
              </li>
            );
          })}
          {places.map((place, i) => (
            <li
              key={`${place.source}:${place.origin.entry.id ?? place.pcode ?? place.point.join()}`}
              id={optionId(matches.length + i + 1)}
              role="option"
              aria-selected={active === matches.length + i + 1}
              onClick={() => choose(place)}
              onMouseMove={() => setActive(matches.length + i + 1)}
              className={row(active === matches.length + i + 1)}
            >
              <MapPin className="size-4 shrink-0 text-ink-muted" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">
                  {place.name}
                  {place.otherName && (
                    <span className="text-sm font-normal text-ink-muted"> {place.otherName}</span>
                  )}
                </span>
                <span className="block truncate text-sm text-ink-muted">
                  {[t(`places.kinds.${place.kind}`), place.context].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
          {status !== "idle" && (
            <li role="presentation" className="px-3 py-2 text-sm text-ink-muted">
              {t(status === "loading" ? "places.loading" : "places.failed")}
            </li>
          )}
          {index && places.length === 0 && matches.length === 0 && (
            <li role="presentation" className="px-3 py-2 text-sm text-ink-muted">
              {t("places.none")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
