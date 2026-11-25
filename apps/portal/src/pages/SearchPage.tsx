import {
  DEAL_TYPES,
  dealAllowed,
  placeZoom,
  type ListingSearchQueryInput,
  SORT_OPTIONS,
  type ListingSearchQuery,
  type NamedAreaPublic,
  type Place,
} from "@damascus/shared";
import { type SheetHeight, Sheet } from "@damascus/ui";
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { queryFromSearch, searchFromQuery } from "../data";
import { useAreaName } from "../lib/areas";
import { useClientAccess } from "../lib/access";
import { catalogLabel, formatDate, formatNumber } from "../lib/format";
import FilterDrawer from "../search/FilterDrawer";
import Filters from "../search/Filters";
import QuickFilters from "../search/QuickFilters";
import ResultCard from "../search/ResultCard";
import SearchBox from "../search/SearchBox";
import { SEARCH_DEBOUNCE_MS, useSearch } from "../search/useSearch";
import ResultsMap, { type PlaceFocus } from "../map/ResultsMap";
import ClientLayerPanel from "../map/ClientLayerPanel";
import {
  areaBox,
  useBasemapOverrides,
  useNamedAreas,
  usePublishedMapLayers,
} from "../map/named-areas";

// Sorts that need no point to measure from.
const SORTS = SORT_OPTIONS.filter((sort) => sort !== "distance");

const LIST_HIDDEN_KEY = "gis.portal.listHidden";

