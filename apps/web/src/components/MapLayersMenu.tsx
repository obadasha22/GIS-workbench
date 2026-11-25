import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Layers } from "lucide-react";
import {
  MAP_LAYER_IDS,
  getMapLayerState,
  setMapLayer,
  subscribeMapLayers,
} from "../map/map-layers";
import { hasZoningPlans, subscribeZoning } from "../map/zoning";

const PANEL_ID = "map-layers-panel";

export default function MapLayersMenu() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const layers = useSyncExternalStore(subscribeMapLayers, getMapLayerState);
  // The zoning and parks switches only where a zoning plan is loaded (the team map, for staff).
  const zoning = useSyncExternalStore(subscribeZoning, hasZoningPlans);
  const ids = MAP_LAYER_IDS.filter((id) => (id !== "zoning" && id !== "parks") || zoning);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        (panelRef.current?.contains(target) || buttonRef.current?.contains(target))
      ) {
        return;
      }
      // Leave focus where the user clicked (the search field, the map); only Esc returns it.
      setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        title={t("map.basemapLayers.title")}
        aria-label={t("map.basemapLayers.title")}
        aria-expanded={open}
        aria-controls={PANEL_ID}
        data-testid="layers-toggle"
        onClick={() => setOpen((value) => !value)}
        className={`flex size-9 items-center justify-center rounded-xl transition-colors ${
          open
            ? "bg-primary-subtle text-primary-strong"
            : "text-ink hover:bg-surface-elevated active:bg-line/40"
        }`}
      >
        <Layers className="size-4" />
      </button>
      {open && (
        <div
          ref={panelRef}
          id={PANEL_ID}
          role="group"
          aria-label={t("map.basemapLayers.title")}
          // Anchored to the button's bottom edge, so it grows upward clear of the credits.
          className="gis-layers-panel absolute end-full me-2 bottom-0 w-56 max-w-[calc(100vw-5rem)] rounded-xl border border-line bg-surface-raised p-2 shadow-lg dark:shadow-none"
        >
          <h2 className="px-2 pb-1 pt-2 text-sm font-bold text-ink-muted">
            {t("map.basemapLayers.title")}
          </h2>
          <ul className="flex flex-col">
            {ids.map((id, index) => (
              <li key={id}>
                {index > 0 && <div className="h-px w-full bg-line/60" aria-hidden="true" />}
                <label className="flex cursor-pointer items-center gap-2.5 px-2 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface-elevated">
                  <input
                    type="checkbox"
                    data-testid={`layer-${id}`}
                    checked={layers[id]}
                    onChange={(event) => setMapLayer(id, event.target.checked)}
                    className="size-4 accent-primary"
                  />
                  {t(`map.basemapLayers.${id}`)}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
