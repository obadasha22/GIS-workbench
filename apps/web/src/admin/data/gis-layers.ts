import {
  apiErrorSchema,
  basemapOverrideInputSchema,
  basemapOverrideSchema,
  batchFeatureMutationSchema,
  duplicateLayerInputSchema,
  featureInputSchema,
  featureSchema,
  featuresPageSchema,
  gisHistoryEntrySchema,
  layerCatalogSchema,
  layerGroupInputSchema,
  layerGroupSchema,
  layerInputSchema,
  layerSchema,
  GIS_HISTORY_ENTITY_TYPES,
  type BasemapOverride,
  type BasemapOverrideInput,
  type BatchFeatureMutation,
  type DuplicateLayerInput,
  type FeatureInput,
  type FeaturesPage,
  type GisHistoryEntityType,
  type GisHistoryEntry,
  type Layer,
  type LayerCatalog,
  type LayerCatalogItem,
  type LayerGroup,
  type LayerGroupInput,
  type LayerInput,
  type MapFeature,
} from "@damascus/shared";
import { API_BASE, API_MODE, authToken } from "../../lib/auth";
import {
  chunkImportBatch,
  localMap,
  LocalMapError,
  type ImportBatchOptions,
  type ImportBatchPayload,
  type ImportBatchResult,
  type ImportProgressCallback,
} from "../../lib/local-map";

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
} from "../../lib/local-map";

export class GisLayersError extends Error {
  constructor(
    public readonly code: string,
    public readonly status?: number,
  ) {
    super(code);
    this.name = "GisLayersError";
  }
}

export interface ListFeaturesParams {
  layerId?: string;
  groupId?: string;
  bbox?: [number, number, number, number];
  q?: string;
  sort?: "id" | "updated_at" | "name";
  dir?: "asc" | "desc";
  limit?: number;
  cursor?: string;
}

export interface ListHistoryParams {
  entityType?: GisHistoryEntityType;
  entityId?: string;
  limit?: number;
}

export interface DuplicateLayerResponse {
  layer: Layer;
  featuresCopied: number;
}

export interface BatchMutateResponse {
  updated: number;
  ids: string[];
}

export interface RestoreHistoryResponse {
  entityType: GisHistoryEntityType;
  record: Record<string, unknown>;
}

export interface GisLayersApi {
  readonly live: boolean;
  getCatalog(): Promise<LayerCatalog>;
  listFeatures(params?: ListFeaturesParams): Promise<FeaturesPage>;
  saveGroup(id: string, input: LayerGroupInput): Promise<LayerGroup>;
  deleteGroup(id: string, version: number, cascade?: boolean): Promise<void>;
  saveLayer(id: string, input: LayerInput): Promise<Layer>;
  deleteLayer(id: string, version: number): Promise<void>;
  duplicateLayer(id: string, input?: DuplicateLayerInput): Promise<DuplicateLayerResponse>;
  saveFeature(id: string, input: FeatureInput): Promise<MapFeature>;
  deleteFeature(id: string, version: number): Promise<void>;
  batchMutateFeatures(mutation: BatchFeatureMutation): Promise<BatchMutateResponse>;
  importMapBatch(
    payload: ImportBatchPayload,
    onProgress?: ImportProgressCallback,
    options?: ImportBatchOptions,
  ): Promise<ImportBatchResult>;
  listOverrides(): Promise<BasemapOverride[]>;
  saveOverride(id: string, input: BasemapOverrideInput): Promise<BasemapOverride>;
  deleteOverride(id: string, version: number): Promise<void>;
  getHistory(params?: ListHistoryParams): Promise<GisHistoryEntry[]>;
  restoreHistory(historyId: number): Promise<RestoreHistoryResponse>;
}

function parseDuplicateResponse(raw: unknown): DuplicateLayerResponse {
  if (!raw || typeof raw !== "object") throw new GisLayersError("storage_unavailable");
  const obj = raw as { layer?: unknown; featuresCopied?: unknown };
  const layer = layerSchema.parse(obj.layer);
  const featuresCopied =
    typeof obj.featuresCopied === "number" && Number.isInteger(obj.featuresCopied)
      ? obj.featuresCopied
      : 0;
  return { layer, featuresCopied };
}

