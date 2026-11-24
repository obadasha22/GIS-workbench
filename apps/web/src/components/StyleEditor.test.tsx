import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { Layer, MapFeature } from "@damascus/shared";

const storage = vi.hoisted(() => {
  const map = new Map<string, string>([["locale", "en"]]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  });
  return map;
});

import StyleEditor, {
  buildCleanLayerStyle,
  collectAttributeKeys,
  draftFromLayer,
} from "./StyleEditor";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

const LAYER_ID = "66666666-6666-4666-8666-666666666661";

const zoningLayer: Layer = {
  id: LAYER_ID,
  name: "Marota Zoning",
  color: "#1c6b4c",
  kind: "zoning",
  published: false,
  version: 2,
  updatedAt: "2026-11-24T00:00:00Z",
  fieldSchema: [
    {
      key: "zone_code",
      labelAr: "رمز التنظيم",
      labelEn: "Zone code",
      type: "text",
      showToClients: true,
    },
  ],
  style: {
    color: "#2563eb",
    fillOpacity: 0.4,
    outlineColor: "#1e293b",
    outlineWidth: 3,
    outlineStyle: "dashed",
    hatch: "diagonal",
    labelField: "zone_code",
    colorBy: "zone_code",
    rules: [
      { value: "SA", label: "Zone SA", color: "#2563eb", hatch: "crosshatch" },
      { value: "1-5", label: "Low Floors", color: "#16a34a" },
    ],
  },
};

const features: MapFeature[] = [
  {
    id: "77777777-7777-4777-8777-777777777771",
    layerId: LAYER_ID,
    geometry: { type: "Point", coordinates: [36.26, 33.5] },
    properties: { name: "Plot 1", zone_code: "SA", floors: 6 },
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
];

describe("StyleEditor helpers", () => {
  it("converts layer style to draft and back into a strict LayerStyle payload", () => {
    const draft = draftFromLayer(zoningLayer);
    expect(draft.fillOpacity).toBe(0.4);
    expect(draft.hatch).toBe("diagonal");
    expect(draft.rules).toHaveLength(2);

    const cleaned = buildCleanLayerStyle({
      ...draft,
      rules: [...draft.rules, { value: "   ", label: "Empty", color: "#000000" }],
    });
    expect(cleaned.outlineStyle).toBe("dashed");
    expect(cleaned.hatch).toBe("diagonal");
    expect(cleaned.colorBy).toBe("zone_code");
    expect(cleaned.rules).toHaveLength(2);
    expect(cleaned.rules?.[0]).toEqual({
      value: "SA",
      label: "Zone SA",
      color: "#2563eb",
      hatch: "crosshatch",
    });
  });

  it("collects attribute keys from schema, layer kind, and existing features", () => {
    const keys = collectAttributeKeys(zoningLayer, features);
    expect(keys).toContain("name");
    expect(keys).toContain("zone_code");
    expect(keys).toContain("floors");
  });
});

describe("StyleEditor rendering", () => {
  it("renders fill, opacity, outline, hatch buttons, label selector, and thematic rules", () => {
    const html = renderToString(
      <StyleEditor
        layer={zoningLayer}
        features={features}
        canEdit={true}
        canPublish={true}
        onSave={() => {}}
        onClose={() => {}}
      />,
    );

    expect(html).toContain('data-testid="style-editor"');
    expect(html).toContain('data-testid="style-preview"');
    expect(html).toContain('data-testid="style-fill-color"');
    expect(html).toContain('data-testid="style-fill-opacity"');
    expect(html).toContain('data-testid="style-outline-style"');
    expect(html).toContain('data-testid="style-hatch-diagonal"');
    expect(html).toContain('data-testid="style-hatch-crosshatch"');
    expect(html).toContain('data-testid="style-hatch-dots"');
    expect(html).toContain('data-testid="style-label-field"');
    expect(html).toContain('data-testid="style-color-by"');
    expect(html).toContain('data-testid="style-thematic-rule"');
    expect(html).toContain("Zone SA");
    expect(html).toContain("Low Floors");
  });

  it("renders building colour toggle for buildings layers", () => {
    const bldgLayer: Layer = { ...zoningLayer, kind: "buildings", style: {} };
    const html = renderToString(
      <StyleEditor
        layer={bldgLayer}
        features={[]}
        canEdit={true}
        canPublish={true}
        onSave={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('data-testid="style-building-color-toggle"');
  });
});
