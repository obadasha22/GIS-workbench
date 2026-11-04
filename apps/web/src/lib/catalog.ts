import { useSyncExternalStore } from "react";
import { catalogStore, type Catalog } from "@damascus/shared";

/** The catalog the back office shows: the API's once loaded (session.tsx), else the seed. */
export function useCatalog(): Catalog {
  return useSyncExternalStore(catalogStore.subscribe, catalogStore.get, catalogStore.get);
}
