import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import HomePage from "../pages/HomePage";
import { referenceAreas } from "./reference-areas";
import { useLoad } from "./session";

/**
 * The team map: the browser workspace, with the named areas from /admin/areas drawn under it in
 * their own style (hidden ones grey). They are a read-only layer here, edited on their own page.
 */
export default function TeamMapPage() {
  const { t, i18n } = useTranslation();
  // A failed read leaves the map without them; the areas page shows the error.
  const loaded = useLoad((back) => back.namedAreas(), []);
  const reference = useMemo(
    () => referenceAreas(loaded.data ?? [], i18n.language, t),
    [loaded.data, i18n.language, t],
  );
  return <HomePage reference={reference} />;
}
