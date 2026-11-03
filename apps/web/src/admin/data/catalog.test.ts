import { afterEach, describe, expect, it } from "vitest";
import { catalogSeed, catalogStore, subtypesOf } from "@damascus/shared";
import { catalogUpdate } from "../catalog-form";
import { buildCatalog, seedRows } from "./catalog-sample";
import { SampleBackOffice } from "./store";
import { memoryStorage, sampleUser, testBackOffice } from "./testing";

const label = { ar: "مستودع تبريد", en: "Cold store" };
const subtype = (code = "cold_store") => ({
  code,
  label,
  parent: "industrial",
  standards: {},
  color: null,
  icon: null,
  inFilters: true,
  position: 10,
});

afterEach(() => catalogStore.set(catalogSeed));

describe("category manager (sample mode)", () => {
  it("builds the seed back from its rows", () => {
    const rows = seedRows(catalogSeed);
    expect(buildCatalog(rows).lists).toEqual(catalogSeed.lists);
  });

  it("lists entries in order with their usage", async () => {
    const { data } = testBackOffice("observer");
    const page = await data.catalogList("listing_category");
    expect(page.fixed).toBe(false);
    expect(page.items.map((item) => item.code)).toEqual(
      catalogSeed.lists.listing_category.map((entry) => entry.code),
    );
    expect(page.items.some((item) => item.usage > 0)).toBe(true);
    expect((await data.catalogList("deal_type")).fixed).toBe(true);
  });

  it("adds a subtype that forms see at once, with a history entry", async () => {
    const { data } = testBackOffice("supervisor");
    const item = await data.createCatalogItem("listing_subtype", subtype());
    expect(item).toMatchObject({ code: "cold_store", version: 1, usage: 0, hidden: false });
    expect(subtypesOf(catalogStore.get(), "industrial")).toContain("cold_store");
    const log = await data.history("catalog_item", item.id);
    expect(log.history.map((entry) => entry.version)).toEqual([1]);
    await expect(data.createCatalogItem("listing_subtype", subtype())).rejects.toThrow(
      "code_taken",
    );
    await expect(
      data.createCatalogItem("listing_subtype", { ...subtype("orphan"), parent: "nowhere" }),
    ).rejects.toThrow("bad_parent");
  });

  it("keeps fixed lists to labels", async () => {
    const { data } = testBackOffice("admin");
    await expect(
      data.createCatalogItem("deal_type", { ...subtype("swap"), parent: null }),
    ).rejects.toThrow("fixed_list");
    const [sale] = (await data.catalogList("deal_type")).items;
    const renamed = await data.updateCatalogItem(
      "deal_type",
      sale!.code,
      catalogUpdate(sale!, { label: { ar: "بيع نهائي", en: "Outright sale" } }),
    );
    expect(renamed.version).toBe(2);
    await expect(
      data.updateCatalogItem(
        "deal_type",
        sale!.code,
        catalogUpdate(renamed, { hidden: true, confirmHidden: true }),
      ),
    ).rejects.toThrow("fixed_list");
  });

  it("asks before hiding a used code and refuses a stale version", async () => {
    const { data } = testBackOffice("supervisor");
    const used = (await data.catalogList("listing_category")).items.find((i) => i.usage > 0)!;
    const change = catalogUpdate(used, { hidden: true });
    await expect(data.updateCatalogItem("listing_category", used.code, change)).rejects.toThrow(
      "code_in_use",
    );
    const hidden = await data.updateCatalogItem("listing_category", used.code, {
      ...change,
      confirmHidden: true,
    });
    expect(hidden.hidden).toBe(true);
    expect(
      catalogStore.get().lists.listing_category.find((e) => e.code === used.code)?.deprecated,
    ).toBe(true);
    await expect(
      data.updateCatalogItem("listing_category", used.code, { ...change, hidden: false }),
    ).rejects.toThrow("conflict");
  });

  it("refuses edits below supervisor and keeps edits across a reload", async () => {
    const storage = memoryStorage();
    const { data, as } = testBackOffice("editor", storage);
    await expect(data.createCatalogItem("listing_subtype", subtype())).rejects.toThrow(
      "access_denied",
    );
    as("supervisor");
    await data.createCatalogItem("listing_subtype", subtype());
    catalogStore.set(catalogSeed);
    const reloaded = new SampleBackOffice(() => sampleUser("observer"), storage);
    const page = await reloaded.catalogList("listing_subtype");
    expect(page.items.some((item) => item.code === "cold_store")).toBe(true);
    expect(subtypesOf(catalogStore.get(), "industrial")).toContain("cold_store");
    reloaded.reset();
    expect(catalogStore.get()).toBe(catalogSeed);
  });
});

describe("team settings (sample mode)", () => {
  it("lets an admin set and change the team's numbers with versions", async () => {
    const { data, as } = testBackOffice("admin");
    expect(await data.settings()).toEqual([]);
    const phone = await data.putSetting("team_phone", { value: "+963112223344", version: 0 });
    expect(phone.version).toBe(1);
    await expect(
      data.putSetting("team_phone", { value: "+963112223355", version: 0 }),
    ).rejects.toThrow("conflict");
    await expect(
      data.putSetting("team_phone", { value: "0112223344", version: 1 }),
    ).rejects.toThrow("invalid_input");
    const cleared = await data.putSetting("team_phone", { value: null, version: 1 });
    expect(cleared).toMatchObject({ value: null, version: 2 });
    as("supervisor");
    await expect(data.settings()).rejects.toThrow("access_denied");
  });
});
