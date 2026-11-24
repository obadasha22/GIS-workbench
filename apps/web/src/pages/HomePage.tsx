import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import MapWorkspace from "../map/MapWorkspace";
import type { ReferenceArea } from "../map/MapCanvas";

export default function HomePage({
  reference,
  initialLayerId,
  initialFeatureId,
}: {
  reference?: ReferenceArea[];
  initialLayerId?: string | null;
  initialFeatureId?: string | null;
}) {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = t("workspaceTitle");
  }, [t]);
  return (
    <MapWorkspace
      reference={reference}
      initialLayerId={initialLayerId}
      initialFeatureId={initialFeatureId}
    />
  );
}