function parseBatchResponse(raw: unknown): BatchMutateResponse {
  if (!raw || typeof raw !== "object") throw new GisLayersError("storage_unavailable");
  const obj = raw as { updated?: unknown; ids?: unknown };
  const ids = Array.isArray(obj.ids)
    ? obj.ids.filter((x): x is string => typeof x === "string")
    : [];
  const updated = typeof obj.updated === "number" ? obj.updated : ids.length;
  return { updated, ids };
}

function parseHistoryResponse(raw: unknown): GisHistoryEntry[] {
  if (!raw || typeof raw !== "object") throw new GisLayersError("storage_unavailable");
  const obj = raw as { entries?: unknown };
  return gisHistoryEntrySchema.array().parse(obj.entries ?? []);
}

function parseRestoreResponse(raw: unknown): RestoreHistoryResponse {
  if (!raw || typeof raw !== "object") throw new GisLayersError("storage_unavailable");
  const obj = raw as { entityType?: unknown; record?: unknown };
  if (
    typeof obj.entityType !== "string" ||
    !(GIS_HISTORY_ENTITY_TYPES as readonly string[]).includes(obj.entityType) ||
    !obj.record ||
    typeof obj.record !== "object" ||
    Array.isArray(obj.record)
  ) {
    throw new GisLayersError("storage_unavailable");
  }
  return {
    entityType: obj.entityType as GisHistoryEntityType,
    record: obj.record as Record<string, unknown>,
  };
}

/** Typed HTTP client for `/api/v1/manage/map/*` governance, catalog, batch, and history routes. */
export class ApiGisLayersClient implements GisLayersApi {
  readonly live = true;

