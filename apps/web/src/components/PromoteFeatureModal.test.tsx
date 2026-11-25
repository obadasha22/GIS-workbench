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

import i18n from "../i18n";
import { buildExactRectangle } from "../map/cogo";
import { SampleBackOffice, sampleUsers } from "../admin/data/store";
import PromoteFeatureModal from "./PromoteFeatureModal";
import FeatureInspector from "./FeatureInspector";

const LAYER_ID = "11111111-1111-4111-8111-111111111111";
const LINKED_PARCEL_ID = "99999999-9999-4999-8999-999999999999";

const editorUser = sampleUsers.find((u) => u.role === "editor")!;
const observerUser = sampleUsers.find((u) => u.role === "observer")!;

const sampleLayer: Layer = {
  id: LAYER_ID,
  name: "Mezzeh Masterplan",
  color: "#037E87",
  kind: "zoning",
  published: false,
  locked: false,
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const cadPolygonFeature: MapFeature = {
  id: "22222222-2222-4222-8222-222222222221",
  layerId: LAYER_ID,
  geometry: buildExactRectangle([36.221, 33.485], 40, 25, 0, "center"),
  properties: {
    name: "مقسم المزة S115",
    parcelCode: "S115",
    cadastralZone: "المزة",
    landUse: "residential",
    floors: 6,
  },
  version: 2,
  updatedAt: "2026-11-25T00:00:00Z",
};

const pointFeature: MapFeature = {
  id: "22222222-2222-4222-8222-222222222222",
  layerId: LAYER_ID,
  geometry: { type: "Point", coordinates: [36.2765, 33.5138] },
  properties: { name: "محل الشعلان" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const lineFeature: MapFeature = {
  id: "22222222-2222-4222-8222-222222222223",
  layerId: LAYER_ID,
  geometry: {
    type: "LineString",
    coordinates: [
      [36.27, 33.51],
      [36.28, 33.51],
    ],
  },
  properties: { name: "Street Axis" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

function makeBackOffice(user = editorUser) {
  const mem = new Map<string, string>();
  return new SampleBackOffice(
    () => user,
    {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => void mem.set(k, v),
      removeItem: (k) => void mem.delete(k),
    },
    () => new Date("2026-11-25T10:00:00Z"),
  );
}

const noop = () => {};

beforeAll(async () => {
  storage.set("locale", "en");
  await i18n.changeLanguage("en");
});

describe("PromoteFeatureModal (GP-13 Part 2)", () => {
  it("renders nothing when closed", () => {
    const html = renderToString(
      <PromoteFeatureModal
        open={false}
        feature={cadPolygonFeature}
        layerName={sampleLayer.name}
        canEdit={true}
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );
    expect(html).toBe("");
  });

  it("renders accessible dialog with Brandkit v1.0 tokens and pre-filled CAD parcel fields (EN)", async () => {
    await i18n.changeLanguage("en");
    const html = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={cadPolygonFeature}
        layerName={sampleLayer.name}
        canEdit={true}
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-testid="promote-feature-modal"');
    expect(html).toContain("bg-surface-raised");
    expect(html).toContain("dark:shadow-none");
    expect(html).toContain("bg-surface-sunken");
    expect(html).toContain("text-base");
    expect(html).toContain("bg-primary");
    expect(html).toContain("Create Parcel");
    expect(html).toContain("Create Listing Draft");
    expect(html).toContain('value="S115"');
    expect(html).toContain('value="المزة"');
    expect(html).toContain('data-testid="promote-parcel-submit"');

    // Brandkit v1.0 forbidden tokens check
    expect(html).not.toContain("#1C6B4C");
    expect(html).not.toContain("emerald-");
    expect(html).not.toContain("rose-");
    expect(html).not.toContain("amber-");
    expect(html).not.toContain("slate-900");
  });

  it("renders formal Arabic labels and Western digits when locale is ar", async () => {
    await i18n.changeLanguage("ar");
    const html = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={cadPolygonFeature}
        layerName={sampleLayer.name}
        canEdit={true}
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );

    expect(html).toContain("ترقية المعلم الجغرافي");
    expect(html).toContain("إنشاء مقسم عقاري");
    expect(html).toContain("إنشاء مسودة إعلان");
    expect(html).toContain("م²");
    expect(html).toContain("دونم");
    // Western digits (1,000 or 1000) rather than Eastern Arabic-Indic digits
    expect(html).not.toMatch(/[٠-٩]/);
    await i18n.changeLanguage("en");
  });

  it("renders Listing Draft tab with catalog category/subtype, offer method, and auto-parcel checkbox", async () => {
    await i18n.changeLanguage("en");
    const html = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={cadPolygonFeature}
        layerName={sampleLayer.name}
        canEdit={true}
        initialMode="listing"
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );

    expect(html).toContain('data-testid="promote-listing-panel"');
    expect(html).toContain('data-testid="promote-auto-create-parcel"');
    expect(html).toContain('data-testid="promote-listing-category"');
    expect(html).toContain('data-testid="promote-listing-subtype"');
    expect(html).toContain('data-testid="promote-listing-offer-method"');
    expect(html).toContain('data-testid="promote-listing-submit"');
  });

  it("defaults Point features to Listing Draft mode and flags polygon-required on Parcel tab", async () => {
    await i18n.changeLanguage("en");
    const listingHtml = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={pointFeature}
        canEdit={true}
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );
    expect(listingHtml).toContain('data-testid="promote-listing-panel"');
    expect(listingHtml).toContain("Point location");

    const parcelHtml = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={pointFeature}
        canEdit={true}
        initialMode="parcel"
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );
    expect(parcelHtml).toContain('data-testid="promote-parcel-ineligible"');
    expect(parcelHtml).not.toContain('data-testid="promote-parcel-submit"');
  });

  it("shows ok-subtle linked parcel status when feature already has linkedParcelId", async () => {
    await i18n.changeLanguage("en");
    const linkedFeature: MapFeature = {
      ...cadPolygonFeature,
      linkedParcelId: LINKED_PARCEL_ID,
    };
    const html = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={linkedFeature}
        canEdit={true}
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );

    expect(html).toContain('data-testid="promote-listing-panel"');
    expect(html).toContain('data-testid="promote-listing-linked-status"');
    expect(html).toContain("bg-ok-subtle");
    expect(html).toContain(`/admin/parcels?id=${LINKED_PARCEL_ID}`);
  });

  it("enforces RBAC for read-only users and canEdit=false", async () => {
    await i18n.changeLanguage("en");
    const viewerHtml = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={cadPolygonFeature}
        canEdit={true}
        backOffice={makeBackOffice(observerUser)}
        user={observerUser}
        onClose={noop}
      />,
    );
    expect(viewerHtml).toContain('data-testid="promote-access-denied"');
    expect(viewerHtml).not.toContain('data-testid="promote-parcel-submit"');
    expect(viewerHtml).not.toContain('data-testid="promote-listing-submit"');

    const disabledHtml = renderToString(
      <PromoteFeatureModal
        open={true}
        feature={cadPolygonFeature}
        canEdit={false}
        backOffice={makeBackOffice()}
        user={editorUser}
        onClose={noop}
      />,
    );
    expect(disabledHtml).toContain('data-testid="promote-access-denied"');
  });
});

