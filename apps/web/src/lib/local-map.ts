import {
  basemapOverrideInputSchema,
  featureInputSchema,
  layerGroupInputSchema,
  layerInputSchema,
  mapSchema,
  type BasemapOverride,
  type BasemapOverrideInput,
  type FeatureInput,
  type LayerGroup,
  type LayerGroupInput,
  type LayerInput,
  type MapData,
} from "@damascus/shared";
import i18n from "../i18n";

const key = "syria-gis-workspace-v1";
const maxBytes = 4_000_000;
const maxGroups = 200;
export class LocalMapError extends Error {}
type Snapshot = Pick<MapData, "layers" | "features"> & {
  groups?: LayerGroup[];
  overrides?: BasemapOverride[];
};

// No network or auth calls: anonymous edits belong to this browser only.
export class LocalMapStore {
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private expected: string | null = null;
  constructor(private storage: Pick<Storage, "getItem" | "setItem">) {}
  load(): MapData {
    const raw = this.storage.getItem(key);
    if (raw !== this.expected) {
      this.past = [];
      this.future = [];
    }
    this.expected = raw;
    if (!raw) return { role: "editor", groups: [], layers: [], features: [], overrides: [] };
    try {
      return mapSchema.parse(JSON.parse(raw));
    } catch {
      throw new LocalMapError("invalid_backup");
    }
  }
  private persist(next: Snapshot, history = true): MapData {
    if (this.storage.getItem(key) !== this.expected) throw new LocalMapError("conflict");
    const previous = this.load();
    const parsed = mapSchema.parse({
      ...next,
      groups: next.groups ?? previous.groups ?? [],
      overrides: next.overrides ?? previous.overrides ?? [],
      role: "editor",
    });
    const ids = new Set(parsed.layers.map((l) => l.id));
    if (
      ids.size !== parsed.layers.length ||
      new Set((parsed.groups ?? []).map((g) => g.id)).size !== (parsed.groups ?? []).length ||
      new Set(parsed.features.map((f) => f.id)).size !== parsed.features.length ||
      new Set((parsed.overrides ?? []).map((o) => o.id)).size !== (parsed.overrides ?? []).length ||
      parsed.features.some((f) => !ids.has(f.layerId))
    )
      throw new LocalMapError("invalid_input");
    const raw = JSON.stringify(parsed);
    if (new Blob([raw]).size > maxBytes) throw new LocalMapError("map_limit");
    try {
      this.storage.setItem(key, raw);
    } catch {
      throw new LocalMapError("storage_unavailable");
    }
    this.expected = raw;
    if (history) {
      this.past.push(previous);
      if (this.past.length > 20) this.past.shift();
      this.future = [];
    }
    return parsed;
  }
  saveGroup(id: string, input: LayerGroupInput): LayerGroup {
    const previous = this.readCurrent();
    const clean = layerGroupInputSchema.parse(input);
    const existingGroups = previous.groups ?? [];
    const old = existingGroups.find((g) => g.id === id);
    if ((old?.version ?? 0) !== clean.version) throw new LocalMapError("conflict");
    if (!old && existingGroups.length >= maxGroups) throw new LocalMapError("payload_too_large");
    const saved: LayerGroup = {
      ...clean,
      id,
      version: clean.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persist({
      ...previous,
      groups: [...existingGroups.filter((g) => g.id !== id), saved].sort(
        (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
      ),
    });
    return saved;
  }
  deleteGroup(id: string, version: number, cascade = false): void {
    const previous = this.readCurrent();
    const existingGroups = previous.groups ?? [];
    const old = existingGroups.find((g) => g.id === id);
    if (!old || old.version !== version) throw new LocalMapError("conflict");
    const nextGroups = existingGroups.filter((g) => g.id !== id);
    const now = new Date().toISOString();
    if (cascade) {
      const dropIds = new Set(previous.layers.filter((l) => l.groupId === id).map((l) => l.id));
      this.persist({
        ...previous,
        groups: nextGroups,
        layers: previous.layers.filter((l) => !dropIds.has(l.id)),
        features: previous.features.filter((f) => !dropIds.has(f.layerId)),
      });
    } else {
      this.persist({
        ...previous,
        groups: nextGroups,
        layers: previous.layers.map((l) =>
          l.groupId === id ? { ...l, groupId: null, version: l.version + 1, updatedAt: now } : l,
        ),
      });
    }
  }
  saveLayer(id: string, input: LayerInput, history = true) {
    const previous = this.readCurrent();
    const clean = layerInputSchema.parse(input);
    const old = previous.layers.find((l) => l.id === id);
    if ((old?.version ?? 0) !== clean.version) throw new LocalMapError("conflict");
    const layer = { ...clean, id, version: clean.version + 1, updatedAt: new Date().toISOString() };
    this.persist(
      { ...previous, layers: [...previous.layers.filter((l) => l.id !== id), layer] },
      history,
    );
    return layer;
  }
  // The first visit's default layer is set-up, not an edit, so undo must not remove it.
  seed(id: string, input: LayerInput) {
    const data = this.load();
    if (this.storage.getItem(key)) return data;
    this.saveLayer(id, input, false);
    return this.load();
  }
  saveFeature(id: string, input: FeatureInput) {
    const previous = this.readCurrent();
    const clean = featureInputSchema.parse(input);
    const old = previous.features.find((f) => f.id === id);
    if ((old?.version ?? 0) !== clean.version) throw new LocalMapError("conflict");
    const feature = {
      ...clean,
      id,
      version: clean.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persist({
      ...previous,
      features: [...previous.features.filter((f) => f.id !== id), feature],
    });
    return feature;
  }
  saveOverride(id: string, input: BasemapOverrideInput): BasemapOverride {
    const previous = this.readCurrent();
    const clean = basemapOverrideInputSchema.parse(input);
    const existingOverrides = previous.overrides ?? [];
    const old = existingOverrides.find((o) => o.id === id);
    if ((old?.version ?? 0) !== clean.version) throw new LocalMapError("conflict");
    const saved: BasemapOverride = {
      ...clean,
      id,
      version: clean.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persist({
      ...previous,
      overrides: [...existingOverrides.filter((o) => o.id !== id), saved],
    });
    return saved;
  }
  deleteOverride(id: string, version: number): void {
    const previous = this.readCurrent();
    const existingOverrides = previous.overrides ?? [];
    const old = existingOverrides.find((o) => o.id === id);
    if (!old || old.version !== version) throw new LocalMapError("conflict");
    this.persist({
      ...previous,
      overrides: existingOverrides.filter((o) => o.id !== id),
    });
  }
  private readCurrent() {
    if (this.storage.getItem(key) !== this.expected) throw new LocalMapError("conflict");
    return this.load();
  }
  replace(next: Snapshot) {
    this.readCurrent();
    return this.persist(next);
  }
  history(direction: "undo" | "redo") {
    const current = this.readCurrent();
    const from = direction === "undo" ? this.past : this.future;
    const to = direction === "undo" ? this.future : this.past;
    const next = from.at(-1);
    if (!next) return current;
    const result = this.persist(next, false);
    from.pop();
    to.push(current);
    return result;
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
}
let store: LocalMapStore | undefined;
let storeStorage: Pick<Storage, "getItem" | "setItem"> | undefined;
function getStore() {
  if (!store || storeStorage !== localStorage) {
    storeStorage = localStorage;
    store = new LocalMapStore(localStorage);
  }
  return store;
}
async function locked<T>(action: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request(key, action) : action();
}
export const localMap = {
  shared: false,
  async load() {
    return locked(() =>
      getStore().seed(crypto.randomUUID(), {
        name: i18n.t("tools.defaultLayer"),
        color: "#27645a",
        kind: "general",
        published: false,
        version: 0,
      }),
    );
  },
  async saveGroup(id: string, input: LayerGroupInput) {
    return locked(() => getStore().saveGroup(id, input));
  },
  async deleteGroup(id: string, version: number, cascade = false) {
    return locked(() => getStore().deleteGroup(id, version, cascade));
  },
  async saveLayer(id: string, input: LayerInput) {
    return locked(() => getStore().saveLayer(id, input));
  },
  async saveFeature(id: string, input: FeatureInput) {
    return locked(() => getStore().saveFeature(id, input));
  },
  async saveOverride(id: string, input: BasemapOverrideInput) {
    return locked(() => getStore().saveOverride(id, input));
  },
  async deleteOverride(id: string, version: number) {
    return locked(() => getStore().deleteOverride(id, version));
  },
  async replace(data: Snapshot) {
    return locked(() => getStore().replace(data));
  },
  async history(direction: "undo" | "redo") {
    return locked(() => getStore().history(direction));
  },
  get canUndo() {
    return getStore().canUndo;
  },
  get canRedo() {
    return getStore().canRedo;
  },
};
const movedKey = `${key}-moved`;

/**
 * Shapes drawn in this browser before the team map was shared, to move into it once. Null when
 * there are none, they were moved, or storage cannot be read.
 */
export function browserDrawings(): Snapshot | null {
  try {
    if (localStorage.getItem(movedKey)) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { layers, features } = mapSchema.parse(JSON.parse(raw));
    return features.length > 0 ? { layers, features } : null;
  } catch {
    return null;
  }
}

/** The browser's shapes are in the shared map now; they stay here as a copy. */
export function markBrowserDrawingsMoved() {
  try {
    localStorage.setItem(movedKey, new Date().toISOString());
  } catch {
    // The offer comes back next visit; moving again only adds what is missing.
  }
}

export function localMapError(error: unknown) {
  return error instanceof LocalMapError ? error.message : "storage_unavailable";
}
