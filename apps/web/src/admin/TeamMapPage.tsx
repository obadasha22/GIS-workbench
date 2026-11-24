import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import HomePage from "../pages/HomePage";
import { API_BASE, API_MODE, authToken } from "../lib/auth";
import { localMap } from "../lib/local-map";
import { createSharedMap, MapStoreContext } from "../lib/map-store";
import { referenceAreas } from "./reference-areas";
import { setZoningPlans } from "../map/zoning";
import { useLoad } from "./session";

/**
 * The team map: layers the whole team draws in, shared through the API (in sample mode, kept in
 * this browser), with the named areas from /admin/areas drawn under them in their own style
 * (hidden ones grey). Those are a read-only layer here, edited on their own page. The zoning
 * plans extracted from the councils' CAD files draw as their own read-only layer (map/zoning.ts).
 */
export default function TeamMapPage() {
  const { t, i18n } = useTranslation();
  const [searchParams] = useSearchParams();
  const initialLayerId = searchParams.get("layer");
  const initialFeatureId = searchParams.get("feature");
  const store = useMemo(() => (API_MODE ? createSharedMap(API_BASE, authToken) : localMap), []);
  // A failed read leaves the map without them; the areas page shows the error.
  const loaded = useLoad((back) => back.namedAreas(), []);
  const reference = useMemo(
    () => referenceAreas(loaded.data ?? [], i18n.language, t),
    [loaded.data, i18n.language, t],
  );
  // The zoning plans (staff only); a failed read leaves the map without them.
  const zoning = useLoad((back) => back.zoning(), []);
  useEffect(() => {
    setZoningPlans(zoning.data ?? []);
    return () => setZoningPlans([]);
  }, [zoning.data]);
  return (
    <MapStoreContext.Provider value={store}>
      <HomePage
        reference={reference}
        initialLayerId={initialLayerId}
        initialFeatureId={initialFeatureId}
      />
    </MapStoreContext.Provider>
  );
}