  constructor(
    private readonly baseUrl: string = API_BASE,
    private readonly getToken: () => string | null | Promise<string | null> = authToken,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        cache: "no-store",
      });
    } catch {
      throw new GisLayersError("storage_unavailable");
    }

    if (!res.ok) {
      let code =
        res.status === 409
          ? "conflict"
          : res.status === 403
            ? "access_denied"
            : "storage_unavailable";
      try {
        const parsed = apiErrorSchema.safeParse(await res.json());
        if (parsed.success) code = parsed.data.error;
      } catch {
        // Keep HTTP-derived fallback error code.
      }
      throw new GisLayersError(code, res.status);
    }

    if (res.status === 204) return undefined as unknown as T;
    return res.json() as Promise<T>;
  }

  async getCatalog(): Promise<LayerCatalog> {
    return layerCatalogSchema.parse(await this.request<unknown>("/manage/map/layers"));
  }

  async listFeatures(params: ListFeaturesParams = {}): Promise<FeaturesPage> {
    const qs = new URLSearchParams();
    if (params.layerId) qs.set("layerId", params.layerId);
    if (params.groupId) qs.set("groupId", params.groupId);
    if (params.bbox) qs.set("bbox", params.bbox.join(","));
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.sort) qs.set("sort", params.sort);
    if (params.dir) qs.set("dir", params.dir);
    if (params.limit !== undefined) qs.set("limit", String(params.limit));
    if (params.cursor) qs.set("cursor", params.cursor);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return featuresPageSchema.parse(await this.request<unknown>(`/manage/map/features${suffix}`));
  }

  async saveGroup(id: string, input: LayerGroupInput): Promise<LayerGroup> {
    const clean = layerGroupInputSchema.parse(input);
    return layerGroupSchema.parse(
      await this.request<unknown>(`/manage/map/groups/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(clean),
      }),
    );
  }

  async deleteGroup(id: string, version: number, cascade = false): Promise<void> {
    const qs = new URLSearchParams({ version: String(version) });
    if (cascade) qs.set("cascade", "1");
    await this.request<void>(`/manage/map/groups/${encodeURIComponent(id)}?${qs.toString()}`, {
      method: "DELETE",
    });
  }

  async saveLayer(id: string, input: LayerInput): Promise<Layer> {
    const clean = layerInputSchema.parse(input);
    return layerSchema.parse(
      await this.request<unknown>(`/manage/map/layers/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(clean),
      }),
    );
  }

  async deleteLayer(id: string, version: number): Promise<void> {
    await this.request<void>(
      `/manage/map/layers/${encodeURIComponent(id)}?version=${encodeURIComponent(String(version))}`,
      { method: "DELETE" },
    );
  }

  async duplicateLayer(
    id: string,
    input: DuplicateLayerInput = { copyFeatures: false },
  ): Promise<DuplicateLayerResponse> {
    const clean = duplicateLayerInputSchema.parse(input);
    return parseDuplicateResponse(
      await this.request<unknown>(`/manage/map/layers/${encodeURIComponent(id)}/duplicate`, {
        method: "POST",
        body: JSON.stringify(clean),
      }),
    );
  }

  async saveFeature(id: string, input: FeatureInput): Promise<MapFeature> {
    const clean = featureInputSchema.parse(input);
    return featureSchema.parse(
      await this.request<unknown>(`/manage/map/features/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(clean),
      }),
    );
  }

  async deleteFeature(id: string, version: number): Promise<void> {
    await this.request<void>(
      `/manage/map/features/${encodeURIComponent(id)}?version=${encodeURIComponent(String(version))}`,
      { method: "DELETE" },
    );
  }

  async batchMutateFeatures(mutation: BatchFeatureMutation): Promise<BatchMutateResponse> {
    const clean = batchFeatureMutationSchema.parse(mutation);
    return parseBatchResponse(
      await this.request<unknown>("/manage/map/features/batch", {
        method: "PATCH",
        body: JSON.stringify(clean),
      }),
    );
  }

  async importMapBatch(
    payload: ImportBatchPayload,
    onProgress?: ImportProgressCallback,
    options?: ImportBatchOptions,
  ): Promise<ImportBatchResult> {
    const chunks = chunkImportBatch(payload, options);
    const total = payload.features.length;
    onProgress?.(0, total);
    let savedGroup: LayerGroup | undefined;
    let layersCreated = 0;
    let featuresCreated = 0;
    let totalWorkspaceFeatures = 0;
    let done = 0;

    for (const chunk of chunks) {
      const raw = await this.request<unknown>("/manage/map/import", {
        method: "POST",
        body: JSON.stringify(chunk),
      });
      if (raw && typeof raw === "object") {
        const obj = raw as {
          group?: unknown;
          layersCreated?: unknown;
          featuresCreated?: unknown;
          totalWorkspaceFeatures?: unknown;
        };
        if (obj.group) savedGroup = layerGroupSchema.parse(obj.group);
        if (typeof obj.layersCreated === "number") layersCreated += obj.layersCreated;
        if (typeof obj.featuresCreated === "number") featuresCreated += obj.featuresCreated;
        if (typeof obj.totalWorkspaceFeatures === "number") {
          totalWorkspaceFeatures = obj.totalWorkspaceFeatures;
        }
      }
      done += chunk.features.length;
      onProgress?.(done, total);
    }

    return {
      ...(savedGroup ? { group: savedGroup } : {}),
      layersCreated,
      featuresCreated,
      chunksSent: chunks.length,
      totalWorkspaceFeatures,
    };
  }

  async listOverrides(): Promise<BasemapOverride[]> {
    const raw = await this.request<unknown>("/manage/map");
    if (!raw || typeof raw !== "object") throw new GisLayersError("storage_unavailable");
    const obj = raw as { overrides?: unknown };
    return basemapOverrideSchema.array().parse(obj.overrides ?? []);
  }

  async saveOverride(id: string, input: BasemapOverrideInput): Promise<BasemapOverride> {
    const clean = basemapOverrideInputSchema.parse(input);
    return basemapOverrideSchema.parse(
      await this.request<unknown>(`/manage/map/overrides/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(clean),
      }),
    );
  }

  async deleteOverride(id: string, version: number): Promise<void> {
    await this.request<void>(
      `/manage/map/overrides/${encodeURIComponent(id)}?version=${encodeURIComponent(String(version))}`,
      { method: "DELETE" },
    );
  }

  async getHistory(params: ListHistoryParams = {}): Promise<GisHistoryEntry[]> {
    const qs = new URLSearchParams();
    if (params.entityType) qs.set("entityType", params.entityType);
    if (params.entityId) qs.set("entityId", params.entityId);
    if (params.limit !== undefined) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return parseHistoryResponse(await this.request<unknown>(`/manage/map/history${suffix}`));
  }

  async restoreHistory(historyId: number): Promise<RestoreHistoryResponse> {
    return parseRestoreResponse(
      await this.request<unknown>(
        `/manage/map/history/${encodeURIComponent(String(historyId))}/restore`,
        { method: "POST" },
      ),
    );
  }
}

