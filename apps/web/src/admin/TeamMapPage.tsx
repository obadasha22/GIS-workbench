import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import HomePage from "../pages/HomePage";
import type { ReferenceArea } from "../map/MapCanvas";
import { useLoad } from "./session";

/**
 * The team map: the browser workspace, with the named areas from /admin/areas drawn under it as
 * dashed outlines (hidden ones fainter). They are edited on their own page, never here.
 */
export default function TeamMapPage() {
  const { i18n } = useTranslation();
  const en = i18n.language.startsWith("en");
  // A failed read leaves the map without them; the areas page shows the error.
  const loaded = useLoad((back) => back.namedAreas(), []);
  const reference = useMemo<ReferenceArea[]>(
    () =>
      (loaded.data ?? []).map((area) => ({
        id: area.id,
        name: en ? area.name.en : area.name.ar,
        geometry: area.geometry,
        muted: area.hidden,
      })),
    [loaded.data, en],
  );
  return <HomePage reference={reference} />;
}
