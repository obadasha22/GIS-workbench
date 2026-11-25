import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Pencil, Plus } from "lucide-react";
import { gisNumberLocale } from "@damascus/ui";
import {
  NAMED_AREA_KINDS,
  NAMED_AREA_MAX_FILL,
  NAMED_AREA_OUTLINES,
  namedAreaStyle,
  type AreaGeometry,
  type Layer,
  type MapFeature,
  type NamedArea,
  type NamedAreaKind,
  type NamedAreaOutline,
  type NamedAreaStyle,
} from "@damascus/shared";
import MapCanvas, { type MapHandle } from "../map/MapCanvas";
import MapControls from "../components/MapControls";
import "../map/workspace.css";
import { RequireAccess } from "./AdminLayout";
import { referenceAreas } from "./reference-areas";
import { errorCode, useCan, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

// Named areas (map plan UX-20): developments, zones and landmarks the team draws. The clients'
// map uses their saved style and lists them first in its place search.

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
  return {
    id,
    name: id,
    color,
    kind: "general",
    published: false,
    version: 1,
    updatedAt: "2026-11-04T00:00:00Z",
  };
}
const areaLayers = Object.values(KIND_LAYERS);

type Draft = {
  id: string;
  /** 0 until the area is first saved. */
  version: number;
  name: { ar: string; en: string };
  kind: NamedAreaKind;
  /** null: the kind's style. */
  style: NamedAreaStyle | null;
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
    style: null,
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
    style: area.style ?? null,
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
  // Every area in its style, the open one as it is being edited, so the map previews it.
  const reference = useMemo(() => {
    const shown = areas
      .filter((area) => !(reshaping && area.id === draft?.id))
      .map((area) =>
        area.id === draft?.id
          ? { ...area, name: draft.name, kind: draft.kind, style: draft.style }
          : area,
      );
    if (draft && !draft.saved && draft.geometry && !reshaping)
      shown.push({
        id: draft.id,
        name: draft.name,
        kind: draft.kind,
        style: draft.style,
        geometry: draft.geometry,
        hidden: false,
        version: 0,
        createdAt: "",
        updatedAt: "",
        createdBy: "",
        updatedBy: "",
      });
    return referenceAreas(shown, i18n.language, t);
  }, [areas, draft, reshaping, i18n.language, t]);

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
      const fields = { name, kind: draft.kind, style: draft.style, geometry: draft.geometry };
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
      JSON.stringify(draft.style) !== JSON.stringify(saved.style ?? null) ||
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
              <h1 className="text-lg font-bold text-ink">{t("admin.nav.areas")}</h1>
              {canEdit && (
                <Button tone="primary" onClick={startNew} disabled={!ready}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t("admin.areas.new")}
                </Button>
              )}
            </div>
            <p className="mt-2 text-sm text-ink-muted">{t("admin.areas.intro")}</p>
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
                    className="flex w-full items-center justify-between gap-2 py-2.5 text-start hover:text-link"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <StyleSwatch style={namedAreaStyle(area)} muted={area.hidden} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-ink">
                          {label(area)}
                        </span>
                        <span className="block truncate text-sm text-ink-muted">
                          {t(`admin.areas.kinds.${area.kind}`)} · {en ? area.name.ar : area.name.en}
                        </span>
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
                <ArrowLeft className="size-4 gis-icon-rtl" aria-hidden="true" />
              </button>
              <h1 className="min-w-0 flex-1 truncate text-lg font-bold text-ink">
                {saved ? label(saved) : t("admin.areas.new")}
              </h1>
              {saved?.hidden && <HiddenBadge />}
            </div>

            {!draft.geometry && (
              <p className="rounded-lg bg-primary-subtle p-3 text-sm font-medium text-primary-strong">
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
                <p className="text-sm text-ink-muted">{t("admin.areas.multiShape")}</p>
              ))}
            {reshaping && <p className="text-sm text-ink-muted">{t("admin.areas.reshapeHint")}</p>}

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
            <StyleEditor
              style={draft.style}
              kind={draft.kind}
              disabled={!canEdit}
              onChange={(style) => setDraft({ ...draft, style })}
            />
            {saved && (
              <label className="flex items-start gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="mt-1 accent-primary"
                  checked={draft.hidden}
                  disabled={!canHide}
                  onChange={(e) => setDraft({ ...draft, hidden: e.target.checked })}
                />
                <span>
                  {t("admin.areas.hidden")}
                  <span className="block text-sm text-ink-muted">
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
          features={[]}
          layers={areaLayers}
          reference={reference}
          referenceSelected={draft?.id ?? null}
          onReference={(id) => {
            const area = areas.find((a) => a.id === id);
            if (area && !unsaved) open(area);
          }}
          selected={null}
          editing={reshaping ? (draft?.id ?? null) : null}
          onSelect={() => {}}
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
            hasFeatures={areas.length > 0}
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
    <span className="inline-block shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-sm font-bold text-ink-muted">
      {t("admin.areas.hiddenBadge")}
    </span>
  );
}

/** Quick colours that read well over the basemap; any other comes from the colour picker. */
const PRESETS = ["#037e87", "#14305e", "#4a7bb7", "#76923a", "#b45309", "#be123c", "#7c3aed"];

