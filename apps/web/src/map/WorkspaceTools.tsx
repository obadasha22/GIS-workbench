import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import buffer from "@turf/buffer";
import { featureInputSchema, type MapData, type MapFeature } from "@damascus/shared";
import { localMap } from "../lib/local-map";
import { downloadFile, exportGeoJSON, parseImport, requireSyria } from "./spatial";
import type { MapHandle } from "./MapCanvas";

export default function WorkspaceTools({
  data,
  selected,
  busy,
  canvas,
  onUpdate,
  onSelect,
}: {
  data: MapData;
  selected?: MapFeature;
  busy: boolean;
  canvas: React.RefObject<MapHandle | null>;
  onUpdate(data: MapData): void;
  onSelect(id: string): void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: MapData; base: string } | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [radius, setRadius] = useState(100);
  const [table, setTable] = useState(false);
  const [page, setPage] = useState(0);
  const [coordinates, setCoordinates] = useState("36.298, 33.5138");
  const disabled = busy || working;
  async function perform(action: () => Promise<MapData>) {
    setWorking(true);
    setError("");
    try {
      onUpdate(await action());
    } catch (error) {
      setError(
        error instanceof Error && error.name !== "ZodError" && error.name !== "SyntaxError"
          ? error.message
          : "invalid_backup",
      );
    } finally {
      setWorking(false);
    }
  }
  async function duplicate(withBuffer: boolean) {
    if (!selected) return;
    await perform(async () => {
      const result = withBuffer
        ? buffer(selected.geometry, radius, { units: "meters", steps: 16 })
        : undefined;
      const geometry = result?.geometry ?? selected.geometry;
      if (withBuffer && (!result || geometry.type !== "Polygon"))
        throw new Error("invalid_geometry");
      const clean = featureInputSchema.parse({
        layerId: selected.layerId,
        geometry,
        version: 0,
        properties: {
          ...selected.properties,
          name: `${String(selected.properties.name ?? t("map.unnamed")).slice(0, 70)} · ${t(withBuffer ? "tools.buffer" : "tools.copy")}`,
        },
      });
      await requireSyria(clean.geometry);
      const id = crypto.randomUUID();
      await localMap.saveFeature(id, clean);
      onSelect(id);
      return localMap.load();
    });
  }
  const pageCount = Math.max(1, Math.ceil(data.features.length / 50));
  const safePage = Math.min(page, pageCount - 1);
  return (
    <div className="gis-extra-tools">
      <h2 className="gis-section-heading">{t("tools.workspace")}</h2>
      <div className="gis-actions">
        <button
          disabled={disabled || !localMap.canUndo}
          onClick={() => void perform(() => localMap.history("undo"))}
        >
          {t("tools.undo")}
        </button>
        <button
          disabled={disabled || !localMap.canRedo}
          onClick={() => void perform(() => localMap.history("redo"))}
        >
          {t("tools.redo")}
        </button>
        <button disabled={disabled} onClick={() => canvas.current?.home()}>
          {t("tools.home")}
        </button>
        <button
          disabled={disabled || !data.features.length}
          onClick={() => canvas.current?.fitFeatures()}
        >
          {t("tools.fit")}
        </button>
        <button disabled={disabled} onClick={() => input.current?.click()}>
          {t("tools.import")}
        </button>
        <button
          disabled={disabled}
          onClick={() =>
            downloadFile(
              "syria-workspace.geojson",
              JSON.stringify(exportGeoJSON(data), null, 2),
              "application/geo+json",
            )
          }
        >
          {t("map.export")}
        </button>
        <button disabled={disabled} onClick={() => setTable(!table)} aria-expanded={table}>
          {t("tools.table")}
        </button>
        <button disabled={disabled} onClick={() => window.print()}>
          {t("tools.print")}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".json,.geojson,application/geo+json,application/json"
        className="gis-file"
        aria-label={t("tools.import")}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setWorking(true);
          setError("");
          setPending(null);
          try {
            if (file.size > 2_000_000) throw new Error("payload_too_large");
            setPending({
              data: await parseImport(await file.text(), data, t("tools.imported")),
              base: JSON.stringify(data),
            });
          } catch (error) {
            setError(
              error instanceof Error &&
                ["outside_syria", "payload_too_large", "map_limit", "boundary_failed"].includes(
                  error.message,
                )
                ? error.message
                : "invalid_backup",
            );
          } finally {
            setWorking(false);
          }
        }}
      />
      {pending && (
        <div className="gis-import-preview" role="status">
          <p>
            {t("tools.importPreview", {
              count: pending.data.features.length - JSON.parse(pending.base).features.length,
            })}
          </p>
          <button
            disabled={disabled}
            onClick={() =>
              void perform(async () => {
                if (JSON.stringify(data) !== pending.base) throw new Error("conflict");
                const result = await localMap.replace(pending.data);
                setPending(null);
                return result;
              })
            }
          >
            {t("tools.confirmImport")}
          </button>
          <button onClick={() => setPending(null)}>{t("map.cancel")}</button>
        </div>
      )}
      <label>
        {t("tools.basemap")}
        <select
          disabled={disabled}
          onChange={(event) =>
            canvas.current?.basemap(event.target.value === "raster" ? "raster" : "vector")
          }
          defaultValue="vector"
        >
          <option value="vector">{t("tools.vector")}</option>
          <option value="raster">{t("tools.osm")}</option>
        </select>
      </label>
      <label className="gis-layer">
        <input
          type="checkbox"
          defaultChecked
          onChange={(event) => canvas.current?.boundaries(event.target.checked)}
        />
        {t("tools.boundaries")}
      </label>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setError("");
          try {
            const point = coordinates.split(",").map(Number);
            if (point.length !== 2 || point.some((value) => !Number.isFinite(value)))
              throw new Error("invalid_input");
            const geometry = featureInputSchema.shape.geometry.parse({
              type: "Point",
              coordinates: point,
            });
            await requireSyria(geometry);
            if (geometry.type === "Point") canvas.current?.goTo(geometry.coordinates);
          } catch (error) {
            setError(
              error instanceof Error && error.message === "outside_syria"
                ? "outside_syria"
                : "invalid_input",
            );
          }
        }}
      >
        <label>
          {t("tools.coordinates")}
          <input
            value={coordinates}
            onChange={(event) => setCoordinates(event.target.value)}
            dir="ltr"
            maxLength={60}
          />
        </label>
        <button disabled={disabled} type="submit">
          {t("tools.go")}
        </button>
      </form>
      {selected && (
        <>
          <h2 className="gis-section-heading">{t("tools.selected")}</h2>
          <div className="gis-actions">
            <button disabled={disabled} onClick={() => void duplicate(false)}>
              {t("tools.duplicate")}
            </button>
            <button
              disabled={disabled}
              onClick={() => {
                if (window.confirm(t("tools.removeConfirm")))
                  void perform(() =>
                    localMap.replace({
                      ...data,
                      features: data.features.filter((f) => f.id !== selected.id),
                    }),
                  );
              }}
            >
              {t("tools.remove")}
            </button>
          </div>
          <label>
            {t("tools.bufferMeters")}
            <input
              type="number"
              min={1}
              max={50000}
              value={radius}
              onChange={(event) => setRadius(Number(event.target.value))}
            />
          </label>
          <button
            disabled={disabled || !Number.isFinite(radius) || radius < 1 || radius > 50000}
            onClick={() => void duplicate(true)}
          >
            {t("tools.buffer")}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="gis-error">
          {t(`map.errors.${error}`, { defaultValue: t("map.errors.invalid_input") })}
        </p>
      )}
      {table && (
        <div className="gis-table-panel">
          <h2>{t("tools.table")}</h2>
          <div className="gis-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("map.name")}</th>
                  <th>{t("map.layer")}</th>
                  <th>{t("tools.properties")}</th>
                </tr>
              </thead>
              <tbody>
                {data.features.slice(safePage * 50, safePage * 50 + 50).map((feature) => (
                  <tr key={feature.id}>
                    <td>
                      <button disabled={disabled} onClick={() => onSelect(feature.id)}>
                        {String(feature.properties.name ?? t("map.unnamed"))}
                      </button>
                    </td>
                    <td>{data.layers.find((l) => l.id === feature.layerId)?.name}</td>
                    <td>
                      <pre>{JSON.stringify(feature.properties, null, 2)}</pre>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="gis-actions">
            <button disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
              {t("tools.previous")}
            </button>
            <span>
              {safePage + 1} / {pageCount}
            </span>
            <button disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
              {t("tools.next")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
