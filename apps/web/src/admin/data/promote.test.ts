import { describe, expect, it, vi } from "vitest";
import type { MapFeature } from "@damascus/shared";
import { buildExactRectangle } from "../../map/cogo";
import { SampleBackOffice, sampleUsers } from "./store";
import {
  extractFeaturePromoteDefaults,
  normalizeParcelNumber,
  promoteFeatureToListingDraft,
  promoteFeatureToParcel,
  PromoteError,
  type PromoteDependencies,
} from "./promote";

const LAYER_ID = "11111111-1111-4111-8111-111111111111";

// Unoccupied Damascus coordinates (far from fixture parcels to avoid accidental overlap)
const MEZZEH_PLOT_A = buildExactRectangle([36.221, 33.485], 40, 25, 0, "center");
const MEZZEH_PLOT_B = buildExactRectangle([36.225, 33.485], 50, 30, 0, "center");
const MEZZEH_PLOT_C = buildExactRectangle([36.229, 33.485], 35, 20, 0, "center");

const editorUser = sampleUsers.find((u) => u.role === "editor")!;
const observerUser = sampleUsers.find((u) => u.role === "observer")!;

function createSampleBackOffice(user = editorUser) {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  return new SampleBackOffice(
    () => user,
    storage,
    () => new Date("2026-11-25T10:00:00Z"),
  );
}

function makeFeature(overrides: Partial<MapFeature> = {}): MapFeature {
  return {
    id: "22222222-2222-4222-8222-222222222221",
    layerId: LAYER_ID,
    geometry: MEZZEH_PLOT_A,
    properties: {
      name: "مقسم المزة S115",
      parcelCode: "S115",
      cadastralZone: "المزة",
      zoningCode: "R-1",
      landUse: "residential",
      floors: 6,
    },
    version: 3,
    updatedAt: "2026-11-25T00:00:00Z",
    ...overrides,
  };
}