/** A small sample of a style: its fill, and its outline's colour and line style. */
function StyleSwatch({ style, muted = false }: { style: NamedAreaStyle; muted?: boolean }) {
  const color = muted ? "#94a3b8" : style.color;
  const outline = muted ? "dashed" : style.outline;
  const alpha = Math.round(style.fill * 255)
    .toString(16)
    .padStart(2, "0");
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 shrink-0 rounded-[3px]"
      style={{
        background: `${color}${alpha}`,
        border:
          outline === "none"
            ? "1px solid transparent"
            : `${Math.min(style.width, 3)}px ${outline} ${color}`,
      }}
    />
  );
}

/** How the area is drawn on both maps; any change starts from the kind's style. */
function StyleEditor({
  style,
  kind,
  disabled,
  onChange,
}: {
  style: NamedAreaStyle | null;
  kind: NamedAreaKind;
  disabled: boolean;
  onChange(style: NamedAreaStyle | null): void;
}) {
  const { t, i18n } = useTranslation();
  const current = namedAreaStyle({ kind, style });
  const set = (change: Partial<NamedAreaStyle>) => onChange({ ...current, ...change });
  const display = !current.label
    ? "custom"
    : current.outline !== "none"
      ? "boundary"
      : current.fill === 0
        ? "name"
        : "custom";
  const numberLocale = gisNumberLocale(i18n.language);
  const percent = new Intl.NumberFormat(numberLocale, { style: "percent" });
  const number = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1 });
  return (
    <fieldset
      className="space-y-3 rounded-xl border border-line p-3"
      disabled={disabled}
      data-testid="area-style"
    >
      <legend className="flex items-center gap-2 px-1 text-sm font-bold text-ink">
        <StyleSwatch style={current} />
        {t("admin.areas.style.title")}
      </legend>
      <p className="text-sm text-ink-muted">{t("admin.areas.style.hint")}</p>
      <Field label={t("admin.areas.style.display")}>
        <select
          className={inputClass}
          value={display}
          onChange={(e) => {
            if (e.target.value === "name") {
              set({ fill: 0, outline: "none", label: true });
            } else if (e.target.value === "boundary") {
              set({
                fill: current.fill || 0.15,
                outline: current.outline === "none" ? "solid" : current.outline,
                label: true,
              });
            }
          }}
        >
          <option value="name">{t("admin.areas.style.nameOnly")}</option>
          <option value="boundary">{t("admin.areas.style.boundaryAndName")}</option>
          {display === "custom" && (
            <option value="custom" disabled>
              {t("admin.areas.style.custom")}
            </option>
          )}
        </select>
      </Field>
      <div>
        <span className="mb-1 block text-sm font-bold text-ink-muted">
          {t("admin.areas.style.color")}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((color) => {
            const chosen = current.color.toLowerCase() === color;
            return (
              <button
                key={color}
                type="button"
                onClick={() => set({ color })}
                aria-label={t("admin.areas.style.preset", { color })}
                aria-pressed={chosen}
                className={`size-7 rounded-full border-2 ${chosen ? "border-ink" : "border-surface-elevated"} shadow-sm dark:shadow-none disabled:opacity-50`}
                style={{ background: color }}
              />
            );
          })}
          <input
            type="color"
            value={current.color}
            onChange={(e) => set({ color: e.target.value })}
            aria-label={t("admin.areas.style.color")}
            className="h-7 w-10 cursor-pointer rounded border border-line bg-surface-sunken p-0.5 disabled:opacity-50"
          />
        </div>
      </div>
      <label className="block text-sm font-bold text-ink-muted">
        <span className="mb-1 flex justify-between gap-2">
          <span>{t("admin.areas.style.fill")}</span>
          <span className="tabular-nums">{percent.format(current.fill)}</span>
        </span>
        <input
          type="range"
          min="0"
          max={NAMED_AREA_MAX_FILL * 100}
          step="5"
          value={Math.round(current.fill * 100)}
          onChange={(e) => set({ fill: Number(e.target.value) / 100 })}
          className="w-full accent-primary"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("admin.areas.style.outline")}>
          <select
            className={inputClass}
            value={current.outline}
            onChange={(e) => set({ outline: e.target.value as NamedAreaOutline })}
          >
            {NAMED_AREA_OUTLINES.map((outline) => (
              <option key={outline} value={outline}>
                {t(`admin.areas.style.outlines.${outline}`)}
              </option>
            ))}
          </select>
        </Field>
        <label className="block text-sm font-bold text-ink-muted">
          <span className="mb-1 flex justify-between gap-2">
            <span>{t("admin.areas.style.width")}</span>
            <span className="tabular-nums">{number.format(current.width)}</span>
          </span>
          <input
            type="range"
            min="1"
            max="6"
            step="0.5"
            value={current.width}
            disabled={current.outline === "none"}
            onChange={(e) => set({ width: Number(e.target.value) })}
            className="mt-2 w-full accent-primary disabled:opacity-40"
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          className="accent-primary"
          checked={current.label}
          onChange={(e) => set({ label: e.target.checked })}
        />
        {t("admin.areas.style.label")}
      </label>
      {style ? (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="text-sm font-bold text-link hover:underline disabled:opacity-50"
        >
          {t("admin.areas.style.kindDefault")}
        </button>
      ) : (
        <p className="text-sm text-ink-muted">{t("admin.areas.style.usesKind")}</p>
      )}
    </fieldset>
  );
}
