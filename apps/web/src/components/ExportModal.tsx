import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Compass,
  Download,
  FileCode2,
  FileSpreadsheet,
  Folder,
  Globe2,
  Layers,
  Map as MapIcon,
  X,
} from "lucide-react";
import type { Layer, LayerGroup, MapFeature } from "@damascus/shared";
import { formatGisNumber } from "@damascus/ui";
import { layerName } from "../lib/names";
import { downloadFile } from "../map/spatial";
import {
  exportCsv,
  exportDxf,
  exportGeoJson,
  exportKml,
} from "../map/importers/exporters";
import type { ExportDxfOptions, ExportFeatureInput } from "../map/importers/types";

export type ExportFormat = "geojson" | "dxf" | "kml" | "csv";
export type ExportDxfCrs = ExportDxfOptions["crs"];

export type ExportScope =
  | { kind: "visible" }
  | { kind: "layer"; layerId: string }
  | { kind: "folder"; groupId: string };

export interface ExportModalProps {
  open: boolean;
  groups: LayerGroup[];
  layers: Layer[];
  features: MapFeature[];
  hiddenLayers: string[];
  activeLayerId: string;
  initialScope?: ExportScope;
  initialFormat?: ExportFormat;
  onClose: () => void;
  onExported?: (summary: { format: ExportFormat; count: number; fileName: string }) => void;
}

const DXF_CRS_OPTIONS: readonly ExportDxfCrs[] = ["EPSG:32637", "EPSG:22770", "EPSG:22780"];

function sanitizeFileStem(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "damascus-gis";
}

/**
 * Selects features matching the chosen export scope (`visible`, `layer`, or `folder`)
 * and maps them into `ExportFeatureInput[]` for `exporters.ts`.
 */
export function selectFeaturesForExport(
  scope: ExportScope,
  groups: readonly LayerGroup[],
  layers: readonly Layer[],
  features: readonly MapFeature[],
  hiddenLayers: readonly string[],
  resolveLayerLabel: (name: string) => string = (n) => n,
): {
  items: ExportFeatureInput[];
  layerCount: number;
  scopeName: string;
  defaultStem: string;
} {
  const hiddenSet = new Set(hiddenLayers);
  const layerById = new Map(layers.map((l) => [l.id, l]));

  let targetLayerIds: Set<string>;
  let scopeName: string;

  if (scope.kind === "layer") {
    const target = layerById.get(scope.layerId);
    targetLayerIds = target ? new Set([target.id]) : new Set();
    scopeName = target ? resolveLayerLabel(target.name) : "damascus-gis";
  } else if (scope.kind === "folder") {
    const group = groups.find((g) => g.id === scope.groupId);
    const childIds = layers.filter((l) => l.groupId === scope.groupId).map((l) => l.id);
    targetLayerIds = new Set(childIds);
    scopeName = group?.name || "damascus-gis";
  } else {
    targetLayerIds = new Set(layers.filter((l) => !hiddenSet.has(l.id)).map((l) => l.id));
    scopeName = "damascus-gis";
  }

  const items: ExportFeatureInput[] = [];
  for (const feature of features) {
    if (!targetLayerIds.has(feature.layerId)) continue;
    const layer = layerById.get(feature.layerId);
    const resolvedLayerName = layer ? resolveLayerLabel(layer.name) : undefined;
    items.push({
      id: feature.id,
      geometry: feature.geometry,
      properties: feature.properties,
      sourceLayer: resolvedLayerName,
    });
  }

  return {
    items,
    layerCount: targetLayerIds.size,
    scopeName,
    defaultStem: sanitizeFileStem(scopeName),
  };
}

/** Serializes `ExportFeatureInput[]` into the requested format string + filename + MIME type. */
export function buildExportOutput(
  items: readonly ExportFeatureInput[],
  format: ExportFormat,
  options: {
    fileStem: string;
    documentName: string;
    dxfCrs: ExportDxfCrs;
  },
): { content: string; fileName: string; mimeType: string } {
  const stem = sanitizeFileStem(options.fileStem);
  switch (format) {
    case "geojson":
      return {
        content: exportGeoJson(items, options.documentName),
        fileName: `${stem}.geojson`,
        mimeType: "application/geo+json;charset=utf-8",
      };
    case "dxf":
      return {
        content: exportDxf(items, { crs: options.dxfCrs, layerName: options.documentName }),
        fileName: `${stem}.dxf`,
        mimeType: "application/dxf;charset=utf-8",
      };
    case "kml":
      return {
        content: exportKml(items, options.documentName),
        fileName: `${stem}.kml`,
        mimeType: "application/vnd.google-earth.kml+xml;charset=utf-8",
      };
    case "csv":
      return {
        content: exportCsv(items),
        fileName: `${stem}.csv`,
        mimeType: "text/csv;charset=utf-8",
      };
  }
}