/** The session's choice to hide the list; private mode may refuse the storage. */
function readListHidden(): boolean {
  try {
    return sessionStorage.getItem(LIST_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function saveListHidden(hidden: boolean) {
  try {
    sessionStorage.setItem(LIST_HIDDEN_KEY, hidden ? "1" : "0");
  } catch {
    // The choice simply does not outlive the page.
  }
}

/** How many filters are set, for the phone's filter button. */
function activeFilters(query: ListingSearchQuery): number {
  const keys = ["category", "subtype", "adminArea", "ownerKind", "offerMethod"] as const;
  return (
    keys.filter((key) => query[key]?.length).length +
    Number(query.deadlineBefore !== undefined) +
    Number(query.priceMin !== undefined || query.priceMax !== undefined) +
    Number(query.roomsMin !== undefined || query.roomsMax !== undefined) +
    Number(query.areaMin !== undefined || query.areaMax !== undefined)
  );
}

export default function SearchPage() {
  const { t, i18n } = useTranslation();
  const access = useClientAccess();
  const { rules } = access;
  const language = i18n.language;
  const location = useLocation();
  const navigate = useNavigate();
  const query = useMemo(() => queryFromSearch(location.search), [location.search]);
  const { list, pins, shapes } = useSearch(query);
  const areaName = useAreaName(language);
  const [hovered, setHovered] = useState<string | null>(null);
  // "Open in the full map" on a listing page arrives with that listing selected.
  const [selected, setSelected] = useState<string | null>(
    (location.state as { selected?: string } | null)?.selected ?? null,
  );
  // Phones: the map fills the page and the results sit in a sheet with three heights.
  const [sheetHeight, setSheetHeight] = useState<SheetHeight>(selected ? "peek" : "half");
  const [sheet, setSheet] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [listHidden, setListHidden] = useState(readListHidden);
  const [text, setText] = useState(query.q ?? "");
  const [focus, setFocus] = useState<PlaceFocus | null>(null);
  const namedAreas = useNamedAreas();
  const { groups: teamGroups, layers: teamLayers } = usePublishedMapLayers();
  const basemapOverrides = useBasemapOverrides();
  const [hiddenLayerIds, setHiddenLayerIds] = useState<ReadonlySet<string>>(() => new Set());
  // The named area last chosen, so the map box's chip can carry its name.
  const [chosenArea, setChosenArea] = useState<{ box: string; area: NamedAreaPublic } | null>(null);

  const toggleLayer = (layerId: string) => {
    setHiddenLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      return next;
    });
  };

  const toggleGroup = (layerIds: string[], show: boolean) => {
    setHiddenLayerIds((prev) => {
      const next = new Set(prev);
      for (const id of layerIds) {
        if (show) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const showAllLayers = () => setHiddenLayerIds(new Set());
  const hideAllLayers = () => setHiddenLayerIds(new Set(teamLayers.map((layer) => layer.id)));

  // The button at the list's edge; the map resizes itself when its pane changes width.
  const toggleList = () => {
    const next = !listHidden;
    setListHidden(next);
    saveListHidden(next);
  };

  // Filters replace the history entry; a drawn area adds one, so Back removes it.
  const update = (patch: Partial<ListingSearchQueryInput>, { push = false } = {}) => {
    const next = { ...query, page: 1, ...patch };
    navigate({ search: searchFromQuery(next) }, { replace: !push });
  };
  // The text box joins the search once typing pauses, so pins are not asked for per letter.
  // Only typing does: a chosen place or a cleared chip empties the box itself, and a late
  // "no text" search would undo its filter while the URL is still catching up.
  const typed = useRef(false);
  const type = (value: string) => {
    typed.current = true;
    setText(value);
  };
  useEffect(() => {
    typed.current = false;
    setText(query.q ?? "");
  }, [query.q]);
  useEffect(() => {
    const q = text.trim() || undefined;
    if (!typed.current || q === query.q) return;
    const timer = setTimeout(() => {
      typed.current = false;
      update({ q });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  // A place from the search box replaces the text and any earlier area. An OCHA area (with a
  // pcode) becomes the area filter; any other place searches the map around it.
  const choosePlace = (place: Place) => {
    setText("");
    const key = Date.now();
    if (place.pcode && place.bbox) {
      update({ q: undefined, adminArea: [place.pcode], bbox: undefined, polygon: undefined });
      setFocus({ key, point: place.point, bbox: place.bbox, searchArea: false });
    } else {
      update({ q: undefined, adminArea: undefined, bbox: undefined, polygon: undefined });
      setFocus({ key, point: place.point, zoom: placeZoom(place.kind), searchArea: true });
    }
  };

  // A named area becomes the map box around it; the map frames the whole area.
  const chooseArea = (area: NamedAreaPublic) => {
    setText("");
    const bbox = areaBox(area.bbox);
    setChosenArea({ box: bbox.join(), area });
    update({ q: undefined, adminArea: undefined, polygon: undefined, bbox });
    setFocus({ key: Date.now(), point: area.label, bbox: area.bbox, searchArea: false });
  };

  const result = list.data;
  const facets = result?.facets;
  const filterCount = activeFilters(query);
  // The deal tab and the search text narrow the results too, so the empty state says so.
  const isFiltering = filterCount > 0 || Boolean(query.dealType?.length) || Boolean(query.q);
  const pages = result ? Math.ceil(result.total / result.pageSize) : 0;
  const dealTotal = facets ? Object.values(facets.dealType).reduce((a, b) => a + b, 0) : undefined;

  const filters = (
    <Filters query={query} facets={facets} update={update} areaName={(code) => areaName(code)} />
  );

  const inter = result?.interpreted;
  // A cadastral reference with exactly one match: open its card on the map.
  const openedParcel = useRef<string | null>(null);
  useEffect(() => {
    const only = result?.items.length === 1 ? result.items[0]! : null;
    if (!inter?.parcelNumber || !only || openedParcel.current === only.id) return;
    openedParcel.current = only.id;
    setSelected(only.id);
    setSheetHeight("peek");
  }, [inter, result]);
  const chips: { id: string; label: string; onRemove: () => void }[] = [];
  if (inter) {
    if (inter.category) {
      for (const c of inter.category) {
        chips.push({
          id: `cat-${c}`,
          label: catalogLabel("listing_category", c, language),
          onRemove: () => removeInterpreted("category", c),
        });
      }
    }
    if (inter.dealType) {
      for (const d of inter.dealType) {
        chips.push({
          id: `dt-${d}`,
          label: catalogLabel("deal_type", d, language),
          onRemove: () => removeInterpreted("dealType", d),
        });
      }
    }
    if (inter.adminArea) {
      for (const a of inter.adminArea) {
        chips.push({
          id: `area-${a}`,
          label: areaName(a) ?? a,
          onRemove: () => removeInterpreted("adminArea", a),
        });
      }
    }
    if (inter.priceMin !== undefined || inter.priceMax !== undefined) {
      const curr = inter.currency ?? "SYP";
      const pLabel =
        inter.priceMin !== undefined && inter.priceMax !== undefined
          ? `${formatNumber(inter.priceMin, language)} - ${formatNumber(inter.priceMax, language)} ${curr}`
          : inter.priceMin !== undefined
            ? `${t("filters.priceFrom", { value: formatNumber(inter.priceMin, language) })} ${curr}`
            : `${t("filters.priceUnder", { value: formatNumber(inter.priceMax!, language) })} ${curr}`;
      chips.push({
        id: "price",
        label: pLabel,
        onRemove: () => removeInterpreted("price"),
      });
    }
    if (inter.roomsMin !== undefined || inter.roomsMax !== undefined) {
      const rLabel =
        inter.roomsMin !== undefined && inter.roomsMax !== undefined
          ? `${inter.roomsMin} - ${inter.roomsMax} ${t("filters.rooms")}`
          : inter.roomsMin !== undefined
            ? `${inter.roomsMin}+ ${t("filters.rooms")}`
            : `${t("filters.max")} ${inter.roomsMax} ${t("filters.rooms")}`;
      chips.push({
        id: "rooms",
        label: rLabel,
        onRemove: () => removeInterpreted("rooms"),
      });
    }
    if (inter.areaMin !== undefined || inter.areaMax !== undefined) {
      const aLabel =
        inter.areaMin !== undefined && inter.areaMax !== undefined
          ? `${formatNumber(inter.areaMin, language)} - ${formatNumber(inter.areaMax, language)} ${t("filters.areaM2")}`
          : inter.areaMin !== undefined
            ? `${formatNumber(inter.areaMin, language)}+ ${t("filters.areaM2")}`
            : `${t("filters.max")} ${formatNumber(inter.areaMax!, language)} ${t("filters.areaM2")}`;
      chips.push({
        id: "area",
        label: aLabel,
        onRemove: () => removeInterpreted("area"),
      });
    }
  }

  if (inter?.parcelNumber && inter.cadastralZone) {
    chips.push({
      id: `parcel-${inter.parcelNumber}`,
      label: `${inter.cadastralZone} ${inter.parcelNumber}`,
      onRemove: () => {
        setText("");
        update({ q: undefined, parcelNumber: undefined, cadastralZone: undefined });
      },
    });
  }

  // The map's box and a drawn area are filters too, and their chips remove them.
  if (query.bbox) {
    const named = chosenArea?.box === query.bbox.join() ? chosenArea.area : null;
    chips.push({
      id: "bbox",
      label: named
        ? language.startsWith("en")
          ? named.name.en
          : named.name.ar
        : t("search.mapArea"),
      onRemove: () => update({ bbox: undefined, page: 1 }),
    });
  }
  if (query.polygon) {
    chips.push({
      id: "polygon",
      label: t("search.drawnArea"),
      onRemove: () => update({ polygon: undefined, page: 1 }),
    });
  }

  function removeInterpreted(
    field: "category" | "dealType" | "adminArea" | "price" | "rooms" | "area",
    val?: string,
  ) {
    if (!inter) return;
    const nextCategory = (inter.category ?? []).filter((c) => field !== "category" || c !== val);
    const nextDealType = (inter.dealType ?? []).filter((d) => field !== "dealType" || d !== val);
    const nextAdminArea = (inter.adminArea ?? []).filter((a) => field !== "adminArea" || a !== val);

    const nextPriceMin = field === "price" ? undefined : (query.priceMin ?? inter.priceMin);
    const nextPriceMax = field === "price" ? undefined : (query.priceMax ?? inter.priceMax);
    const nextCurrency = field === "price" ? undefined : (query.currency ?? inter.currency);

    const nextRoomsMin = field === "rooms" ? undefined : (query.roomsMin ?? inter.roomsMin);
    const nextRoomsMax = field === "rooms" ? undefined : (query.roomsMax ?? inter.roomsMax);

    const nextAreaMin = field === "area" ? undefined : (query.areaMin ?? inter.areaMin);
    const nextAreaMax = field === "area" ? undefined : (query.areaMax ?? inter.areaMax);

    setText("");
    update({
      q: undefined,
      category: nextCategory.length ? nextCategory : undefined,
      dealType: nextDealType.length ? nextDealType : undefined,
      adminArea: nextAdminArea.length ? nextAdminArea : undefined,
      priceMin: nextPriceMin,
      priceMax: nextPriceMax,
      currency: nextCurrency,
      roomsMin: nextRoomsMin,
      roomsMax: nextRoomsMax,
      areaMin: nextAreaMin,
      areaMax: nextAreaMax,
    });
  }

  return (
    <div className="flex h-[calc(100svh-3.75rem)] min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-line bg-surface-elevated px-4 py-3">
        <form
          role="search"
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: text.trim() || undefined });
          }}
        >
          <SearchBox
            text={text}
            onText={type}
            onSearch={() => update({ q: text.trim() || undefined })}
            onPlace={choosePlace}
            areas={namedAreas}
            onArea={chooseArea}
          />
          <button
            type="button"
            onClick={() => setSheet(true)}
            className="relative flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-elevated px-3.5 py-2 text-sm font-bold text-ink hover:border-line-strong lg:hidden"
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            {t("filters.title")}
            {filterCount > 0 && (
              <span className="rounded-full bg-primary px-2 text-sm font-bold text-on-primary ltr-nums">
                {filterCount}
              </span>
            )}
          </button>
        </form>

        {access.restricted && (
          <p className="text-sm text-ink-muted">
            {access.until
              ? t("search.accessUntil", {
                  date: formatDate(new Date(`${access.until}T12:00:00`), i18n.language, {
                    dateStyle: "long",
                  }),
                })
              : t("search.accessNote")}
          </p>
        )}

        <div
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]"
          role="tablist"
          aria-label={t("filters.dealType")}
        >
          {[undefined, ...DEAL_TYPES.filter((deal) => dealAllowed(rules, deal))].map((deal) => {
            const chosen =
              deal === undefined
                ? !query.dealType
                : query.dealType?.length === 1 && query.dealType[0] === deal;
            const count = deal === undefined ? dealTotal : (facets?.dealType[deal] ?? 0);
            return (
              <button
                key={deal ?? "all"}
                type="button"
                role="tab"
                aria-selected={chosen}
                onClick={() =>
                  update({
                    dealType: deal ? [deal] : undefined,
                    priceMin: undefined,
                    priceMax: undefined,
                  })
                }
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                  chosen
                    ? "bg-primary font-bold text-on-primary"
                    : "font-medium text-ink-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {deal ? catalogLabel("deal_type", deal, language) : t("filters.allDeals")}
                {count !== undefined && count > 0 && (
                  <span className="ms-1.5 opacity-80">
                    <span className="ltr-nums">{count}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {inter && <span className="text-sm text-ink-muted">{t("search.interpreted")}:</span>}
            {chips.map((chip) => (
              <span
                key={chip.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-0.5 text-sm font-medium text-ink"
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  className="rounded-full p-0.5 text-ink-muted hover:text-primary"
                  aria-label={`${t("search.removeChip")} ${chip.label}`}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </span>
            ))}
          </div>
        )}

        <QuickFilters
          query={query}
          facets={facets}
          update={update}
          areaName={(code) => areaName(code)}
          onMore={() =>
            matchMedia("(min-width: 1024px)").matches ? setDrawer(true) : setSheet(true)
          }
        />
      </div>

      <div
        className={`relative min-h-0 flex-1 lg:grid ${
          listHidden ? "lg:grid-cols-1" : "lg:grid-cols-[minmax(22rem,40%)_minmax(0,1fr)]"
        }`}
      >
        <div className={`relative flex min-h-0 flex-col lg:z-10 ${listHidden ? "lg:hidden" : ""}`}>
          <Sheet
            height={sheetHeight}
            onHeight={setSheetHeight}
            handleLabel={t("search.sheet")}
            className="lg:min-h-0 lg:flex-1"
          >
            <div className="flex flex-col py-3 lg:py-3" aria-busy={list.loading}>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <h1 className="gis-h3 text-ink" aria-live="polite">
                  {result
                    ? t("search.results", { value: formatNumber(result.total, language) })
                    : t("search.loading")}
                </h1>
                {filterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate({ search: "" }, { replace: true })}
                    className="flex items-center gap-1 text-sm font-bold text-link hover:text-primary-hover"
                  >
                    <X className="size-4" aria-hidden />
                    {t("filters.clear")}
                  </button>
                )}
                <label className="ms-auto flex items-center gap-2 text-sm text-ink-muted">
                  {t("search.sort")}
                  <select
                    value={query.sort}
                    onChange={(event) =>
                      update({ sort: event.target.value as ListingSearchQuery["sort"] })
                    }
                    className="rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary sm:text-sm"
                  >
                    {SORTS.filter((sort) => rules.prices || !sort.startsWith("price")).map(
                      (sort) => (
                        <option key={sort} value={sort}>
                          {t(`search.sorts.${sort}`)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>

              {list.failed ? (
                <p className="rounded-xl border border-warn/30 bg-warn-subtle p-4 text-sm font-medium text-warn">
                  {t("search.busy")}
                </p>
              ) : !result && list.loading ? (
                // Skeleton cards: the first answer after Neon wakes can take a few seconds.
                <ul className="flex flex-col gap-3" aria-hidden>
                  {[0, 1, 2, 3].map((key) => (
                    <li
                      key={key}
                      className="rounded-xl border border-line bg-surface-elevated p-3 motion-safe:animate-pulse"
                    >
                      <div className="h-32 rounded-lg bg-surface" />
                      <div className="mt-3 h-4 w-2/3 rounded bg-surface" />
                      <div className="mt-2 h-3 w-1/2 rounded bg-surface" />
                    </li>
                  ))}
                </ul>
              ) : result && result.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-muted">
                  <p>{t(isFiltering ? "search.emptyFiltered" : "search.emptyPlatform")}</p>
                  {isFiltering && (
                    <button
                      type="button"
                      onClick={() => {
                        setText("");
                        navigate({ search: "" }, { replace: true });
                      }}
                      className="mt-3 min-h-11 rounded-lg border border-line bg-surface-elevated px-4 py-2 text-sm font-bold text-link hover:border-primary"
                    >
                      {t("filters.clear")}
                    </button>
                  )}
                </div>
              ) : (
                <ul
                  className={`flex flex-col gap-3 transition-opacity ${list.loading ? "opacity-60" : ""}`}
                >
                  {result?.items.map((item) => (
                    <ResultCard
                      key={item.id}
                      item={item}
                      areaName={areaName(item.adminArea)}
                      active={item.id === selected || item.id === hovered}
                      onHover={setHovered}
                      search={location.search}
                    />
                  ))}
                </ul>
              )}

              {pages > 1 && (
                <nav
                  className="mt-4 flex items-center justify-center gap-3 text-sm"
                  aria-label={t("search.pages")}
                >
                  <button
                    type="button"
                    disabled={query.page <= 1}
                    onClick={() => update({ page: query.page - 1 })}
                    className="min-h-10 rounded-lg border border-line bg-surface-elevated px-3.5 py-1.5 font-bold text-ink hover:border-primary disabled:opacity-40"
                  >
                    {t("search.previous")}
                  </button>
                  <span className="font-medium text-ink-muted ltr-nums">
                    {query.page} / {pages}
                  </span>
                  <button
                    type="button"
                    disabled={query.page >= pages}
                    onClick={() => update({ page: query.page + 1 })}
                    className="min-h-10 rounded-lg border border-line bg-surface-elevated px-3.5 py-1.5 font-bold text-ink hover:border-primary disabled:opacity-40"
                  >
                    {t("search.next")}
                  </button>
                </nav>
              )}
            </div>
          </Sheet>
        </div>

        <section className="absolute inset-0 min-h-0 lg:relative lg:order-last">
          {/* A tab on the map's edge beside the list: straddling the edge, the list covered it. */}
          {!listHidden && (
            <button
              type="button"
              onClick={toggleList}
              className="absolute top-1/2 start-0 z-10 hidden -translate-y-1/2 items-center rounded-e-lg border border-s-0 border-line bg-surface-raised px-1.5 py-3 text-ink-muted shadow hover:text-ink dark:shadow-none lg:flex"
              title={t("search.listHide")}
              aria-label={t("search.listHide")}
            >
              <ChevronLeft className="size-4 gis-icon-rtl" aria-hidden />
            </button>
          )}
          {listHidden && (
            <button
              type="button"
              onClick={toggleList}
              className="absolute top-3 start-2 z-10 hidden items-center gap-1.5 rounded-full border border-line bg-surface-raised px-3 py-1.5 text-sm font-bold text-ink shadow hover:bg-surface dark:shadow-none lg:flex"
              title={t("search.listShow")}
            >
              <ChevronRight className="size-4 gis-icon-rtl" aria-hidden />
              {t("search.listShow")}
            </button>
          )}
          <ResultsMap
            pins={pins.data?.pins ?? []}
            shapes={shapes.data?.shapes ?? []}
            failed={pins.failed}
            hovered={hovered}
            selected={selected}
            onHover={setHovered}
            onSelect={(id) => {
              setSelected(id);
              if (id) setSheetHeight("peek");
            }}
            onSearchArea={(bbox) => update({ bbox, polygon: undefined, page: 1 })}
            searchArea={query.bbox !== undefined || query.polygon !== undefined}
            polygon={query.polygon as [number, number][] | undefined}
            onPolygon={(polygon) => update({ polygon, bbox: undefined }, { push: true })}
            onDrawStart={() => setSheetHeight("peek")}
            visible
            sheetHeight={sheetHeight}
            search={location.search}
            focus={focus}
            cards={result?.items}
            namedAreas={namedAreas}
            teamGroups={teamGroups}
            teamLayers={teamLayers}
            hiddenTeamLayerIds={hiddenLayerIds}
            basemapOverrides={basemapOverrides}
            layerPanel={
              <ClientLayerPanel
                groups={teamGroups}
                layers={teamLayers}
                hiddenLayerIds={hiddenLayerIds}
                onToggleLayer={toggleLayer}
                onToggleGroup={toggleGroup}
                onShowAll={showAllLayers}
                onHideAll={hideAllLayers}
                onOpenChange={(open) => {
                  if (open) setSheetHeight("peek");
                }}
              />
            }
          />
        </section>
      </div>

      <FilterDrawer
        open={drawer}
        onClose={() => setDrawer(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => navigate({ search: "" }, { replace: true })}
              className="gis-button-text min-h-11 rounded-lg border border-line bg-surface-elevated px-4 py-2.5 text-ink hover:border-primary hover:text-primary"
            >
              {t("filters.clear")}
            </button>
            <button
              type="button"
              onClick={() => setDrawer(false)}
              className="gis-button-text min-h-12 flex-1 rounded-lg bg-primary py-2.5 text-on-primary transition-colors hover:bg-primary-hover"
            >
              {result
                ? t("filters.show", { value: formatNumber(result.total, language) })
                : t("search.loading")}
            </button>
          </>
        }
      >
        {filters}
      </FilterDrawer>

      {sheet && (
        <div
          className="fixed inset-0 z-40 flex flex-col bg-surface-raised lg:hidden"
          role="dialog"
          aria-modal
          aria-label={t("filters.title")}
        >
          <div className="flex h-14 shrink-0 items-center border-b border-line px-4">
            <h2 className="gis-h3 text-ink">{t("filters.title")}</h2>
            <button
              type="button"
              onClick={() => setSheet(false)}
              className="ms-auto rounded-full p-2 text-ink-muted hover:bg-surface hover:text-ink"
              aria-label={t("filters.close")}
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4">{filters}</div>
          <div className="flex shrink-0 gap-2 border-t border-line p-3">
            <button
              type="button"
              onClick={() => navigate({ search: "" }, { replace: true })}
              className="gis-button-text min-h-11 rounded-lg border border-line bg-surface-elevated px-4 py-2.5 text-ink hover:border-primary hover:text-primary"
            >
              {t("filters.clear")}
            </button>
            <button
              type="button"
              onClick={() => setSheet(false)}
              className="gis-button-text min-h-12 flex-1 rounded-lg bg-primary py-2.5 text-on-primary transition-colors hover:bg-primary-hover"
            >
              {result
                ? t("filters.show", { value: formatNumber(result.total, language) })
                : t("search.loading")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
