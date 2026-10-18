import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  featureInputSchema,
  type Geometry,
  type Layer,
  type MapData,
  type MapFeature,
} from "@damascus/shared";
import { localMap as mapApi, localMapError as mapError } from "../lib/local-map";
import MapCanvas, { type MapHandle, type DrawKind } from "./MapCanvas";
import WorkspaceTools from "./WorkspaceTools";
import { requireRegion, measurement, exportGeoJSON, downloadFile } from "./spatial";
import "./workspace.css";

type Draft = {
  id: string;
  version: number;
  layerId: string;
  geometry: Geometry | null;
  properties: MapFeature["properties"];
};
export default function MapWorkspace() {
  const { t } = useTranslation();
  const canvas = useRef<MapHandle>(null);
  const [data, setData] = useState<MapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fields, setFields] = useState("{}");
  const [measuring, setMeasuring] = useState(false);
  const [drawingKind, setDrawingKind] = useState<DrawKind>("Point");
  const [layerForm, setLayerForm] = useState<{
    id: string;
    name: string;
    color: string;
    version: number;
  } | null>(null);
  const dirty = draft !== null || layerForm !== null;
  const canEdit = data?.role === "editor";
  const [activeLayer, setActiveLayer] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await mapApi.load());
    } catch (e) {
      setError(mapError(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const protect = (e: BeforeUnloadEvent) => {
      if (dirty || saving) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", protect);
    return () => {
      window.removeEventListener("beforeunload", protect);
    };
  }, [dirty, saving]);
  const layers = data?.layers ?? [];
  const features = data?.features ?? [];
  const selectedFeature = features.find((f) => f.id === selected);
  const visible = useMemo(
    () => (data?.features ?? []).filter((f) => !hidden.includes(f.layerId)),
    [data, hidden],
  );
  const filtered = features.filter((f) =>
    normalize(
      Object.values(f.properties)
        .map((value) => String(value ?? ""))
        .join(" "),
    ).includes(normalize(query)),
  );
  const busy = saving || loading;
  function normalize(value: string) {
    return value
      .normalize("NFKD")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .toLowerCase();
  }
  function begin(kind: DrawKind, existing?: MapFeature, measure = false) {
    const layerId =
      existing?.layerId ?? (layers.some((l) => l.id === activeLayer) ? activeLayer : layers[0]?.id);
    if (!layerId || !canEdit || dirty || busy) return;
    try {
      canvas.current?.begin(kind, existing);
      setMeasuring(measure);
      setDrawingKind(kind);
      const { name: _name, notes: _notes, ...attributes } = existing?.properties ?? {};
      setFields(JSON.stringify(attributes, null, 2));
      setHidden((ids) => ids.filter((id) => id !== layerId));
      setDraft(
        existing
          ? { ...existing }
          : {
              id: crypto.randomUUID(),
              version: 0,
              layerId,
              geometry: null,
              properties: { name: "", notes: "" },
            },
      );
      setNotice("");
      setError("");
    } catch {
      setError("map_not_ready");
    }
  }
  function cancel() {
    if (saving || (dirty && !window.confirm(t("map.discard")))) return;
    canvas.current?.cancel();
    setDraft(null);
    setLayerForm(null);
    setError("");
  }
  async function saveFeature() {
    if (!draft || !canEdit) return;
    setSaving(true);
    setError("");
    try {
      const geometry = canvas.current?.geometry();
      if (!geometry) throw new Error("finish_drawing");
      await requireRegion(geometry);
      const attributes: unknown = JSON.parse(fields);
      if (!attributes || typeof attributes !== "object" || Array.isArray(attributes))
        throw new Error("invalid_input");
      const input = featureInputSchema.parse({
        layerId: draft.layerId,
        geometry,
        properties: {
          ...attributes,
          name: draft.properties.name ?? "",
          notes: draft.properties.notes ?? "",
        },
        version: draft.version,
      });
      if (!String(draft.properties.name ?? "").trim()) {
        setError("name_required");
        return;
      }
      const saved = await mapApi.saveFeature(draft.id, input);
      setData((current) =>
        current
          ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
          : current,
      );
      canvas.current?.cancel();
      setDraft(null);
      setSelected(saved.id);
      setNotice("saved");
    } catch (e) {
      setError(
        e instanceof Error && e.message === "finish_drawing"
          ? "finish_drawing"
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : e instanceof Error &&
                ["outside_region", "boundary_failed", "invalid_input"].includes(e.message)
              ? e.message
              : e instanceof SyntaxError
                ? "invalid_input"
                : mapError(e),
      );
    } finally {
      setSaving(false);
    }
  }
  async function saveLayer() {
    if (!layerForm || !canEdit) return;
    setSaving(true);
    setError("");
    try {
      const saved = await mapApi.saveLayer(layerForm.id, {
        name: layerForm.name,
        color: layerForm.color,
        version: layerForm.version,
      });
      setData((current) =>
        current
          ? { ...current, layers: [...current.layers.filter((l) => l.id !== saved.id), saved] }
          : current,
      );
      setActiveLayer(saved.id);
      setLayerForm(null);
      setNotice("saved");
    } catch (e) {
      setError(mapError(e));
    } finally {
      setSaving(false);
    }
  }
  function exportFeatures() {
    if (data)
      downloadFile(
        "damascus-rif-map.geojson",
        JSON.stringify(exportGeoJSON(data), null, 2),
        "application/geo+json",
      );
  }
  const name = (f: MapFeature) => String(f.properties.name ?? t("map.unnamed"));
  return (
    <section className="gis-workspace" data-testid="map-workspace">
      <div className="gis-toolbar">
        <div>
          <h1>{t("map.title")}</h1>
          <p>{t("map.subtitle")}</p>
        </div>
        <div className="gis-actions">
          <span className="gis-role">{t(canEdit ? "map.editor" : "map.viewer")}</span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={busy || dirty}
            data-testid="map-refresh"
          >
            {t("map.refresh")}
          </button>
          <button type="button" onClick={exportFeatures} disabled={!data || busy}>
            {t("map.export")}
          </button>
        </div>
      </div>
      <div className="gis-body">
        <aside className="gis-sidebar" aria-label={t("map.tools")}>
          {loading && <p role="status">{t("map.loadingData")}</p>}
          {error && (
            <div className="gis-error" role="alert" data-testid="map-error">
              <p>
                {t(`map.errors.${error}`, { defaultValue: t("map.errors.storage_unavailable") })}
              </p>
              {error === "setup_required" && <p>{t("setup.api")}</p>}
              {error === "access_denied" && (
                <>
                  <p>{t("map.accountId")}</p>
                  <code dir="ltr">{t("tools.localBadge")}</code>
                </>
              )}
              {error === "conflict" && <p>{t("map.conflictHelp")}</p>}
            </div>
          )}
          {notice && (
            <p role="status" className="gis-notice">
              {t(`map.${notice}`)}
            </p>
          )}
          {data?.role === "viewer" && <p>{t("map.readOnly")}</p>}
          {layerForm ? (
            <form
              className="gis-form"
              onSubmit={(e) => {
                e.preventDefault();
                void saveLayer();
              }}
            >
              <h2>{t(layerForm.version ? "map.editLayer" : "map.newLayer")}</h2>
              <label>
                {t("map.name")}
                <input
                  autoFocus
                  required
                  maxLength={100}
                  value={layerForm.name}
                  onChange={(e) => setLayerForm({ ...layerForm, name: e.target.value })}
                  disabled={saving}
                  data-testid="layer-name"
                />
              </label>
              <label>
                {t("map.color")}
                <input
                  type="color"
                  value={layerForm.color}
                  onChange={(e) => setLayerForm({ ...layerForm, color: e.target.value })}
                  disabled={saving}
                />
              </label>
              <div className="gis-actions">
                <button type="submit" disabled={saving} data-testid="layer-save">
                  {t(saving ? "map.saving" : "map.save")}
                </button>
                <button type="button" onClick={cancel} disabled={saving}>
                  {t("map.cancel")}
                </button>
              </div>
            </form>
          ) : draft ? (
            <form
              className="gis-form"
              onSubmit={(e) => {
                e.preventDefault();
                void saveFeature();
              }}
            >
              <h2>
                {t(
                  measuring
                    ? "tools.measure"
                    : draft.version
                      ? "map.editFeature"
                      : "map.newFeature",
                )}
              </h2>
              <p>
                {t(
                  draft.geometry
                    ? "map.adjustShape"
                    : drawingKind === "Freehand"
                      ? "tools.freehandHelp"
                      : ["Rectangle", "Circle"].includes(drawingKind)
                        ? "tools.shapeHelp"
                        : "map.drawHelp",
                )}
              </p>
              {draft.geometry && <Measurements geometry={draft.geometry} />}
              <label>
                {t("map.name")}
                <input
                  required
                  maxLength={100}
                  value={String(draft.properties.name ?? "")}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      properties: { ...draft.properties, name: e.target.value },
                    })
                  }
                  disabled={saving}
                  data-testid="feature-name"
                />
              </label>
              <label>
                {t("map.notes")}
                <textarea
                  maxLength={10000}
                  value={String(draft.properties.notes ?? "")}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      properties: { ...draft.properties, notes: e.target.value },
                    })
                  }
                  disabled={saving}
                />
              </label>
              <label>
                {t("map.layer")}
                <select
                  value={draft.layerId}
                  onChange={(e) => setDraft({ ...draft, layerId: e.target.value })}
                  disabled={saving}
                >
                  {layers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <details>
                <summary>{t("tools.properties")}</summary>
                <label>
                  {t("tools.fieldsHelp")}
                  <textarea
                    dir="ltr"
                    value={fields}
                    maxLength={10000}
                    onChange={(event) => setFields(event.target.value)}
                    disabled={saving}
                  />
                </label>
              </details>
              <div className="gis-actions">
                <button
                  type="submit"
                  disabled={saving || !draft.geometry}
                  data-testid="feature-save"
                >
                  {t(saving ? "map.saving" : "map.save")}
                </button>
                <button type="button" onClick={cancel} disabled={saving}>
                  {t("map.cancel")}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="gis-section-heading">
                <h2>
                  {t("map.layers")} ({layers.length})
                </h2>
                <button
                  type="button"
                  disabled={!canEdit || busy || layers.length >= 100}
                  onClick={() => {
                    setLayerForm({
                      id: crypto.randomUUID(),
                      name: "",
                      color: "#33512e",
                      version: 0,
                    });
                    setNotice("");
                  }}
                  data-testid="new-layer"
                >
                  + {t("map.newLayer")}
                </button>
              </div>
              {!layers.length && data && <p>{t("map.emptyLayers")}</p>}
              <ul className="gis-list">
                {layers.map((l: Layer) => (
                  <li key={l.id}>
                    <label className="gis-layer">
                      <input
                        type="checkbox"
                        checked={!hidden.includes(l.id)}
                        onChange={() =>
                          setHidden((ids) =>
                            ids.includes(l.id) ? ids.filter((id) => id !== l.id) : [...ids, l.id],
                          )
                        }
                      />
                      <span className="gis-swatch" style={{ background: l.color }} />
                      <span>{l.name}</span>
                    </label>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`${t("map.editLayer")}: ${l.name}`}
                        onClick={() => {
                          setLayerForm(l);
                          setNotice("");
                        }}
                      >
                        {t("map.edit")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <label>
                {t("map.drawingLayer")}
                <select
                  value={activeLayer || layers[0]?.id || ""}
                  onChange={(e) => setActiveLayer(e.target.value)}
                  disabled={!canEdit || busy || !layers.length}
                >
                  {layers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="gis-draw-tools">
                {(
                  ["Point", "LineString", "Polygon", "Rectangle", "Circle", "Freehand"] as const
                ).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!canEdit || busy || !ready || !layers.length}
                    onClick={() => begin(kind)}
                    data-testid={`draw-${kind}`}
                  >
                    {t(`map.draw.${kind}`)}
                  </button>
                ))}
                <button
                  disabled={!canEdit || busy || !ready || !layers.length}
                  onClick={() => begin("LineString", undefined, true)}
                >
                  {t("tools.measureDistance")}
                </button>
                <button
                  disabled={!canEdit || busy || !ready || !layers.length}
                  onClick={() => begin("Polygon", undefined, true)}
                >
                  {t("tools.measureArea")}
                </button>
              </div>
              <label>
                {t("map.search")}
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <h2 className="gis-section-heading">
                {t("map.features")} ({features.length})
              </h2>
              {!features.length && data && <p>{t("map.emptyFeatures")}</p>}
              <ul className="gis-list">
                {filtered.map((f) => (
                  <li key={f.id} className={selected === f.id ? "gis-selected" : ""}>
                    <button
                      type="button"
                      onClick={() => {
                        setHidden((ids) => ids.filter((id) => id !== f.layerId));
                        setSelected(f.id);
                      }}
                      data-testid="feature-item"
                    >
                      {name(f)}
                    </button>
                    <span className="gis-feature-kind">{t(`map.kinds.${f.geometry.type}`)}</span>
                  </li>
                ))}
              </ul>
              {selectedFeature && (
                <div className="gis-details">
                  <h2>{name(selectedFeature)}</h2>
                  <Measurements geometry={selectedFeature.geometry} />
                  <dl>
                    {Object.entries(selectedFeature.properties).map(([key, value]) => (
                      <div key={key}>
                        <dt>
                          {key === "name" ? t("map.name") : key === "notes" ? t("map.notes") : key}
                        </dt>
                        <dd>{String(value ?? "")}</dd>
                      </div>
                    ))}
                  </dl>
                  <button
                    type="button"
                    disabled={!canEdit || busy || !ready}
                    onClick={() => begin(selectedFeature.geometry.type, selectedFeature)}
                    data-testid="edit-feature"
                  >
                    {t("map.editFeature")}
                  </button>
                </div>
              )}
            </>
          )}
          {data && (
            <WorkspaceTools
              data={data}
              selected={selectedFeature}
              busy={busy || dirty || !ready}
              canvas={canvas}
              onSelect={setSelected}
              onUpdate={(next) => {
                setData(next);
                setNotice("saved");
                if (!next.features.some((feature) => feature.id === selected)) setSelected(null);
              }}
            />
          )}
          <p className="gis-footnote">{t("map.limits")}</p>
        </aside>
        <MapCanvas
          ref={canvas}
          features={visible}
          layers={layers}
          selected={selected}
          editing={draft?.version ? draft.id : null}
          onSelect={(id) => {
            if (!dirty && !saving) setSelected(id);
          }}
          onCreated={(geometry) => setDraft((d) => (d ? { ...d, geometry } : null))}
          onReady={setReady}
          onError={setError}
        />
      </div>
    </section>
  );
}

function Measurements({ geometry }: { geometry: Geometry }) {
  const { t, i18n } = useTranslation();
  const stats = measurement(geometry);
  const number = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value);
  return (
    <dl className="gis-measurements">
      {geometry.type === "Point" ? (
        <>
          <dt>{t("tools.coordinates")}</dt>
          <dd dir="ltr">{geometry.coordinates.map((n) => n.toFixed(6)).join(", ")}</dd>
        </>
      ) : (
        <>
          <dt>{t(geometry.type === "Polygon" ? "tools.perimeter" : "tools.distance")}</dt>
          <dd>
            {number(stats.length)} {t("tools.meters")}
          </dd>
          {geometry.type === "Polygon" && (
            <>
              <dt>{t("tools.area")}</dt>
              <dd>
                {number(stats.area)} {t("tools.squareMeters")} · {number(stats.area / 1000)}{" "}
                {t("tools.dunum")}
              </dd>
            </>
          )}
        </>
      )}
    </dl>
  );
}
