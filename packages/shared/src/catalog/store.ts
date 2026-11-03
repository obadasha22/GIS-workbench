import { catalogSeed } from "./seed";
import { catalogSchema, type Catalog } from "./schema";

/** Same-origin sample apps share the edited catalog; production always uses the API. */
export const SAMPLE_CATALOG_KEY = "gis.sampleCatalog.v1";
export function readSampleCatalog(storage: { getItem(key: string): string | null }): Catalog {
  try {
    const saved = storage.getItem(SAMPLE_CATALOG_KEY);
    if (saved) {
      const parsed = catalogSchema.safeParse(JSON.parse(saved));
      if (parsed.success) return parsed.data;
    }
  } catch {
    // Sample data is optional when storage is blocked or damaged.
  }
  return catalogSeed;
}

/**
 * The catalog an app shows: the compiled seed until the API's `GET /catalog` answers (sample
 * mode can share an edited snapshot). Framework-free; the apps wrap it in `useSyncExternalStore`.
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
