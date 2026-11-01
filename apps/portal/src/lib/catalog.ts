import { useSyncExternalStore } from "react";
import { catalogStore, type Catalog } from "@damascus/shared";

/** The catalog the app shows: the API's once loaded (data/session.tsx), else the seed. */
export function useCatalog(): Catalog {
  return useSyncExternalStore(catalogStore.subscribe, catalogStore.get, catalogStore.get);
}