const LOCAL_GROUPS_KEY = "gis.local.groups.v1";
const LOCAL_HISTORY_KEY = "gis.local.history.v1";

function safeReadJson<T>(storage: Pick<Storage, "getItem"> | null, key: string, fallback: T): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(
  storage: Pick<Storage, "setItem"> | null,
  key: string,
  value: unknown,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/private-mode storage errors in sample mode.
  }
}

/**
 * Sample/browser fallback for `!API_MODE` backed by `localMap` + browser storage for groups and history.
 * Lets `/admin/layers` and `/admin/layers/:id` run cleanly in development and tests without a live API.
 */
export class LocalGisLayersClient implements GisLayersApi {
  readonly live = false;

  constructor(
    private readonly role: "editor" | "viewer" = "editor",
    private readonly canPublish = true,
    private readonly actorId = "sample-user",
    private readonly storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage !==
    "undefined"
      ? localStorage
      : null,
  ) {}

  private readLegacyGroups(): LayerGroup[] {
    return safeReadJson<LayerGroup[]>(this.storage, LOCAL_GROUPS_KEY, []);
  }

  private async loadWithGroups() {
    const data = await localMap.load();
    const groups = data.groups ?? [];
    if (groups.length === 0) {
      const legacy = this.readLegacyGroups();
      if (legacy.length > 0) {
        const merged = await localMap.replace({
          layers: data.layers,
          features: data.features,
          groups: legacy,
        });
        safeWriteJson(this.storage, LOCAL_GROUPS_KEY, []);
        return merged;
      }
    }
    return data;
  }

  private readHistory(): GisHistoryEntry[] {
    return safeReadJson<GisHistoryEntry[]>(this.storage, LOCAL_HISTORY_KEY, []);
  }

  private appendHistory(
    entityType: GisHistoryEntityType,
    entityId: string,
    version: number,
    snapshot: Record<string, unknown>,
  ): void {
    const current = this.readHistory();
    const nextId = (current[0]?.id ?? 0) + 1;
    const entry: GisHistoryEntry = {
      id: nextId,
      entityType,
      entityId,
      version: Math.max(1, version),
      snapshot,
      actorId: this.actorId,
      createdAt: new Date().toISOString(),
    };
    safeWriteJson(this.storage, LOCAL_HISTORY_KEY, [entry, ...current].slice(0, 200));
  }

  private normalizeLocalError(err: unknown): never {
    if (err instanceof GisLayersError) throw err;
    if (err instanceof LocalMapError) {
      const status =
        err.message === "conflict" ? 409 : err.message === "payload_too_large" ? 413 : 400;
      throw new GisLayersError(err.message, status);
    }
    throw new GisLayersError("storage_unavailable");
  }

  async getCatalog(): Promise<LayerCatalog> {
    const data = await this.loadWithGroups();
    const groups = [...(data.groups ?? [])].sort(
      (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
    );
    const counts = new Map<string, number>();
    for (const f of data.features) counts.set(f.layerId, (counts.get(f.layerId) ?? 0) + 1);

    const layers: LayerCatalogItem[] = data.layers
      .map((l) => ({
        ...l,
        zIndex: l.zIndex ?? 0,
        style: l.style ?? {},
        fieldSchema: l.fieldSchema ?? [],
        metadata: l.metadata ?? {},
        locked: l.locked ?? false,
        strictSchema: l.strictSchema ?? false,
        reviewStatus: l.reviewStatus ?? "draft",
        updatedBy: this.actorId,
        featureCount: counts.get(l.id) ?? 0,
        accessPackageIds: [],
      }))
      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));

