import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { ArrowLeft, Pencil, Plus, Send } from "lucide-react";
import {
  CONFIDENCE_LEVELS,
  LEGAL_CLASSES,
  PARCEL_SOURCES,
  type AreaGeometry,
  type Parcel,
  type ParcelInput,
} from "@damascus/shared";
import MapCanvas, { type MapHandle } from "../map/MapCanvas";
import MapControls from "../components/MapControls";
import { getMapLayerState, setMapLayer } from "../map/map-layers";
import "../map/workspace.css";
import { RequireAccess } from "./AdminLayout";
import { areaM2, overlappingParcels } from "./geometry";
import { editableShape, parcelFeatures, parcelInput, parcelLayers } from "./parcel-map";
import { errorCode, useCan, useLoad, useSession } from "./session";
import { useFormat } from "./format";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";
import ParcelRights from "./ParcelRights";
import PhotoGallery from "./PhotoGallery";
import GpsCornerTracker from "./GpsCornerTracker";

export default function ParcelsPage() {
  return (
    <RequireAccess page="parcels">
      <ParcelsEditor />
    </RequireAccess>
  );
}

/** The parcel being added or edited: every input field, with the shape once drawn. */
type Draft = Omit<ParcelInput, "geometry"> & {
  id: string;
  version: number;
  geometry: AreaGeometry | null;
  /** The stored parcel, absent for a new one. */
  saved?: Parcel;
};

function newDraft(): Draft {
  return {
    id: crypto.randomUUID(),
    version: 0,
    geometry: null,
    approximate: true,
    source: "team_trace",
    confidence: "medium",
    legalClass: null,
  };
}

