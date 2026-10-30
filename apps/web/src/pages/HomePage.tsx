import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import MapWorkspace from "../map/MapWorkspace";

export default function HomePage() {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = t("workspaceTitle");
  }, [t]);
  return <MapWorkspace />;
}
