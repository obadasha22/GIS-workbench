import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Pencil, Plus } from "lucide-react";
import {
  NAMED_AREA_KINDS,
  type AreaGeometry,
  type Layer,
  type MapFeature,
  type NamedArea,
  type NamedAreaKind,
} from "@damascus/shared";
import MapCanvas, { type MapHandle } from "../map/MapCanvas";
import MapControls from "../components/MapControls";
import "../map/workspace.css";
import { RequireAccess } from "./AdminLayout";
import { errorCode, useCan, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

// Named areas (map plan UX-20): developments, zones and landmarks the team draws. The clients'
// map shows the visible ones as labelled outlines and lists them first in its place search.

export default function NamedAreasPage() {
  return (
    <RequireAccess page="areas">
      <NamedAreasEditor />
    </RequireAccess>
  );
}

/** One map layer per kind, and one for hidden areas, so the colour tells which is which. */
const KIND_LAYERS: Record<NamedAreaKind | "hidden", Layer> = {
  development: layer("00000000-0000-4000-8000-00000000b001", "#7c3aed"),
  zone: layer("00000000-0000-4000-8000-00000000b002", "#0e7490"),
  landmark: layer("00000000-0000-4000-8000-00000000b003", "#b45309"),
  hidden: layer("00000000-0000-4000-8000-00000000b004", "#94a3b8"),
};
function layer(id: string, color: string): Layer {
  return { id, name: id, color, version: 1, updatedAt: "2026-11-04T00:00:00Z" };
}
const areaLayers = Object.values(KIND_LAYERS);

type Draft = {
  id: string;
  /** 0 until the area is first saved. */
  version: number;
  name: { ar: string; en: string };
  kind: NamedAreaKind;
  hidden: boolean;
  geometry: AreaGeometry | null;
  saved?: NamedArea;
};

function newDraft(): Draft {
  return {
    id: crypto.randomUUID(),
    version: 0,
    name: { ar: "", en: "" },
    kind: "development",
    hidden: false,
    geometry: null,
  };
}

function fromArea(area: NamedArea): Draft {
  return {
    id: area.id,
    version: area.version,
    name: { ...area.name },
    kind: area.kind,
    hidden: area.hidden,
    geometry: area.geometry,
    saved: area,
  };
}

/** The outline as one polygon, when it has a single part without holes (the map edits those). */
function editablePolygon(geometry: AreaGeometry): AreaGeometry | null {
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return parts.length === 1 && parts[0]!.length === 1
    ? { type: "Polygon", coordinates: parts[0]! }
    : null;
}

function areaFeatures(areas: NamedArea[], label: (a: NamedArea) => string): MapFeature[] {
  return areas.flatMap((area) => {
    const parts =
      area.geometry.type === "Polygon" ? [area.geometry.coordinates] : area.geometry.coordinates;
    return parts.map((rings) => ({
      id: area.id,
      layerId: KIND_LAYERS[area.hidden ? "hidden" : area.kind].id,
      geometry: { type: "Polygon" as const, coordinates: [rings[0]!] },
      properties: { name: label(area) },
      version: area.version,
      updatedAt: area.updatedAt,
    }));
  });
}

function NamedAreasEditor() {
  const { t, i18n } = useTranslation();
  const { data, changed } = useSession();
  const canEdit = useCan("editor");
  const canHide = useCan("supervisor");
  const canvas = useRef<MapHandle>(null);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reshaping, setReshaping] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const loaded = useLoad((back) => back.namedAreas(), []);
  const areas = loaded.data ?? [];

  const en = i18n.language.startsWith("en");
  const label = (a: Pick<NamedArea, "name">) => (en ? a.name.en : a.name.ar);
  const features = useMemo(() => areaFeatures(areas, label), [areas, en]);
  const Back = i18n.dir() === "rtl" ? ArrowRight : ArrowLeft;

  function open(area: NamedArea) {
    canvas.current?.cancel();
    setReshaping(false);
    setMessage(null);
    setDraft(fromArea(area));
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
  function reshape(area: NamedArea) {
    const polygon = editablePolygon(area.geometry);
    if (!ready || !polygon) return;
    const [feature] = areaFeatures([{ ...area, geometry: polygon }], label);
    canvas.current?.begin("Polygon", feature);
    setReshaping(true);
  }
  async function save() {
    if (!draft?.geometry) return;
    const name = { ar: draft.name.ar.trim(), en: draft.name.en.trim() };
    setBusy(true);
    try {
      const fields = { name, kind: draft.kind, geometry: draft.geometry };
      const saved = draft.saved
        ? await data.updateNamedArea(draft.id, {
            ...fields,
            hidden: draft.hidden,
            version: draft.version,
          })
        : await data.createNamedArea({ ...fields, id: draft.id });
      canvas.current?.cancel();
      setReshaping(false);
      setDraft(fromArea(saved));
      setMessage({ tone: "ok", text: t("admin.areas.saved") });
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
      draft.name.ar !== saved.name.ar ||
      draft.name.en !== saved.name.en ||
      draft.kind !== saved.kind ||
      draft.hidden !== saved.hidden ||
      draft.geometry !== saved.geometry),
  );
  const named = Boolean(draft?.name.ar.trim() && draft.name.en.trim());

  return (
    <div className="flex flex-col md:h-full md:flex-row">
      <aside className="order-2 shrink-0 border-line bg-surface-elevated md:order-none md:w-96 md:overflow-y-auto md:border-e">
        {!draft ? (
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-bold text-ink">{t("admin.nav.areas")}</h1>
              {canEdit && (
                <Button tone="primary" onClick={startNew} disabled={!ready}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t("admin.areas.new")}
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs text-ink-muted">{t("admin.areas.intro")}</p>
            {loaded.error && (
              <div className="mt-3">
                <FormMessage tone="error">{t(`admin.errors.${loaded.error}`)}</FormMessage>
              </div>
            )}
            {loaded.data && areas.length === 0 && (
              <p className="mt-4 rounded-lg bg-surface p-3 text-sm text-ink-muted">
                {t("admin.areas.empty")}
              </p>
            )}
            <ul className="mt-3 divide-y divide-line" data-testid="named-areas">
              {areas.map((area) => (
                <li key={area.id}>
                  <button
                    type="button"
                    onClick={() => open(area)}
                    className="flex w-full items-center justify-between gap-2 py-2.5 text-start hover:text-primary"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">
                        {label(area)}
                      </span>
                      <span className="block truncate text-xs text-ink-muted">
                        {t(`admin.areas.kinds.${area.kind}`)} · {en ? area.name.ar : area.name.en}
                      </span>
                    </span>
                    {area.hidden && <HiddenBadge />}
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
                className="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface hover:text-ink"
              >
                <Back className="size-4" />
              </button>
              <h1 className="min-w-0 flex-1 truncate text-base font-bold text-ink">
                {saved ? label(saved) : t("admin.areas.new")}
              </h1>
              {saved?.hidden && <HiddenBadge />}
            </div>

            {!draft.geometry && (
              <p className="rounded-lg bg-primary-subtle p-3 text-xs text-primary">
                {t("admin.areas.drawHint")}
              </p>
            )}
            {saved &&
              canEdit &&
              !reshaping &&
              (editablePolygon(saved.geometry) ? (
                <Button onClick={() => reshape(saved)} disabled={!ready}>
                  <Pencil className="size-4" aria-hidden="true" />
                  {t("admin.areas.reshape")}
                </Button>
              ) : (
                <p className="text-xs text-ink-muted">{t("admin.areas.multiShape")}</p>
              ))}
            {reshaping && <p className="text-xs text-ink-muted">{t("admin.areas.reshapeHint")}</p>}

            <Field label={t("admin.areas.nameAr")}>
              <input
                className={inputClass}
                dir="rtl"
                lang="ar"
                maxLength={120}
                value={draft.name.ar}
                disabled={!canEdit}
                onChange={(e) =>
                  setDraft({ ...draft, name: { ...draft.name, ar: e.target.value } })
                }
              />
            </Field>
            <Field label={t("admin.areas.nameEn")}>
              <input
                className={inputClass}
                dir="ltr"
                lang="en"
                maxLength={120}
                value={draft.name.en}
                disabled={!canEdit}
                onChange={(e) =>
                  setDraft({ ...draft, name: { ...draft.name, en: e.target.value } })
                }
              />
            </Field>
            <Field label={t("admin.areas.kind")}>
              <select
                className={inputClass}
                value={draft.kind}
                disabled={!canEdit}
                onChange={(e) => setDraft({ ...draft, kind: e.target.value as NamedAreaKind })}
              >
                {NAMED_AREA_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`admin.areas.kinds.${kind}`)}
                  </option>
                ))}
              </select>
            </Field>
            {saved && (
              <label className="flex items-start gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={draft.hidden}
                  disabled={!canHide}
                  onChange={(e) => setDraft({ ...draft, hidden: e.target.checked })}
                />
                <span>
                  {t("admin.areas.hidden")}
                  <span className="block text-xs text-ink-muted">
                    {t("admin.areas.hiddenHint")}
                  </span>
                </span>
              </label>
            )}

            {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button
                  tone="primary"
                  onClick={save}
                  disabled={busy || !draft.geometry || !named || !unsaved}
                >
                  {t("admin.save")}
                </Button>
                <Button onClick={close}>{t("admin.cancel")}</Button>
              </div>
            )}
          </div>
        )}
      </aside>

      <div className="gis-map-plain relative h-[60svh] min-h-[360px] shrink-0 md:h-auto md:flex-1">
        <MapCanvas
          ref={canvas}
          features={features}
          layers={areaLayers}
          selected={draft?.saved?.id ?? null}
          editing={reshaping ? (draft?.id ?? null) : null}
          onSelect={(id) => {
            const area = areas.find((a) => a.id === id);
            if (area && !unsaved) open(area);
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

function HiddenBadge() {
  const { t } = useTranslation();
  return (
    <span className="inline-block shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-faint">
      {t("admin.areas.hiddenBadge")}
    </span>
  );
}
