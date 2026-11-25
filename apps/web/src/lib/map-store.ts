import { createContext, useContext } from "react";
import {
  basemapOverrideInputSchema,
  basemapOverrideSchema,
  featureSchema,
  layerGroupInputSchema,
  layerGroupSchema,
  layerSchema,
  mapSchema,
  type BasemapOverride,
  type BasemapOverrideInput,
  type FeatureInput,
  type Layer,
  type LayerGroup,
  type LayerGroupInput,
  type LayerInput,
  type MapData,
  type MapFeature,
} from "@damascus/shared";
import {
  LocalMapError,
  chunkImportBatch,
  localMap,
  type ImportBatchOptions,
  type ImportBatchPayload,
  type ImportProgressCallback,
} from "./local-map";
import { alignMarotaImport } from "./marota-registration";

export {
  chunkImportBatch,
  IMPORT_CHUNK_MAX_BYTES,
  IMPORT_CHUNK_MAX_FEATURES,
  type ImportBatchFeature,
  type ImportBatchGroup,
  type ImportBatchLayer,
  type ImportBatchOptions,
  type ImportBatchPayload,
  type ImportBatchResult,
  type ImportProgressCallback,
} from "./local-map";

export type Snapshot = Pick<MapData, "layers" | "features">;

/**
 * Where the team map keeps its layers: this browser (sample mode, and the earlier open editor),
 * or the team map shared by all staff through the API (migration 009).
 */
export interface MapStore {
  load(): Promise<MapData>;
  saveGroup(id: string, input: LayerGroupInput): Promise<LayerGroup>;
  deleteGroup(id: string, version: number, cascade?: boolean): Promise<void>;
  saveLayer(id: string, input: LayerInput): Promise<Layer>;
  saveFeature(id: string, input: FeatureInput): Promise<MapFeature>;
  saveOverride(id: string, input: BasemapOverrideInput): Promise<BasemapOverride>;
  deleteOverride(id: string, version: number): Promise<void>;
  replace(data: Snapshot): Promise<MapData>;
  importMapBatch(
    payload: ImportBatchPayload,
    onProgress?: ImportProgressCallback,
    options?: ImportBatchOptions,
  ): Promise<MapData>;
  history(direction: "undo" | "redo"): Promise<MapData>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Shared with the team, rather than kept in this browser. */
  readonly shared: boolean;
}

export const MapStoreContext = createContext<MapStore>(localMap);
export const useMapStore = () => useContext(MapStoreContext);

/** Executes a chunked batch import through any `MapStore` (shared API or local fallback). */
export function importMapBatch(
  store: MapStore,
  payload: ImportBatchPayload,
  onProgress?: ImportProgressCallback,
  options?: ImportBatchOptions,
): Promise<MapData> {
  return store.importMapBatch(payload, onProgress, options);
}

export type Change =
  | { type: "deleteFeature"; id: string; version: number }
  | { type: "deleteLayer"; id: string; version: number }
  | { type: "saveLayer"; id: string; input: LayerInput }
  | { type: "saveFeature"; id: string; input: FeatureInput };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The writes that turn `current` into `next`, in a safe order: shapes that go, then layers and
 * shapes that are new or changed, then layers that go (their remaining shapes go with them). A
 * row missing from `current` is written as version 0, which also brings a deleted one back.
 */
const layerFields = (l: Layer): Omit<LayerInput, "version"> => ({
  name: l.name,
  color: l.color,
  kind: l.kind,
  published: l.published,
  ...(l.groupId !== undefined && { groupId: l.groupId }),
  ...(l.zIndex !== undefined && { zIndex: l.zIndex }),
  ...(l.style !== undefined && { style: l.style }),
  ...(l.crsSource !== undefined && { crsSource: l.crsSource }),
  ...(l.description !== undefined && { description: l.description }),
  ...(l.fieldSchema !== undefined && { fieldSchema: l.fieldSchema }),
  ...(l.metadata !== undefined && { metadata: l.metadata }),
  ...(l.locked !== undefined && { locked: l.locked }),
  ...(l.strictSchema !== undefined && { strictSchema: l.strictSchema }),
  ...(l.minZoom !== undefined && { minZoom: l.minZoom }),
  ...(l.maxZoom !== undefined && { maxZoom: l.maxZoom }),
  ...(l.reviewStatus !== undefined && { reviewStatus: l.reviewStatus }),
  ...(l.reviewNote !== undefined && { reviewNote: l.reviewNote }),
});

