import { useEffect, useState } from "react";

const MAX_AGE_MS = 5 * 60_000;

export type LiveRead<T> = (refresh?: boolean) => Promise<T>;

/**
 * A read the map draws from (named areas, the team's layers): concurrent calls share one
 * request, an answer is kept five minutes, `refresh` reads again, and a failure can be retried.
 */
export function liveRead<T>(read: () => Promise<T>): LiveRead<T> {
  let loading: Promise<T> | null = null;
  let cached: { value: T; at: number } | null = null;
  return (refresh = false) => {
    if (loading) return loading;
    if (!refresh && cached && Date.now() - cached.at < MAX_AGE_MS)
      return Promise.resolve(cached.value);
    loading = read().then(
      (value) => {
        cached = { value, at: Date.now() };
        loading = null;
        return value;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
    return loading;
  };
}

/**
 * The read's value once loaded, read again when the member comes back to the tab (after an
 * edit in the back office, say); `empty` while loading or when it fails, as the map works
 * without it. No polling.
 */
export function useLiveRead<T>(load: LiveRead<T>, empty: T): T {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    let live = true;
    const read = (refresh = false) => {
      void load(refresh).then(
        (loaded) => live && setValue(loaded),
        () => undefined,
      );
    };
    const refresh = () => {
      if (document.visibilityState === "visible") read(true);
    };
    read();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  return value;
}
