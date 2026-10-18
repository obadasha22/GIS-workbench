import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import MapCanvas from "../map/MapCanvas";
import "../map/workspace.css";

// Only the public basemap is exposed here. Member layers are fetched after login.
export default function PreviewPage() {
  const { t } = useTranslation();
  return (
    <section className="gis-workspace" data-testid="public-map-preview">
      <div className="gis-toolbar">
        <div>
          <h1>{t("map.title")}</h1>
          <p>{t("map.preview")}</p>
        </div>
        <Link className="rounded border border-line px-4 py-2" to="/login">
          {t("login.title")}
        </Link>
      </div>
      <MapCanvas
        features={[]}
        layers={[]}
        selected={null}
        editing={null}
        onSelect={() => {}}
        onCreated={() => {}}
        onReady={() => {}}
      />
      <p className="p-4 text-sm text-muted">{t("map.previewNote")}</p>
    </section>
  );
}