const featureFields = (f: MapFeature): Omit<FeatureInput, "version"> => ({
  layerId: f.layerId,
  geometry: f.geometry,
  properties: f.properties,
  ...(f.published !== undefined && { published: f.published }),
  ...(f.style !== undefined && { style: f.style }),
  ...(f.basemapSourceId !== undefined && { basemapSourceId: f.basemapSourceId }),
  ...(f.linkedParcelId !== undefined && { linkedParcelId: f.linkedParcelId }),
});

const layerComparable = (l: Layer) => ({
  name: l.name,
  color: l.color,
  kind: l.kind,
  published: l.published,
  groupId: l.groupId ?? null,
  zIndex: l.zIndex ?? 0,
  style: l.style ?? {},
  crsSource: l.crsSource ?? null,
  description: l.description ?? null,
  fieldSchema: l.fieldSchema ?? [],
  metadata: l.metadata ?? {},
  locked: l.locked ?? false,
  strictSchema: l.strictSchema ?? false,
  minZoom: l.minZoom ?? null,
  maxZoom: l.maxZoom ?? null,
  reviewStatus: l.reviewStatus ?? "draft",
  reviewNote: l.reviewNote ?? null,
});

const featureComparable = (f: MapFeature, fallbackPublished?: boolean) => ({
  layerId: f.layerId,
  geometry: f.geometry,
  properties: f.properties,
  published: f.published ?? fallbackPublished,
  style: f.style ?? null,
  basemapSourceId: f.basemapSourceId ?? null,
  linkedParcelId: f.linkedParcelId ?? null,
});

export function planChanges(current: Snapshot, next: Snapshot): Change[] {
  const layers = new Map(current.layers.map((l) => [l.id, l]));
  const features = new Map(current.features.map((f) => [f.id, f]));
  const kept = new Set(next.layers.map((l) => l.id));
  const wanted = new Set(next.features.map((f) => f.id));
  const changes: Change[] = [];
  for (const f of current.features)
    if (!wanted.has(f.id) && kept.has(f.layerId))
      changes.push({ type: "deleteFeature", id: f.id, version: f.version });
  for (const l of next.layers) {
    const old = layers.get(l.id);
    if (!old || !same(layerComparable(l), layerComparable(old)))
      changes.push({
        type: "saveLayer",
        id: l.id,
        input: { ...layerFields(l), version: old?.version ?? 0 },
      });
  }
  for (const f of next.features) {
    const old = features.get(f.id);
    if (!old || !same(featureComparable(f, old.published), featureComparable(old, old.published)))
      changes.push({
        type: "saveFeature",
        id: f.id,
        input: { ...featureFields(f), version: old?.version ?? 0 },
      });
  }
  for (const l of current.layers)
    if (!kept.has(l.id)) changes.push({ type: "deleteLayer", id: l.id, version: l.version });
  return changes;
}

/** API error codes the map shows as they are; any other is "storage_unavailable". */
const SHOWN_ERRORS = new Set([
  "access_denied",
  "read_only",
  "conflict",
  "invalid_input",
  "payload_too_large",
  "setup_required",
]);

