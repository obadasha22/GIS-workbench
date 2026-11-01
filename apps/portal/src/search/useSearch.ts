import type { ListingSearchQuery, ListingSearchResult } from "@damascus/shared";
import { useEffect, useRef, useState } from "react";
import {
  filterKey,
  type ListingPins,
  type ListingShapes,
  portalData,
  searchFromQuery,
} from "../data";

/** One list request per user action, after this pause (the contract's request budget). */
export const SEARCH_DEBOUNCE_MS = 400;

type Loaded<T> = { data: T | null; loading: boolean; failed: boolean };

/**
 * The list and the pins for one search. The list waits for typing and clicking to settle;
 * the pins are asked for once per filter change (sort and page do not count), and the map
 * clusters and fits them locally, so panning makes no request.
 */
export function useSearch(query: ListingSearchQuery) {
  const [list, setList] = useState<Loaded<ListingSearchResult>>({
    data: null,
    loading: true,
    failed: false,
  });
  const [pins, setPins] = useState<Loaded<ListingPins>>({
    data: null,
    loading: true,
    failed: false,
  });
  const [shapes, setShapes] = useState<Loaded<ListingShapes>>({
    data: null,
    loading: true,
    failed: false,
  });
  const current = useRef(query);
  current.current = query;
  const listKey = searchFromQuery(query);
  const pinsKey = filterKey(query);

  useEffect(() => {
    const controller = new AbortController();
    setList((state) => ({ ...state, loading: true, failed: false }));
    const timer = setTimeout(() => {
      portalData
        .search(current.current, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setList({ data, loading: false, failed: false });
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setList((state) => ({ ...state, loading: false, failed: true }));
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [listKey]);

  useEffect(() => {
    const controller = new AbortController();
    setPins((state) => ({ ...state, loading: true, failed: false }));
    portalData
      .pins(current.current, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setPins({ data, loading: false, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setPins((state) => ({ ...state, loading: false, failed: true }));
      });
    return () => controller.abort();
  }, [pinsKey]);

  // The outlines follow the pins: once per filter change, for the whole region.
  useEffect(() => {
    const controller = new AbortController();
    setShapes((state) => ({ ...state, loading: true, failed: false }));
    portalData
      .shapes(current.current, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setShapes({ data, loading: false, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setShapes((state) => ({ ...state, loading: false, failed: true }));
      });
    return () => controller.abort();
  }, [pinsKey]);

  return { list, pins, shapes };
}