describe("FeatureInspector — Promote & Linked Parcel wiring", () => {
  const inspectorCallbacks = {
    bufferRadius: 100,
    onClose: noop,
    onEditGeometry: noop,
    onDuplicate: noop,
    onDelete: noop,
    onUpdateProperties: noop,
    onZoomTo: noop,
  };

  it("renders cleanly outside SessionProvider with Promote button for editable polygons and points", async () => {
    await i18n.changeLanguage("en");
    const polyHtml = renderToString(
      <FeatureInspector
        feature={cadPolygonFeature}
        layer={sampleLayer}
        layerName={sampleLayer.name}
        canEdit={true}
        {...inspectorCallbacks}
      />,
    );
    expect(polyHtml).toContain('data-testid="promote-feature-btn"');
    expect(polyHtml).toContain("Promote to Parcel / Listing");

    const pointHtml = renderToString(
      <FeatureInspector
        feature={pointFeature}
        layer={sampleLayer}
        canEdit={true}
        {...inspectorCallbacks}
      />,
    );
    expect(pointHtml).toContain('data-testid="promote-feature-btn"');
  });

  it("hides Promote button for LineString features or when canEdit=false", async () => {
    await i18n.changeLanguage("en");
    const lineHtml = renderToString(
      <FeatureInspector
        feature={lineFeature}
        layer={sampleLayer}
        canEdit={true}
        {...inspectorCallbacks}
      />,
    );
    expect(lineHtml).not.toContain('data-testid="promote-feature-btn"');

    const readOnlyHtml = renderToString(
      <FeatureInspector
        feature={cadPolygonFeature}
        layer={sampleLayer}
        canEdit={false}
        {...inspectorCallbacks}
      />,
    );
    expect(readOnlyHtml).not.toContain('data-testid="promote-feature-btn"');
  });

  it("displays ok-subtle linked-parcel badge with /admin/parcels link and listing CTA when linkedParcelId is set", async () => {
    await i18n.changeLanguage("en");
    const linkedFeature: MapFeature = {
      ...cadPolygonFeature,
      linkedParcelId: LINKED_PARCEL_ID,
    };
    const html = renderToString(
      <FeatureInspector
        feature={linkedFeature}
        layer={sampleLayer}
        canEdit={true}
        {...inspectorCallbacks}
      />,
    );

    expect(html).toContain('data-testid="inspector-linked-parcel-badge"');
    expect(html).toContain("bg-ok-subtle");
    expect(html).toContain(`/admin/parcels?id=${LINKED_PARCEL_ID}`);
    expect(html).toContain('data-testid="promote-feature-btn"');
    expect(html).toContain("Create Listing Draft");
    expect(html).toContain("gis-icon-rtl");
  });
});