describe("promote.ts — GIS Feature -> Parcel / Listing Promotion Service", () => {
  describe("normalizeParcelNumber", () => {
    it("accepts ASCII and Arabic-Indic registry parcel numbers and rejects CAD alpha codes", () => {
      expect(normalizeParcelNumber("1234")).toBe("1234");
      expect(normalizeParcelNumber("1234/5")).toBe("1234/5");
      expect(normalizeParcelNumber("١٢٣٤ / ٥")).toBe("1234/5");
      expect(normalizeParcelNumber("S115")).toBeNull();
      expect(normalizeParcelNumber("   ")).toBeNull();
    });
  });

  describe("extractFeaturePromoteDefaults", () => {
    it("extracts CAD parcelCode, Karney area, centroid, and inferred listing category from a polygon", () => {
      const feature = makeFeature();
      const defaults = extractFeaturePromoteDefaults(feature, "مخطط المزة 101");

      expect(defaults.canCreateParcel).toBe(true);
      expect(defaults.canCreateListing).toBe(true);
      expect(defaults.parcelEligibilityReason).toBeNull();
      expect(defaults.listingEligibilityReason).toBeNull();
      expect(defaults.parcelCode).toBe("S115");
      expect(defaults.parcelNumber).toBeNull();
      expect(defaults.cadastralZone).toBe("المزة");
      expect(defaults.titleAr).toBe("مقسم المزة S115");
      expect(defaults.titleEn).toBe("Parcel S115");
      expect(defaults.landUse).toBe("residential");
      expect(defaults.floors).toBe(6);
      expect(defaults.source).toBe("import");
      expect(defaults.category).toBe("residential");
      expect(defaults.subtype).toBe("residential_building");
      // 40m x 25m rectangle -> ~1000 m² (1.0 dunum)
      expect(defaults.areaSqM).toBeGreaterThan(990);
      expect(defaults.areaSqM).toBeLessThan(1010);
      expect(defaults.dunums).toBeCloseTo(1, 1);
      expect(defaults.centroid).not.toBeNull();
      expect(defaults.locationPoint?.type).toBe("Point");
      expect(defaults.areaGeometry?.type).toBe("Polygon");
    });

    it("extracts numeric parcelNumber when parcelCode is numeric", () => {
      const feature = makeFeature({
        properties: { parcelCode: "4521/3", cadastralZone: "كفرسوسة" },
      });
      const defaults = extractFeaturePromoteDefaults(feature);
      expect(defaults.parcelNumber).toBe("4521/3");
      expect(defaults.titleAr).toBe("مقسم 4521/3");
    });

    it("marks Point features as listing-only (not parcel-eligible)", () => {
      const pointFeature = makeFeature({
        geometry: { type: "Point", coordinates: [36.2765, 33.5138] },
        properties: { name: "شقة المالكي", areaM2: 180 },
      });
      const defaults = extractFeaturePromoteDefaults(pointFeature);

      expect(defaults.canCreateParcel).toBe(false);
      expect(defaults.parcelEligibilityReason).toBe("polygon_required");
      expect(defaults.canCreateListing).toBe(true);
      expect(defaults.areaSqM).toBe(180);
      expect(defaults.centroid).toEqual([36.2765, 33.5138]);
    });

    it("marks LineString features as ineligible for both parcel and listing", () => {
      const lineFeature = makeFeature({
        geometry: {
          type: "LineString",
          coordinates: [
            [36.27, 33.51],
            [36.28, 33.51],
          ],
        },
      });
      const defaults = extractFeaturePromoteDefaults(lineFeature);

      expect(defaults.canCreateParcel).toBe(false);
      expect(defaults.parcelEligibilityReason).toBe("polygon_required");
      expect(defaults.canCreateListing).toBe(false);
      expect(defaults.listingEligibilityReason).toBe("point_or_polygon_required");
    });

    it("flags out-of-region polygons cleanly", () => {
      const outsidePoly = buildExactRectangle([10.0, 48.0], 40, 25, 0, "center");
      const defaults = extractFeaturePromoteDefaults(makeFeature({ geometry: outsidePoly }));

      expect(defaults.canCreateParcel).toBe(false);
      expect(defaults.parcelEligibilityReason).toBe("outside_region");
      expect(defaults.canCreateListing).toBe(false);
      expect(defaults.listingEligibilityReason).toBe("outside_region");
    });
  });

  describe("promoteFeatureToParcel", () => {
    it("creates a draft parcel in SampleBackOffice and persists linkedParcelId via saveFeature", async () => {
      const data = createSampleBackOffice(editorUser);
      const feature = makeFeature({ geometry: MEZZEH_PLOT_A });
      const savedFeatureSpy = vi.fn(async (id: string, input) => ({
        ...input,
        id,
        version: input.version + 1,
        updatedAt: "2026-11-25T10:00:00Z",
      }));
      const changed = vi.fn();

      const deps: PromoteDependencies = {
        data,
        saveFeature: savedFeatureSpy,
        changed,
        user: editorUser,
      };

      const result = await promoteFeatureToParcel(deps, feature, {
        parcelCode: "S115",
        cadastralZone: "المزة",
        titleAr: "مقسم المزة S115",
        ownerKind: "state",
        zoningNotes: "سكن حديث 6 طوابق",
      });

      expect(result.parcel.status).toBe("draft");
      expect(result.parcel.cadastralZone).toBe("المزة");
      expect(result.parcel.legalClass).toBe("amiri");
      expect(result.parcel.notes).toContain("CAD Parcel Code: S115");
      expect(result.parcel.notes).toContain("سكن حديث 6 طوابق");
      expect(result.parcelUrl).toBe("/admin/parcels");
      expect(result.parcelDetailUrl).toContain(`/admin/parcels?id=${result.parcelId}`);
      expect(result.featureLinked).toBe(true);
      expect(result.updatedFeature?.linkedParcelId).toBe(result.parcelId);
      expect(changed).toHaveBeenCalledTimes(1);

      expect(savedFeatureSpy).toHaveBeenCalledTimes(1);
      const [calledId, calledInput] = savedFeatureSpy.mock.calls[0]!;
      expect(calledId).toBe(feature.id);
      expect(calledInput.linkedParcelId).toBe(result.parcelId);
      expect(calledInput.version).toBe(feature.version);

      // Verify persisted in SampleBackOffice
      const stored = await data.parcel(result.parcelId);
      expect(stored.id).toBe(result.parcelId);
    });

    it("falls back to onUpdateProperties when saveFeature is omitted", async () => {
      const data = createSampleBackOffice(editorUser);
      const feature = makeFeature({ geometry: MEZZEH_PLOT_B });
      const onUpdateProperties = vi.fn();

      const result = await promoteFeatureToParcel(
        { data, onUpdateProperties, user: editorUser },
        feature,
        { parcelCode: "2040/1", cadastralZone: "المالكي" },
      );

      expect(result.parcel.parcelNumber).toBe("2040/1");
      expect(result.featureLinked).toBe(true);
      expect(onUpdateProperties).toHaveBeenCalledWith(
        expect.objectContaining({ linkedParcelId: result.parcelId }),
      );
    });

    it("requires cadastralZone when a numeric parcelNumber is supplied", async () => {
      const data = createSampleBackOffice(editorUser);
      const feature = makeFeature({
        geometry: MEZZEH_PLOT_B,
        properties: { parcelCode: "2040/1" },
      });

      await expect(
        promoteFeatureToParcel({ data, user: editorUser }, feature, {
          parcelCode: "2040/1",
          cadastralZone: "",
        }),
      ).rejects.toMatchObject({ code: "zone_required" });
    });

    it("rejects overlapping parcels with parcel_overlap", async () => {
      const data = createSampleBackOffice(editorUser);
      const feature = makeFeature({ geometry: MEZZEH_PLOT_A });

      await promoteFeatureToParcel({ data, user: editorUser }, feature, {
        cadastralZone: "المزة",
      });

      await expect(
        promoteFeatureToParcel({ data, user: editorUser }, feature, {
          cadastralZone: "المزة",
        }),
      ).rejects.toMatchObject({ code: "parcel_overlap" });
    });

    it("rejects viewer users with access_denied", async () => {
      const data = createSampleBackOffice(observerUser);
      const feature = makeFeature({ geometry: MEZZEH_PLOT_A });

      await expect(
        promoteFeatureToParcel({ data, user: observerUser }, feature, {
          cadastralZone: "المزة",
        }),
      ).rejects.toMatchObject({ code: "access_denied" });
    });

    it("rejects Point features with polygon_required", async () => {
      const data = createSampleBackOffice(editorUser);
      const pointFeature = makeFeature({
        geometry: { type: "Point", coordinates: [36.2765, 33.5138] },
      });

      await expect(
        promoteFeatureToParcel({ data, user: editorUser }, pointFeature),
      ).rejects.toBeInstanceOf(PromoteError);
    });
  });

  describe("promoteFeatureToListingDraft", () => {
    it("reuses existing linkedParcelId and creates a draft listing returning /admin/listings", async () => {
      const data = createSampleBackOffice(editorUser);
      const existingParcel = (await data.parcels())[0]!;
      const feature = makeFeature({
        geometry: MEZZEH_PLOT_A,
        linkedParcelId: existingParcel.id,
      });
      const saveFeature = vi.fn();

      const result = await promoteFeatureToListingDraft(
        {
          data,
          saveFeature,
          user: editorUser,
          now: () => new Date("2026-11-25T10:00:00Z"),
        },
        feature,
        {
          titleAr: "أرض استثمارية في المزة",
          titleEn: "Investment plot in Mezzeh",
          category: "land_agricultural",
          subtype: "building_plot",
          dealType: "sale",
          offerMethod: "auction",
          offerDeadline: "2026-12-20",
          ownerKind: "state",
          contactPhone: "0944 123 456",
        },
      );

      expect(result.parcelId).toBe(existingParcel.id);
      expect(result.parcel).toBeUndefined();
      expect(saveFeature).not.toHaveBeenCalled();
      expect(result.listing.status).toBe("draft");
      expect(result.listing.parcelId).toBe(existingParcel.id);
      expect(result.listing.title).toEqual({
        ar: "أرض استثمارية في المزة",
        en: "Investment plot in Mezzeh",
      });
      expect(result.listing.offerMethod).toBe("auction");
      expect(result.listing.offerDeadline).toBe("2026-12-20T20:59:00Z");
      expect(result.listing.contact.phone).toBe("+963944123456");
      expect(result.listingUrl).toBe("/admin/listings");
      expect(result.listingDetailUrl).toBe(`/admin/listings/${result.listingId}`);
    });

    it("creates & links a parcel first when createParcelIfMissing is true on an unlinked polygon", async () => {
      const data = createSampleBackOffice(editorUser);
      const feature = makeFeature({ geometry: MEZZEH_PLOT_C, linkedParcelId: null });
      const saveFeature = vi.fn(async (id: string, input) => ({
        ...input,
        id,
        version: input.version + 1,
        updatedAt: "2026-11-25T10:00:00Z",
      }));

      const result = await promoteFeatureToListingDraft(
        {
          data,
          saveFeature,
          user: editorUser,
          now: () => new Date("2026-11-25T10:00:00Z"),
        },
        feature,
        {
          titleAr: "مقسم سكني جاهز",
          createParcelIfMissing: true,
          dealType: "rent",
          rentPeriod: "year",
        },
      );

      expect(result.parcelId).toBeTruthy();
      expect(result.parcel?.id).toBe(result.parcelId);
      expect(result.listing.parcelId).toBe(result.parcelId);
      expect(result.listing.dealType).toBe("rent");
      expect(result.listing.rentPeriod).toBe("year");
      expect(result.featureLinked).toBe(true);
      expect(saveFeature).toHaveBeenCalledTimes(1);
    });

    it("creates a standalone listing draft for a Point feature without creating a parcel", async () => {
      const data = createSampleBackOffice(editorUser);
      const pointFeature = makeFeature({
        geometry: { type: "Point", coordinates: [36.2765, 33.5138] },
        properties: { name: "محل تجاري في الشعلان" },
        linkedParcelId: null,
      });

      const result = await promoteFeatureToListingDraft(
        { data, user: editorUser, now: () => new Date("2026-11-25T10:00:00Z") },
        pointFeature,
        {
          category: "commercial",
          subtype: "shop",
          areaM2: 65,
          createParcelIfMissing: true,
        },
      );

      expect(result.parcelId).toBeNull();
      expect(result.listing.areaM2).toBe(65);
      expect(result.listing.location.coordinates).toEqual([36.2765, 33.5138]);
      expect(result.listingUrl).toBe("/admin/listings");
    });

    it("rejects Point listing drafts without a positive area", async () => {
      const data = createSampleBackOffice(editorUser);
      const pointFeature = makeFeature({
        geometry: { type: "Point", coordinates: [36.2765, 33.5138] },
        properties: { name: "نقطة بدون مساحة" },
      });

      await expect(
        promoteFeatureToListingDraft({ data, user: editorUser }, pointFeature),
      ).rejects.toMatchObject({ code: "area_required" });
    });

    it("rejects malformed contact phone numbers", async () => {
      const data = createSampleBackOffice(editorUser);
      const feature = makeFeature({ geometry: MEZZEH_PLOT_A });

      await expect(
        promoteFeatureToListingDraft({ data, user: editorUser }, feature, {
          contactPhone: "abc-123",
        }),
      ).rejects.toMatchObject({ code: "phone_invalid" });
    });
  });
});