/** The shared team map, through the API at `base` (`/api/v1`). */
export function createSharedMap(
  base: string,
  getToken: () => string | null | Promise<string | null>,
): MapStore {
  let data: MapData | null = null;
  const past: Snapshot[] = [];
  const future: Snapshot[] = [];

  async function request(path: string, init: RequestInit = {}): Promise<unknown> {
    const token = await getToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body) headers.set("Content-Type", "application/json");
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, { ...init, headers, cache: "no-store" });
    } catch {
      throw new LocalMapError("connection_failed");
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      const code = typeof body?.error === "string" ? body.error : "";
      throw new LocalMapError(SHOWN_ERRORS.has(code) ? code : "storage_unavailable");
    }
    return res.status === 204 ? null : res.json();
  }

  const snapshot = (): Snapshot => ({ layers: data?.layers ?? [], features: data?.features ?? [] });
  const remember = (before: Snapshot) => {
    past.push(before);
    if (past.length > 20) past.shift();
    future.length = 0;
  };

  async function load() {
    const loaded = mapSchema.parse(await request("/manage/map"));
    data = { ...loaded, features: loaded.features.map(alignMarotaImport) };
    return data;
  }
  const putGroup = async (id: string, input: LayerGroupInput) => {
    const clean = layerGroupInputSchema.parse(input);
    return layerGroupSchema.parse(
      await request(`/manage/map/groups/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(clean),
      }),
    );
  };
  const putLayer = async (id: string, input: LayerInput) =>
    layerSchema.parse(
      await request(`/manage/map/layers/${id}`, { method: "PUT", body: JSON.stringify(input) }),
    );
  const putFeature = async (id: string, input: FeatureInput) =>
    featureSchema.parse(
      await request(`/manage/map/features/${id}`, {
        method: "PUT",
        body: JSON.stringify(alignMarotaImport(input)),
      }),
    );
  const putOverride = async (id: string, input: BasemapOverrideInput) => {
    const clean = basemapOverrideInputSchema.parse(input);
    return basemapOverrideSchema.parse(
      await request(`/manage/map/overrides/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(clean),
      }),
    );
  };

  /** Writes `next` over what the server last sent, then reads the result back. */
  async function apply(next: Snapshot) {
    const current = data ?? (await load());
    try {
      for (const change of planChanges(current, {
        ...next,
        features: next.features.map(alignMarotaImport),
      })) {
        if (change.type === "saveLayer") await putLayer(change.id, change.input);
        else if (change.type === "saveFeature") await putFeature(change.id, change.input);
        else
          await request(
            `/manage/map/${change.type === "deleteLayer" ? "layers" : "features"}/${change.id}?version=${change.version}`,
            { method: "DELETE" },
          );
      }
    } finally {
      // Half a change, or a teammate's edit in between: show what the server now holds.
      await load().catch(() => undefined);
    }
    return data!;
  }

  return {
    shared: true,
    load,
    async saveGroup(id, input) {
      const saved = await putGroup(id, input);
      if (data) {
        data = {
          ...data,
          groups: [...(data.groups ?? []).filter((g) => g.id !== id), saved].sort(
            (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
          ),
        };
      }
      return saved;
    },
    async deleteGroup(id, version, cascade = false) {
      const qs = new URLSearchParams({ version: String(version) });
      if (cascade) qs.set("cascade", "1");
      await request(`/manage/map/groups/${encodeURIComponent(id)}?${qs.toString()}`, {
        method: "DELETE",
      });
      if (data) {
        if (cascade) {
          const dropIds = new Set(data.layers.filter((l) => l.groupId === id).map((l) => l.id));
          data = {
            ...data,
            groups: (data.groups ?? []).filter((g) => g.id !== id),
            layers: data.layers.filter((l) => !dropIds.has(l.id)),
            features: data.features.filter((f) => !dropIds.has(f.layerId)),
          };
        } else {
          data = {
            ...data,
            groups: (data.groups ?? []).filter((g) => g.id !== id),
            layers: data.layers.map((l) =>
              l.groupId === id ? { ...l, groupId: null, version: l.version + 1 } : l,
            ),
          };
        }
      }
    },
    async saveLayer(id, input) {
      const before = snapshot();
      const saved = await putLayer(id, input);
      if (data) data = { ...data, layers: [...data.layers.filter((l) => l.id !== id), saved] };
      remember(before);
      return saved;
    },
    async saveFeature(id, input) {
      const before = snapshot();
      const saved = await putFeature(id, input);
      if (data) data = { ...data, features: [...data.features.filter((f) => f.id !== id), saved] };
      remember(before);
      return saved;
    },
    async saveOverride(id, input) {
      const saved = await putOverride(id, input);
      if (data) {
        data = {
          ...data,
          overrides: [...(data.overrides ?? []).filter((o) => o.id !== id), saved],
        };
      }
      return saved;
    },
    async deleteOverride(id, version) {
      await request(
        `/manage/map/overrides/${encodeURIComponent(id)}?version=${encodeURIComponent(String(version))}`,
        { method: "DELETE" },
      );
      if (data) {
        data = {
          ...data,
          overrides: (data.overrides ?? []).filter((o) => o.id !== id),
        };
      }
    },
    async replace(next) {
      const before = snapshot();
      const result = await apply(next);
      remember(before);
      return result;
    },
    async importMapBatch(payload, onProgress, options) {
      const chunks = chunkImportBatch(payload, options);
      const total = payload.features.length;
      onProgress?.(0, total);
      if (chunks.length === 0) return data ?? load();

      let done = 0;
      let importError: unknown = null;
      try {
        for (const chunk of chunks) {
          await request("/manage/map/import", {
            method: "POST",
            body: JSON.stringify(chunk),
          });
          done += chunk.features.length;
          onProgress?.(done, total);
        }
      } catch (err) {
        importError = err;
      }

      if (importError) {
        await load().catch(() => undefined);
        throw importError;
      }
      return load();
    },
    async history(direction) {
      const from = direction === "undo" ? past : future;
      const to = direction === "undo" ? future : past;
      const target = from.at(-1);
      if (!target) return data ?? load();
      const before = snapshot();
      const result = await apply(target);
      from.pop();
      to.push(before);
      return result;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
  };
}
