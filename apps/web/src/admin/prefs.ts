import { useCallback, useSyncExternalStore } from "react";
import type { AdminPage } from "./pages";

// Each person's own back office layout: pinned and hidden menu entries and the home sections.
// It lives in this browser only (no account setting): a cleared browser shows the defaults.

/** Menu entries a person can pin or hide: the team map and every back office page. */
export type MenuEntry = "map" | AdminPage;
export const HOME_SECTIONS = ["actions", "waiting", "recent"] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

export type AdminPrefs = {
  pinned: MenuEntry[];
  hidden: MenuEntry[];
  /** Home sections switched off. */
  homeOff: HomeSection[];
};
export const DEFAULT_PREFS: AdminPrefs = { pinned: [], hidden: [], homeOff: [] };

const key = (userId: string) => `gis.admin.prefs.${userId}`;
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; prefs: AdminPrefs }>();

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, 40) : [];

/** Reads stored prefs; anything unreadable gives the defaults. */
export function parsePrefs(raw: string | null): AdminPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    return {
      pinned: strings(value.pinned) as MenuEntry[],
      hidden: strings(value.hidden) as MenuEntry[],
      homeOff: strings(value.homeOff).filter((s): s is HomeSection =>
        (HOME_SECTIONS as readonly string[]).includes(s),
      ),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function read(userId: string): AdminPrefs {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key(userId));
  } catch {
    // Storage blocked (private mode): defaults.
  }
  const hit = cache.get(userId);
  if (hit && hit.raw === raw) return hit.prefs;
  const prefs = parsePrefs(raw);
  cache.set(userId, { raw, prefs });
  return prefs;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The signed-in person's prefs and a setter; without a user, the defaults. */
export function useAdminPrefs(userId: string | undefined) {
  const prefs = useSyncExternalStore(subscribe, () => (userId ? read(userId) : DEFAULT_PREFS));
  const update = useCallback(
    (change: (prefs: AdminPrefs) => AdminPrefs) => {
      if (!userId) return;
      try {
        localStorage.setItem(key(userId), JSON.stringify(change(read(userId))));
      } catch {
        // Not saved; the menu keeps its current layout.
      }
      listeners.forEach((listener) => listener());
    },
    [userId],
  );
  return [prefs, update] as const;
}

/** Adds `item` to `list`, or takes it out. */
export function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((i) => i !== item) : [...list, item];
}