export default function ExportModal({
  open,
  groups,
  layers,
  features,
  hiddenLayers,
  activeLayerId,
  initialScope,
  initialFormat = "geojson",
  onClose,
  onExported,
}: ExportModalProps) {
  const { t, i18n } = useTranslation();

  const [scopeKind, setScopeKind] = useState<ExportScope["kind"]>(initialScope?.kind ?? "visible");
  const [selectedLayerId, setSelectedLayerId] = useState<string>(() =>
    initialScope?.kind === "layer"
      ? initialScope.layerId
      : activeLayerId || layers[0]?.id || "",
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string>(() =>
    initialScope?.kind === "folder" ? initialScope.groupId : groups[0]?.id || "",
  );
  const [format, setFormat] = useState<ExportFormat>(initialFormat);
  const [dxfCrs, setDxfCrs] = useState<ExportDxfCrs>("EPSG:32637");

  const activeScope: ExportScope = useMemo(() => {
    if (scopeKind === "layer") return { kind: "layer", layerId: selectedLayerId };
    if (scopeKind === "folder" && selectedGroupId) {
      return { kind: "folder", groupId: selectedGroupId };
    }
    return { kind: "visible" };
  }, [scopeKind, selectedLayerId, selectedGroupId]);

  const selection = useMemo(
    () =>
      selectFeaturesForExport(
        activeScope,
        groups,
        layers,
        features,
        hiddenLayers,
        (name) => layerName(name, t),
      ),
    [activeScope, groups, layers, features, hiddenLayers, t],
  );

  if (!open) return null;

  const previewFileName = `${selection.defaultStem}.${format === "geojson" ? "geojson" : format}`;

  const dxfCrsLabel = (crs: ExportDxfCrs) => {
    switch (crs) {
      case "EPSG:32637":
        return t("masterImport.crs.epsg32637");
      case "EPSG:22770":
        return t("masterImport.crs.epsg22770");
      case "EPSG:22780":
        return t("masterImport.crs.epsg22780");
    }
  };

  function handleDownload() {
    if (selection.items.length === 0) return;
    const output = buildExportOutput(selection.items, format, {
      fileStem: selection.defaultStem,
      documentName: selection.scopeName,
      dxfCrs,
    });
    downloadFile(output.fileName, output.content, output.mimeType);
    onExported?.({
      format,
      count: selection.items.length,
      fileName: output.fileName,
    });
    onClose();
  }

  const formatOptions: Array<{
    id: ExportFormat;
    title: string;
    desc: string;
    icon: typeof FileCode2;
  }> = [
    {
      id: "geojson",
      title: t("exportModal.formats.geojson"),
      desc: t("exportModal.formats.geojsonDesc"),
      icon: FileCode2,
    },
    {
      id: "dxf",
      title: t("exportModal.formats.dxf"),
      desc: t("exportModal.formats.dxfDesc"),
      icon: MapIcon,
    },
    {
      id: "kml",
      title: t("exportModal.formats.kml"),
      desc: t("exportModal.formats.kmlDesc"),
      icon: Globe2,
    },
    {
      id: "csv",
      title: t("exportModal.formats.csv"),
      desc: t("exportModal.formats.csvDesc"),
      icon: FileSpreadsheet,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("exportModal.title")}
      data-testid="export-modal"
      className="gis-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="solid-panel flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[4px] border border-line-strong bg-surface-raised shadow-md dark:shadow-none">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[2px] bg-primary-subtle text-primary">
              <Download className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-ink">{t("exportModal.title")}</h2>
              <p className="mt-0.5 text-sm text-ink-muted">{t("exportModal.subtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            data-testid="export-modal-close"
            onClick={onClose}
            aria-label={t("admin.close")}
            className="flex size-8 shrink-0 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Scope selector */}
          <div className="space-y-2.5">
            <span className="block text-sm font-bold text-ink">
              {t("exportModal.scopeLabel")}
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                data-testid="export-scope-visible"
                onClick={() => setScopeKind("visible")}
                className={`flex items-center justify-center gap-1.5 rounded-[4px] border px-3 py-2 text-sm font-bold transition-colors ${
                  scopeKind === "visible"
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-line-strong bg-surface-elevated text-ink-muted hover:text-ink"
                }`}
              >
                <Layers className="size-4 shrink-0" aria-hidden="true" />
                <span>{t("exportModal.scopes.visible")}</span>
              </button>

              <button
                type="button"
                data-testid="export-scope-layer"
                disabled={layers.length === 0}
                onClick={() => {
                  setScopeKind("layer");
                  if (!selectedLayerId && layers[0]) setSelectedLayerId(layers[0].id);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-[4px] border px-3 py-2 text-sm font-bold transition-colors disabled:opacity-40 ${
                  scopeKind === "layer"
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-line-strong bg-surface-elevated text-ink-muted hover:text-ink"
                }`}
              >
                <MapIcon className="size-4 shrink-0" aria-hidden="true" />
                <span>{t("exportModal.scopes.layer")}</span>
              </button>

              <button
                type="button"
                data-testid="export-scope-folder"
                disabled={groups.length === 0}
                onClick={() => {
                  setScopeKind("folder");
                  if (!selectedGroupId && groups[0]) setSelectedGroupId(groups[0].id);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-[4px] border px-3 py-2 text-sm font-bold transition-colors disabled:opacity-40 ${
                  scopeKind === "folder"
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-line-strong bg-surface-elevated text-ink-muted hover:text-ink"
                }`}
              >
                <Folder className="size-4 shrink-0" aria-hidden="true" />
                <span>{t("exportModal.scopes.folder")}</span>
              </button>
            </div>

            {scopeKind === "layer" && layers.length > 0 && (
              <select
                data-testid="export-layer-select"
                aria-label={t("exportModal.selectLayer")}
                value={selectedLayerId}
                onChange={(e) => setSelectedLayerId(e.target.value)}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2.5 text-base font-medium text-ink focus:border-primary focus:outline-none"
              >
                {layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {layerName(l.name, t)}
                  </option>
                ))}
              </select>
            )}

            {scopeKind === "folder" && groups.length > 0 && (
              <select
                data-testid="export-folder-select"
                aria-label={t("exportModal.selectFolder")}
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2.5 text-base font-medium text-ink focus:border-primary focus:outline-none"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Format selector */}
          <div className="space-y-2.5">
            <span className="block text-sm font-bold text-ink">
              {t("exportModal.formatLabel")}
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {formatOptions.map((opt) => {
                const Icon = opt.icon;
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`export-format-${opt.id}`}
                    onClick={() => setFormat(opt.id)}
                    className={`flex items-start gap-2.5 rounded-[4px] border p-3 text-start transition-colors ${
                      active
                        ? "border-primary bg-primary-subtle"
                        : "border-line-strong bg-surface-elevated hover:bg-surface"
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 size-5 shrink-0 ${active ? "text-primary" : "text-ink-muted"}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-ink">{opt.title}</span>
                      <span className="block text-sm text-ink-muted">{opt.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* DXF Syrian Metric CRS Selector */}
          {format === "dxf" && (
            <div
              data-testid="export-dxf-crs-box"
              className="rounded-[4px] border border-line-strong bg-surface-elevated p-3.5 space-y-2"
            >
              <label className="block space-y-1.5">
                <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <Compass className="size-4 text-primary" aria-hidden="true" />
                  <span>{t("exportModal.dxfCrsLabel")}</span>
                </span>
                <select
                  data-testid="export-dxf-crs-select"
                  value={dxfCrs}
                  onChange={(e) => setDxfCrs(e.target.value as ExportDxfCrs)}
                  className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none"
                >
                  {DXF_CRS_OPTIONS.map((crs) => (
                    <option key={crs} value={crs}>
                      {dxfCrsLabel(crs)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* Feature Count Preview */}
          <div
            data-testid="export-preview-summary"
            className="rounded-[4px] border border-line bg-surface p-3.5 space-y-1.5"
          >
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-muted">{t("exportModal.featureCountLabel")}</span>
              <span
                data-testid="export-feature-count"
                className="font-mono text-base font-bold text-primary tabular-nums"
              >
                {formatGisNumber(selection.items.length, i18n.language)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-muted">{t("exportModal.layerCountLabel")}</span>
              <span className="font-mono text-sm font-bold text-ink tabular-nums">
                {formatGisNumber(selection.layerCount, i18n.language)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="text-ink-muted shrink-0">{t("exportModal.fileNameLabel")}</span>
              <span dir="ltr" className="truncate font-mono text-sm font-bold text-ink">
                {previewFileName}
              </span>
            </div>
          </div>

          {selection.items.length === 0 && (
            <div
              data-testid="export-empty-warning"
              className="flex items-start gap-2 rounded-[4px] border border-warn/40 bg-warn-subtle p-3 text-sm text-warn"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>{t("exportModal.emptyWarning")}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[4px] border border-line-strong bg-surface-elevated px-4 py-2 text-[15px] font-bold text-ink hover:bg-surface"
          >
            {t("map.cancel")}
          </button>
          <button
            type="button"
            data-testid="export-download-btn"
            disabled={selection.items.length === 0}
            onClick={handleDownload}
            className="inline-flex items-center justify-center gap-2 rounded-[4px] bg-primary px-5 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
          >
            <Download className="size-4" aria-hidden="true" />
            <span>{t("exportModal.downloadButton")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
