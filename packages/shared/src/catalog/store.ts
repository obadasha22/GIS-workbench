import { catalogSeed } from "./seed";
import type { Catalog } from "./schema";

/**
 * The catalog an app shows: the compiled seed until the API's `GET /catalog` answers (sample
 * mode keeps the seed). Framework-free; the apps wrap it in `useSyncExternalStore`.
 */
export function createCatalogStore(initial: Catalog = catalogSeed) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: (): Catalog => current,
    set(next: Catalog) {
      if (next === current) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
export type CatalogStore = ReturnType<typeof createCatalogStore>;

/** The app's one catalog. */
export const catalogStore = createCatalogStore();
