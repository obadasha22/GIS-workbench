import { describe, expect, it } from "vitest";
import { BackOfficeError, sampleTables } from "./store";
import { memoryStorage, sampleUser, testBackOffice } from "./testing";
import { pagesFor } from "../pages";

describe("sample back office", () => {
  it("loads every sample record through the contract schemas", () => {
    const tables = sampleTables();
    expect(tables.parcels).toHaveLength(6);
    expect(tables.listings).toHaveLength(8);
    expect(tables.rights.length).toBeGreaterThan(0);
  });

  it("shows agents only their own listings and staff all of them", async () => {
    const { data, as } = testBackOffice("agent");
    const own = await data.listings();
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((l) => l.authorId === "sample-agent-1")).toBe(true);
    as("editor");
    expect(await data.listings()).toHaveLength(8);
    expect(await data.listings("draft")).toHaveLength(1);
  });

  it("refuses parcels below editor and everything without a user", async () => {
    const { data, as } = testBackOffice("agent");
    await expect(data.parcels()).rejects.toEqual(new BackOfficeError("access_denied"));
    as(null);
    await expect(data.me()).rejects.toThrow("access_denied");
    as("editor");
    expect(await data.parcels()).toHaveLength(6);
  });

  it("starts again from the sample data on reset or unreadable storage", async () => {
    const storage = memoryStorage();
    storage.setItem("admin.sampleData.v1", "{not json");
    const { data } = testBackOffice("admin", storage);
    expect(await data.parcels()).toHaveLength(6);
    data.reset();
    expect(storage.items.size).toBe(0);
  });
});

describe("admin pages by role", () => {
  it("opens more pages the higher the role", () => {
    expect(pagesFor(null)).toEqual([]);
    expect(pagesFor(sampleUser("member"))).toEqual([]);
    expect(pagesFor(sampleUser("agent"))).toEqual(["listings"]);
    // The observer reads what staff read, and reviews nothing.
    expect(pagesFor(sampleUser("observer"))).toEqual(["listings", "parcels"]);
    expect(pagesFor(sampleUser("editor"))).toEqual(["listings", "parcels"]);
    expect(pagesFor(sampleUser("supervisor"))).toEqual(["listings", "parcels", "review"]);
    expect(pagesFor(sampleUser("admin"))).toEqual(["listings", "parcels", "review"]);
  });
});