function ParcelsEditor() {
  const { t, i18n } = useTranslation();
  const { data, changed } = useSession();
  const seesOwners = useCan("editor");
  const format = useFormat();
  const canvas = useRef<MapHandle>(null);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reshaping, setReshaping] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Show the drone overlay when tracing parcels where available.
  useState(() => {
    if (!getMapLayerState().drone) setMapLayer("drone", true);
  });
  const parcels = useLoad((back) => back.parcels(), []).data ?? [];
  // A link from the review queue (?id=) opens its parcel once the list is in.
  const wanted = useSearchParams()[0].get("id");
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    const parcel = parcels.find((p) => p.id === wanted);
    if (!parcel || opened === wanted) return;
    setOpened(wanted);
    open(parcel);
  }, [parcels, wanted]);

  const label = (p: Pick<Parcel, "cadastralZone" | "parcelNumber">) =>
    [p.cadastralZone, p.parcelNumber].filter(Boolean).join(" ") || t("admin.parcels.unnamed");
  const features = useMemo(
    () => parcelFeatures(parcels, label),
    // Labels follow the interface language.
    [parcels, i18n.language],
  );
  const overlaps = useMemo(
    () =>
      draft?.geometry ? overlappingParcels(draft.geometry, parcels, draft.id) : ([] as string[]),
    [draft?.geometry, draft?.id, parcels],
  );
  function open(parcel: Parcel) {
    canvas.current?.cancel();
    setReshaping(false);
    setMessage(null);
    setDraft({ ...parcelInput(parcel), id: parcel.id, saved: parcel });
  }
  function close() {
    canvas.current?.cancel();
    setReshaping(false);
    setDraft(null);
    setMessage(null);
  }
  function startNew() {
    if (!ready) return;
    close();
    setDraft(newDraft());
    canvas.current?.begin("Polygon");
  }
  function reshape(parcel: Parcel) {
    if (!ready || parcel.geometry.type !== "Polygon") return;
    canvas.current?.begin("Polygon", parcelFeatures([parcel], label)[0]);
    setReshaping(true);
  }
  async function save() {
    if (!draft?.geometry) return;
    const { id, saved: _saved, ...input } = draft;
    setBusy(true);
    try {
      const saved = await data.putParcel(id, { ...input, geometry: draft.geometry });
      canvas.current?.cancel();
      setReshaping(false);
      setDraft({ ...parcelInput(saved), id: saved.id, saved });
      setMessage({ tone: "ok", text: t("admin.parcels.saved") });
      changed();
    } catch (error) {
      setMessage({ tone: "error", text: t(`admin.errors.${errorCode(error)}`) });
    } finally {
      setBusy(false);
    }
  }
  async function sendToReview(parcel: Parcel) {
    setBusy(true);
    try {
      const moved = await data.parcelStatus(parcel.id, {
        to: "in_review",
        note: null,
        version: parcel.version,
      });
      setDraft({ ...parcelInput(moved), id: moved.id, saved: moved });
      setMessage({ tone: "ok", text: t("admin.parcels.sentToReview") });
      changed();
    } catch (error) {
      setMessage({ tone: "error", text: t(`admin.errors.${errorCode(error)}`) });
    } finally {
      setBusy(false);
    }
  }

  const saved = draft?.saved;
  const unsaved = Boolean(
    draft &&
    (!saved ||
      reshaping ||
      JSON.stringify(parcelInput(saved)) !== JSON.stringify(withoutMeta(draft))),
  );

  return (
    <div className="flex flex-col md:h-full md:flex-row">
      <aside className="order-2 shrink-0 border-line bg-surface-elevated md:order-none md:w-96 md:overflow-y-auto md:border-e">
        {!draft ? (
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-bold text-ink">{t("admin.nav.parcels")}</h1>
              <Button tone="primary" onClick={startNew} disabled={!ready}>
                <Plus className="size-4" aria-hidden="true" />
                {t("admin.parcels.new")}
              </Button>
            </div>
            <ul className="mt-3 divide-y divide-line">
              {parcels.map((parcel) => (
                <li key={parcel.id}>
                  <button
                    type="button"
                    onClick={() => open(parcel)}
                    className="flex w-full items-center justify-between gap-2 py-3 text-start hover:text-primary"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-base font-bold text-ink">
                        {label(parcel)}
                      </span>
                      <span className="block text-sm text-ink-muted">
                        {t("admin.parcels.areaValue", {
                          area: format.number(parcel.areaMeasuredM2),
                        })}
                        {parcel.legalClass &&
                          ` · ${format.label("legal_class", parcel.legalClass)}`}
                      </span>
                    </span>
                    <StatusBadge status={parcel.status} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-4 p-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={close}
                title={t("admin.back")}
                aria-label={t("admin.back")}
                className="flex size-9 items-center justify-center rounded-[4px] text-ink-muted hover:bg-surface hover:text-ink"
              >
                <ArrowLeft className="size-4 gis-icon-rtl" />
              </button>
              <h1 className="min-w-0 flex-1 truncate text-lg font-bold text-ink">
                {saved ? label(saved) : t("admin.parcels.new")}
              </h1>
              {saved && <StatusBadge status={saved.status} />}
            </div>

            {!draft.geometry ? (
              <p className="rounded-[4px] bg-primary-subtle p-3 text-sm font-medium text-primary-strong">
                {t("admin.parcels.drawHint")}
              </p>
            ) : (
              <p className="text-base font-medium text-ink" data-testid="parcel-area">
                {t("admin.parcels.areaValue", { area: format.number(areaM2(draft.geometry)) })}
              </p>
            )}
            {overlaps.length > 0 && (
              <FormMessage tone="error">
                {t("admin.parcels.overlapWarning", {
                  parcels: format.list(
                    overlaps
                      .map((id) => parcels.find((p) => p.id === id))
                      .filter((p) => p !== undefined)
                      .map(label),
                  ),
                })}
              </FormMessage>
            )}
            {saved &&
              !reshaping &&
              (editableShape(saved.geometry) ? (
                <Button onClick={() => reshape(saved)} disabled={!ready}>
                  <Pencil className="size-4" aria-hidden="true" />
                  {t("admin.parcels.reshape")}
                </Button>
              ) : (
                <p className="text-sm text-ink-muted">{t("admin.parcels.multiShape")}</p>
              ))}
            {reshaping && (
              <p className="text-sm text-ink-muted">{t("admin.parcels.reshapeHint")}</p>
            )}

            <GpsCornerTracker
              onApply={(geometry) =>
                setDraft((d) => (d ? { ...d, geometry, source: "gps_survey" } : d))
              }
            />

            <Field label={t("admin.parcels.legalClass")}>
              <select
                className={inputClass}
                value={draft.legalClass ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    legalClass: (e.target.value || null) as Draft["legalClass"],
                  })
                }
              >
                <option value="">{t("admin.parcels.unknown")}</option>
                {LEGAL_CLASSES.map((code) => (
                  <option key={code} value={code}>
                    {format.label("legal_class", code)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("admin.parcels.source")}>
                <select
                  className={inputClass}
                  value={draft.source}
                  onChange={(e) => {
                    const source = e.target.value as Draft["source"];
                    // Only registry data may clear the approximate flag.
                    setDraft({
                      ...draft,
                      source,
                      approximate: source === "registry" ? draft.approximate : true,
                    });
                  }}
                >
                  {PARCEL_SOURCES.map((code) => (
                    <option key={code} value={code}>
                      {t(`admin.parcels.sources.${code}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("admin.parcels.confidence")}>
                <select
                  className={inputClass}
                  value={draft.confidence}
                  onChange={(e) =>
                    setDraft({ ...draft, confidence: e.target.value as Draft["confidence"] })
                  }
                >
                  {CONFIDENCE_LEVELS.map((code) => (
                    <option key={code} value={code}>
                      {t(`admin.parcels.confidenceLevels.${code}`)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <label className="flex items-start gap-2 text-base font-medium text-ink-body">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-primary"
                checked={draft.approximate}
                disabled={draft.source !== "registry"}
                onChange={(e) => setDraft({ ...draft, approximate: e.target.checked })}
              />
              <span>
                {t("admin.parcels.approximate")}
                <span className="block text-sm text-ink-muted">
                  {t("admin.parcels.approximateHint")}
                </span>
              </span>
            </label>

            {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
            <div className="flex flex-wrap gap-2">
              <Button
                tone="primary"
                onClick={save}
                disabled={busy || !draft.geometry || overlaps.length > 0 || !unsaved}
              >
                {t("admin.save")}
              </Button>
              {saved?.status === "draft" && !unsaved && (
                <Button onClick={() => sendToReview(saved)} disabled={busy}>
                  <Send className="size-4 gis-icon-rtl" aria-hidden="true" />
                  {t("admin.sendToReview")}
                </Button>
              )}
              <Button onClick={close}>{t("admin.cancel")}</Button>
            </div>
            {/* Rights name owners, which the observer never sees. */}
            {saved && seesOwners && <ParcelRights parcel={saved} />}
            {/* Data entry and up add photos; viewers see them. */}
            {saved && (
              <PhotoGallery owner={{ type: "parcel", id: saved.id }} readOnly={!seesOwners} />
            )}
          </div>
        )}
      </aside>

      <div className="gis-map-plain relative h-[60svh] min-h-[360px] shrink-0 md:h-auto md:flex-1">
        <MapCanvas
          ref={canvas}
          features={features}
          layers={parcelLayers}
          selected={draft?.saved?.id ?? null}
          editing={reshaping ? (draft?.id ?? null) : null}
          onSelect={(id) => {
            const parcel = parcels.find((p) => p.id === id);
            if (parcel && !unsaved) open(parcel);
          }}
          onCreated={(geometry) => {
            if (geometry.type === "Polygon") setDraft((d) => (d ? { ...d, geometry } : d));
          }}
          onReady={setReady}
        />
        <div className="gis-no-print absolute top-3 start-3 z-20">
          <MapControls
            onZoomIn={() => canvas.current?.zoomIn()}
            onZoomOut={() => canvas.current?.zoomOut()}
            onResetBearing={() => canvas.current?.resetBearing()}
            onLocateMe={() => canvas.current?.locate()}
            onFitFeatures={() => canvas.current?.fitFeatures()}
            onHome={() => canvas.current?.home()}
            onToggleBoundaries={(v) => canvas.current?.boundaries(v)}
            hasFeatures={features.length > 0}
            disabled={!ready}
          />
        </div>
      </div>
    </div>
  );
}

function withoutMeta(draft: Draft): ParcelInput | null {
  if (!draft.geometry) return null;
  const { id: _id, saved: _saved, ...input } = draft;
  return { ...input, geometry: draft.geometry };
}