    return {
      role: this.role,
      canPublish: this.canPublish,
      groups,
      layers,
    };
  }

  async listFeatures(params: ListFeaturesParams = {}): Promise<FeaturesPage> {
    const data = await localMap.load();
    let list = [...data.features];

    if (params.layerId) {
      list = list.filter((f) => f.layerId === params.layerId);
    }
    if (params.groupId) {
      const layerIds = new Set(
        data.layers.filter((l) => l.groupId === params.groupId).map((l) => l.id),
      );
      list = list.filter((f) => layerIds.has(f.layerId));
    }
    if (params.q?.trim()) {
      const needle = params.q.trim().toLowerCase();
      list = list.filter((f) => JSON.stringify(f.properties).toLowerCase().includes(needle));
    }

    const sort = params.sort ?? "id";
    const dir = params.dir ?? (sort === "updated_at" ? "desc" : "asc");
    const mult = dir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (sort === "updated_at") {
        return (a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id)) * mult;
      }
      if (sort === "name") {
        const na = String(a.properties.name ?? "");
        const nb = String(b.properties.name ?? "");
        return (na.localeCompare(nb) || a.id.localeCompare(b.id)) * mult;
      }
      return a.id.localeCompare(b.id) * mult;
    });

    const total = list.length;
    const offset = params.cursor ? Math.max(0, Number(params.cursor) || 0) : 0;
    const limit = Math.min(2000, Math.max(1, params.limit ?? 500));
    const slice = list.slice(offset, offset + limit);
    const hasMore = offset + limit < total;

    return {
      features: slice,
      total,
      nextCursor: hasMore ? String(offset + limit) : null,
      truncated: hasMore,
    };
  }

  async saveGroup(id: string, input: LayerGroupInput): Promise<LayerGroup> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const clean = layerGroupInputSchema.parse(input);
    const data = await this.loadWithGroups();
    const existing = (data.groups ?? []).find((g) => g.id === id);
    const currentPublished = existing?.published ?? false;
    if (clean.published !== currentPublished && !this.canPublish) {
      throw new GisLayersError("access_denied", 403);
    }
    try {
      const saved = await localMap.saveGroup(id, clean);
      this.appendHistory("layer_group", id, saved.version, { ...saved, deleted: false });
      return saved;
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async deleteGroup(id: string, version: number, cascade = false): Promise<void> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const data = await this.loadWithGroups();
    const existing = (data.groups ?? []).find((g) => g.id === id);
    if (!existing) throw new GisLayersError("not_found", 404);
    const childLayers = data.layers.filter((l) => l.groupId === id);
    const childLayerIds = new Set(childLayers.map((l) => l.id));
    const restricted =
      existing.published ||
      childLayers.some((l) => l.published || (cascade && Boolean(l.locked))) ||
      (cascade && data.features.some((f) => childLayerIds.has(f.layerId) && Boolean(f.published)));
    if (restricted && !this.canPublish) {
      throw new GisLayersError("access_denied", 403);
    }
    if (existing.version !== version) throw new GisLayersError("conflict", 409);
    try {
      await localMap.deleteGroup(id, version, cascade);
      this.appendHistory("layer_group", id, existing.version + 1, { ...existing, deleted: true });
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async saveLayer(id: string, input: LayerInput): Promise<Layer> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    try {
      const saved = await localMap.saveLayer(id, input);
      this.appendHistory("layer", id, saved.version, { ...saved, deleted: false });
      return saved;
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async deleteLayer(id: string, version: number): Promise<void> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const data = await localMap.load();
    const target = data.layers.find((l) => l.id === id);
    if (!target) throw new GisLayersError("not_found", 404);
    if (target.version !== version) throw new GisLayersError("conflict", 409);
    try {
      await localMap.replace({
        layers: data.layers.filter((l) => l.id !== id),
        features: data.features.filter((f) => f.layerId !== id),
      });
      this.appendHistory("layer", id, target.version + 1, { ...target, deleted: true });
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async duplicateLayer(
    id: string,
    input: DuplicateLayerInput = { copyFeatures: false },
  ): Promise<DuplicateLayerResponse> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const clean = duplicateLayerInputSchema.parse(input);
    const data = await localMap.load();
    const source = data.layers.find((l) => l.id === id);
    if (!source) throw new GisLayersError("not_found", 404);

    const newId = clean.id ?? crypto.randomUUID();
    const copy = await this.saveLayer(newId, {
      ...source,
      name: clean.name ?? `${source.name} (copy)`,
      published: false,
      locked: false,
      reviewStatus: "draft",
      reviewNote: null,
      version: 0,
    });

    let featuresCopied = 0;
    if (clean.copyFeatures) {
      const sourceFeatures = data.features.filter((f) => f.layerId === id);
      const nextData = await localMap.load();
      const clones: MapFeature[] = sourceFeatures.map((f) => ({
        ...f,
        id: crypto.randomUUID(),
        layerId: newId,
        published: false,
        version: 1,
        updatedAt: new Date().toISOString(),
      }));
      await localMap.replace({
        layers: nextData.layers,
        features: [...nextData.features, ...clones],
      });
      featuresCopied = clones.length;
    }

    return { layer: copy, featuresCopied };
  }

  async saveFeature(id: string, input: FeatureInput): Promise<MapFeature> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    try {
      const saved = await localMap.saveFeature(id, input);
      this.appendHistory("feature", id, saved.version, { ...saved, deleted: false });
      return saved;
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async deleteFeature(id: string, version: number): Promise<void> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const data = await localMap.load();
    const target = data.features.find((f) => f.id === id);
    if (!target) throw new GisLayersError("not_found", 404);
    if (target.version !== version) throw new GisLayersError("conflict", 409);
    try {
      await localMap.replace({
        layers: data.layers,
        features: data.features.filter((f) => f.id !== id),
      });
      this.appendHistory("feature", id, target.version + 1, { ...target, deleted: true });
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async batchMutateFeatures(mutation: BatchFeatureMutation): Promise<BatchMutateResponse> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const clean = batchFeatureMutationSchema.parse(mutation);
    const idSet = new Set(clean.ids);
    const data = await localMap.load();
    const touched: string[] = [];

    let nextFeatures: MapFeature[];
    if (clean.action === "delete") {
      nextFeatures = data.features.filter((f) => {
        if (idSet.has(f.id)) {
          touched.push(f.id);
          return false;
        }
        return true;
      });
    } else {
      nextFeatures = data.features.map((f) => {
        if (!idSet.has(f.id)) return f;
        touched.push(f.id);
        const now = new Date().toISOString();
        if (clean.action === "move_layer") {
          return { ...f, layerId: clean.layerId, version: f.version + 1, updatedAt: now };
        }
        if (clean.action === "set_published") {
          return { ...f, published: clean.published, version: f.version + 1, updatedAt: now };
        }
        const nextProps = { ...f.properties, ...(clean.set ?? {}) };
        for (const k of clean.unset ?? []) delete nextProps[k];
        return { ...f, properties: nextProps, version: f.version + 1, updatedAt: now };
      });
    }

    await localMap.replace({ layers: data.layers, features: nextFeatures });
    return { updated: touched.length, ids: touched };
  }

  async importMapBatch(
    payload: ImportBatchPayload,
    onProgress?: ImportProgressCallback,
    options?: ImportBatchOptions,
  ): Promise<ImportBatchResult> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    if (!this.canPublish) {
      if (payload.group?.published) throw new GisLayersError("access_denied", 403);
      for (const l of payload.layers) {
        if (
          l.published ||
          l.locked ||
          l.reviewStatus === "approved" ||
          l.reviewStatus === "changes_requested" ||
          l.fieldSchema?.some((f) => f.showToClients)
        ) {
          throw new GisLayersError("access_denied", 403);
        }
      }
      if (payload.features.some((f) => f.published)) {
        throw new GisLayersError("access_denied", 403);
      }
    }

    const chunks = chunkImportBatch(payload, options);
    try {
      const updated = await localMap.importMapBatch(payload, onProgress, options);
      const savedGroup = payload.group
        ? (updated.groups ?? []).find((g) => g.id === payload.group?.id)
        : undefined;
      if (savedGroup) {
        this.appendHistory("layer_group", savedGroup.id, savedGroup.version, {
          ...savedGroup,
          deleted: false,
        });
      }
      for (const layerInput of payload.layers) {
        const saved = updated.layers.find((l) => l.id === layerInput.id);
        if (saved) {
          this.appendHistory("layer", saved.id, saved.version, { ...saved, deleted: false });
        }
      }
      return {
        ...(savedGroup ? { group: savedGroup } : {}),
        layersCreated: payload.layers.length,
        featuresCreated: payload.features.length,
        chunksSent: chunks.length,
        totalWorkspaceFeatures: updated.features.length,
      };
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async listOverrides(): Promise<BasemapOverride[]> {
    const data = await localMap.load();
    return [...(data.overrides ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveOverride(id: string, input: BasemapOverrideInput): Promise<BasemapOverride> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const clean = basemapOverrideInputSchema.parse(input);
    const data = await localMap.load();
    const existing = (data.overrides ?? []).find((o) => o.id === id);
    const currentPublished = existing?.published ?? false;
    if (clean.published !== currentPublished && !this.canPublish) {
      throw new GisLayersError("access_denied", 403);
    }
    try {
      const saved = await localMap.saveOverride(id, clean);
      this.appendHistory("basemap_override", id, saved.version, { ...saved, deleted: false });
      return saved;
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async deleteOverride(id: string, version: number): Promise<void> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const data = await localMap.load();
    const target = (data.overrides ?? []).find((o) => o.id === id);
    if (!target) throw new GisLayersError("not_found", 404);
    if (target.published && !this.canPublish) throw new GisLayersError("access_denied", 403);
    if (target.version !== version) throw new GisLayersError("conflict", 409);
    try {
      await localMap.deleteOverride(id, version);
      this.appendHistory("basemap_override", id, target.version + 1, { ...target, deleted: true });
    } catch (err) {
      this.normalizeLocalError(err);
    }
  }

  async getHistory(params: ListHistoryParams = {}): Promise<GisHistoryEntry[]> {
    let entries = this.readHistory();
    if (params.entityType) entries = entries.filter((e) => e.entityType === params.entityType);
    if (params.entityId) entries = entries.filter((e) => e.entityId === params.entityId);
    return entries.slice(0, params.limit ?? 50);
  }

  async restoreHistory(historyId: number): Promise<RestoreHistoryResponse> {
    if (this.role !== "editor") throw new GisLayersError("access_denied", 403);
    const entry = this.readHistory().find((e) => e.id === historyId);
    if (!entry) throw new GisLayersError("not_found", 404);
    const snap = { ...entry.snapshot };
    delete snap.deleted;

    if (entry.entityType === "layer") {
      const data = await localMap.load();
      const existing = data.layers.find((l) => l.id === entry.entityId);
      const parsed = layerSchema.parse({
        ...snap,
        id: entry.entityId,
        version: (existing?.version ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      });
      await localMap.replace({
        layers: [...data.layers.filter((l) => l.id !== entry.entityId), parsed],
        features: data.features,
      });
      this.appendHistory("layer", entry.entityId, parsed.version, { ...parsed, deleted: false });
      return { entityType: "layer", record: parsed as unknown as Record<string, unknown> };
    }

    if (entry.entityType === "feature") {
      const data = await localMap.load();
      const existing = data.features.find((f) => f.id === entry.entityId);
      const parsed = featureSchema.parse({
        ...snap,
        id: entry.entityId,
        version: (existing?.version ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      });
      await localMap.replace({
        layers: data.layers,
        features: [...data.features.filter((f) => f.id !== entry.entityId), parsed],
      });
      this.appendHistory("feature", entry.entityId, parsed.version, { ...parsed, deleted: false });
      return { entityType: "feature", record: parsed as unknown as Record<string, unknown> };
    }

    if (entry.entityType === "layer_group") {
      const data = await this.loadWithGroups();
      const existing = (data.groups ?? []).find((g) => g.id === entry.entityId);
      const parsed = layerGroupSchema.parse({
        ...snap,
        id: entry.entityId,
        version: (existing?.version ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      });
      await localMap.replace({
        groups: [...(data.groups ?? []).filter((g) => g.id !== entry.entityId), parsed],
        layers: data.layers,
        features: data.features,
      });
      this.appendHistory("layer_group", entry.entityId, parsed.version, {
        ...parsed,
        deleted: false,
      });
      return { entityType: "layer_group", record: parsed as unknown as Record<string, unknown> };
    }

    throw new GisLayersError("invalid_input", 400);
  }
}

/** Creates the live API client when `API_MODE` is on, or the browser sample client otherwise. */
export function createGisLayersClient(options?: {
  role?: "editor" | "viewer";
  canPublish?: boolean;
  actorId?: string;
}): GisLayersApi {
  if (API_MODE) return new ApiGisLayersClient(API_BASE, authToken);
  return new LocalGisLayersClient(
    options?.role ?? "editor",
    options?.canPublish ?? true,
    options?.actorId ?? "sample-user",
  );
}

/** Runs a chunked master-plan batch import through a `GisLayersApi` client. */
export function importMapBatch(
  client: GisLayersApi,
  payload: ImportBatchPayload,
  onProgress?: ImportProgressCallback,
  options?: ImportBatchOptions,
): Promise<ImportBatchResult> {
  return client.importMapBatch(payload, onProgress, options);
}
