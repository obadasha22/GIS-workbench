import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogStore, catalogSeed, SAMPLE_CATALOG_KEY } from "@damascus/shared";
import { catalogItemBody, refreshCatalog } from "./catalog";
import { SampleBackOffice } from "./store";
import { testBackOffice, sampleUser } from "./testing";

const create = {
  code: "cold_store",
  label: { ar: "مستودع مبرد", en: "Cold store" },
  parent: "industrial",
  standards: {},
  color: null,
  icon: null,
  inFilters: true,
  position: 99,
};
afterEach(() => catalogStore.set(catalogSeed));

describe("catalog refresh after a committed write", () => {
  it("updates the app snapshot on a successful read", async () => {
    const next = structuredClone(catalogSeed);
    next.version += 1;
    expect(await refreshCatalog(async () => next)).toBe(true);
    expect(catalogStore.get()).toBe(next);
  });
  it("retains the previous snapshot and returns a warning on read failure", async () => {
    const before = catalogStore.get();
    const read = vi.fn().mockRejectedValue(new Error("Offline"));
    expect(await refreshCatalog(read)).toBe(false);
    expect(catalogStore.get()).toBe(before);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("sample catalog and settings follow the API contract", () => {
  it("creates a subtype, persists it for both apps, and records each saved version", async () => {
    const { data, storage } = testBackOffice("supervisor");
    const item = await data.createCatalogItem("listing_subtype", create);
    await data.updateCatalogItem(item.list, item.code, {
      ...catalogItemBody(item),
      color: "#176B50",
    });
    expect((await data.history("catalog_item", item.id)).history.map((x) => x.version)).toEqual([
      1, 2,
    ]);
    expect(
      catalogStore.get().lists.listing_subtype.find((x) => x.code === create.code)?.color,
    ).toBe("#176B50");
    expect(JSON.parse(storage.getItem(SAMPLE_CATALOG_KEY)!).lists.listing_subtype).toContainEqual(
      expect.objectContaining({ code: create.code }),
    );
    const reopened = new SampleBackOffice(() => sampleUser("observer"), storage);
    expect(
      (await reopened.catalogItems("listing_subtype")).items.some((x) => x.code === create.code),
    ).toBe(true);
  });

  it("allows staff to read, only supervisors to edit, and only admins to manage contact", async () => {
    for (const role of ["observer", "editor", "agent", "member"] as const) {
      const { data } = testBackOffice(role);
      if (role === "observer" || role === "editor")
        await expect(data.catalogItems("amenity")).resolves.toBeDefined();
      else await expect(data.catalogItems("amenity")).rejects.toThrow("access_denied");
      await expect(data.createCatalogItem("listing_subtype", create)).rejects.toThrow(
        "access_denied",
      );
      await expect(data.settings()).rejects.toThrow("access_denied");
      await expect(
        data.putSetting("team_phone", { value: "+963944000111", version: 0 }),
      ).rejects.toThrow("access_denied");
    }
    const { data } = testBackOffice("supervisor");
    await expect(data.putSetting("team_phone", { value: null, version: 0 })).rejects.toThrow(
      "access_denied",
    );
  });

  it("refuses fixed codes, duplicates and missing subtype parents", async () => {
    const { data } = testBackOffice("admin");
    await expect(data.createCatalogItem("deal_type", { ...create, parent: null })).rejects.toThrow(
      "fixed_list",
    );
    await expect(
      data.createCatalogItem("listing_subtype", { ...create, parent: "missing" }),
    ).rejects.toThrow("bad_parent");
    await data.createCatalogItem("listing_subtype", create);
    await expect(data.createCatalogItem("listing_subtype", create)).rejects.toThrow("code_taken");
    const item = (await data.catalogItems("deal_type")).items[0]!;
    await expect(
      data.updateCatalogItem(item.list, item.code, { ...catalogItemBody(item), hidden: true }),
    ).rejects.toThrow("fixed_list");
  });

  it("requires confirmation to hide a used code, retaining its old label", async () => {
    const { data } = testBackOffice("supervisor");
    const item = (await data.catalogItems("listing_category")).items.find((x) => x.usage > 0)!;
    const body = { ...catalogItemBody(item), hidden: true };
    await expect(data.updateCatalogItem(item.list, item.code, body)).rejects.toThrow("code_in_use");
    await data.updateCatalogItem(item.list, item.code, { ...body, confirmHidden: true });
    expect(
      catalogStore.get().lists.listing_category.find((x) => x.code === item.code),
    ).toMatchObject({ deprecated: true, label: item.label });
  });

  it("refuses stale edits and reorders without changing any entries", async () => {
    const { data } = testBackOffice("supervisor");
    const item = await data.createCatalogItem("listing_subtype", create);
    await data.updateCatalogItem(item.list, item.code, catalogItemBody(item));
    await expect(
      data.updateCatalogItem(item.list, item.code, catalogItemBody(item)),
    ).rejects.toThrow("conflict");
    const before = (await data.catalogItems(item.list)).items;
    const stale = before.map(({ code, version }) => ({
      code,
      version: code === item.code ? 1 : version,
    }));
    await expect(data.orderCatalog(item.list, { items: stale.reverse() })).rejects.toThrow(
      "conflict",
    );
    expect((await data.catalogItems(item.list)).items).toEqual(before);
    await expect(data.orderCatalog(item.list, { items: [] })).rejects.toThrow("invalid_input");
  });

  it("reorders atomically, updates the client catalog and writes history", async () => {
    const { data } = testBackOffice("admin");
    const items = (await data.catalogItems("listing_category")).items;
    await data.orderCatalog("listing_category", {
      items: items
        .slice()
        .reverse()
        .map(({ code, version }) => ({ code, version })),
    });
    const ordered = (await data.catalogItems("listing_category")).items;
    expect(ordered.map((x) => x.code)).toEqual(
      items
        .slice()
        .reverse()
        .map((x) => x.code),
    );
    expect(catalogStore.get().lists.listing_category.map((x) => x.code)).toEqual(
      ordered.map((x) => x.code),
    );
    expect((await data.history("catalog_item", items[0]!.id)).history).toHaveLength(1);
  });

  it("validates contact numbers, rejects stale updates and supports clearing", async () => {
    const { data } = testBackOffice("admin");
    await expect(
      data.putSetting("team_phone", { value: "0944000111", version: 0 }),
    ).rejects.toThrow("invalid_input");
    const saved = await data.putSetting("team_phone", { value: "+963944000111", version: 0 });
    await expect(
      data.putSetting("team_phone", { value: "+963944000222", version: 0 }),
    ).rejects.toThrow("conflict");
    expect((await data.settings())[0]?.value).toBe(saved.value);
    await data.putSetting("team_phone", { value: null, version: saved.version });
    expect((await data.settings())[0]?.value).toBeNull();
    data.reset();
    expect(await data.settings()).toEqual([]);
  });
});
