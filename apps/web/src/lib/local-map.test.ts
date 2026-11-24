import { describe, expect, it, vi } from "vitest";
vi.mock("../i18n", () => ({ default: { t: () => "Working layer" } }));
import { LocalMapStore } from "./local-map";

function setup() {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
  return { storage, store: new LocalMapStore(storage) };
}
const layerId = "00000000-0000-4000-8000-000000000001";
const featureId = "00000000-0000-4000-8000-000000000002";
const input = {
  name: "Survey",
  color: "#27645a",
  kind: "general" as const,
  published: false,
  version: 0,
};
describe("browser workspace integrity", () => {
  it("persists layers and features and restores after reload", () => {
    const { storage, store } = setup();
    store.load();
    store.saveLayer(layerId, input);
    store.saveFeature(featureId, {
      layerId,
      geometry: { type: "Point", coordinates: [36.3, 33.5] },
      properties: { name: "Survey point", count: 7 },
      version: 0,
    });
    expect(new LocalMapStore(storage).load().features[0]?.properties.count).toBe(7);
  });
  it("undoes and redoes complete operations", () => {
    const { store } = setup();
    store.load();
    store.saveLayer(layerId, input);
    expect(store.history("undo").layers).toHaveLength(0);
    expect(store.history("redo").layers[0]?.name).toBe("Survey");
  });
  it("creates the first visit's default layer once, without an undo step", () => {
    const { storage, store } = setup();
    expect(store.seed(layerId, input).layers).toHaveLength(1);
    expect(store.canUndo).toBe(false);
    expect(store.history("undo").layers).toHaveLength(1);
    expect(new LocalMapStore(storage).seed(featureId, input).layers.map((l) => l.id)).toEqual([
      layerId,
    ]);
  });
  it("rejects stale versions and missing parent layers without saving", () => {
    const { store, storage } = setup();
    store.load();
    store.saveLayer(layerId, input);
    const before = storage.getItem("syria-gis-workspace-v1");
    expect(() => store.saveLayer(layerId, input)).toThrow("conflict");
    expect(() =>
      store.saveFeature(featureId, {
        layerId: featureId,
        geometry: { type: "Point", coordinates: [36.3, 33.5] },
        properties: {},
        version: 0,
      }),
    ).toThrow("invalid_input");
    expect(storage.getItem("syria-gis-workspace-v1")).toBe(before);
  });
  it("refuses another tab's changes and clears stale undo after reload", () => {
    const { store, storage } = setup();
    store.load();
    store.saveLayer(layerId, input);
    const other = new LocalMapStore(storage);
    other.load();
    other.saveLayer(layerId, { ...input, name: "Other tab", version: 1 });
    expect(() => store.history("undo")).toThrow("conflict");
    expect(store.load().layers[0]?.name).toBe("Other tab");
    expect(store.canUndo).toBe(false);
  });
  it("preserves saved data and history on storage quota failure", () => {
    const { storage, store } = setup();
    store.load();
    store.saveLayer(layerId, input);
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    expect(() => store.saveLayer(layerId, { ...input, version: 1, name: "Unsaved" })).toThrow(
      "storage_unavailable",
    );
    expect(store.load().layers[0]?.name).toBe("Survey");
    expect(store.canUndo).toBe(true);
  });
  it("reports corrupted data without overwriting it", () => {
    const { storage, store } = setup();
    storage.setItem("syria-gis-workspace-v1", "broken");
    expect(() => store.load()).toThrow("invalid_backup");
    expect(storage.getItem("syria-gis-workspace-v1")).toBe("broken");
  });
  it("persists basemap overrides across reloads and preserves them on layer/feature edits", () => {
    const { storage, store } = setup();
    const overrideId = "00000000-0000-4000-8000-000000000055";
    const poly: { type: "Polygon"; coordinates: [number, number][][] } = {
      type: "Polygon",
      coordinates: [
        [
          [36.26, 33.5],
          [36.261, 33.5],
          [36.261, 33.501],
          [36.26, 33.501],
          [36.26, 33.5],
        ],
      ],
    };
    store.load();
    store.saveLayer(layerId, input);
    const saved = store.saveOverride(overrideId, {
      kind: "hide_building",
      sourceId: "osm-way-42",
      targetLayer: "building",
      geometry: poly,
      published: false,
      reason: "Removed",
      version: 0,
    });
    expect(saved.version).toBe(1);
    // Saving a feature preserves existing overrides
    store.saveFeature(featureId, {
      layerId,
      geometry: { type: "Point", coordinates: [36.3, 33.5] },
      properties: { name: "Pin" },
      version: 0,
    });
    expect(new LocalMapStore(storage).load().overrides).toHaveLength(1);
    expect(() => store.deleteOverride(overrideId, 0)).toThrow("conflict");
    store.deleteOverride(overrideId, 1);
    expect(new LocalMapStore(storage).load().overrides).toHaveLength(0);
  });

  it("persists layer groups, supports ungroup and cascade delete, and checks versions", () => {
    const { storage, store } = setup();
    const groupA = "00000000-0000-4000-8000-000000000071";
    const groupB = "00000000-0000-4000-8000-000000000072";
    const layerB = "00000000-0000-4000-8000-000000000073";
    store.load();

    const savedA = store.saveGroup(groupA, {
      name: "Marota Master Plan",
      projectId: null,
      zIndex: 2,
      published: false,
      version: 0,
    });
    const savedB = store.saveGroup(groupB, {
      name: "Basilia City",
      projectId: null,
      zIndex: 1,
      published: false,
      version: 0,
    });
    expect(savedA.version).toBe(1);
    expect(savedB.version).toBe(1);
    // Sorted by zIndex ascending
    expect(store.load().groups?.map((g) => g.id)).toEqual([groupB, groupA]);

    store.saveLayer(layerId, { ...input, groupId: groupA, zIndex: 0 });
    store.saveLayer(layerB, { ...input, name: "Roads", groupId: groupB, zIndex: 1 });
    store.saveFeature(featureId, {
      layerId: layerB,
      geometry: { type: "Point", coordinates: [36.3, 33.5] },
      properties: { name: "Junction" },
      version: 0,
    });

    // Stale version fails
    expect(() => store.deleteGroup(groupA, 0)).toThrow("conflict");

    // Non-cascade delete ungroups child layers and bumps their version
    store.deleteGroup(groupA, 1, false);
    const afterUngroup = new LocalMapStore(storage).load();
    expect(afterUngroup.groups?.map((g) => g.id)).toEqual([groupB]);
    expect(afterUngroup.layers.find((l) => l.id === layerId)?.groupId).toBeNull();
    expect(afterUngroup.layers.find((l) => l.id === layerId)?.version).toBe(2);

    // Cascade delete removes child layers and their features
    store.deleteGroup(groupB, 1, true);
    const afterCascade = new LocalMapStore(storage).load();
    expect(afterCascade.groups).toHaveLength(0);
    expect(afterCascade.layers.some((l) => l.id === layerB)).toBe(false);
    expect(afterCascade.features.some((f) => f.id === featureId)).toBe(false);
  });
});
