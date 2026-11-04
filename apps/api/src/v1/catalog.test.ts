import { describe, expect, it, vi } from "vitest";
import { catalogSeed } from "@damascus/shared";
import type { Db } from "../db";
import { catalogCache, codeProblem, subtypeUnder } from "./catalog";

const db = {} as Db;

describe("catalog cache", () => {
  it("loads once per TTL and again after clear or a failure", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async () => catalogSeed);
    const cache = catalogCache(load, 60);
    await cache.get(db);
    await cache.get(db);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(61_000);
    await cache.get(db);
    expect(load).toHaveBeenCalledTimes(2);
    cache.clear();
    await cache.get(db);
    expect(load).toHaveBeenCalledTimes(3);

    const failing = catalogCache(
      vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(catalogSeed),
    );
    await expect(failing.get(db)).rejects.toThrow("down");
    await expect(failing.get(db)).resolves.toBe(catalogSeed);
    vi.useRealTimers();
  });
});

describe("code checks", () => {
  it("tells unknown from hidden codes, and lets a record keep a hidden one", () => {
    expect(
      codeProblem(catalogSeed, [
        ["amenity", "elevator"],
        ["title_document", null],
      ]),
    ).toBe(null);
    expect(codeProblem(catalogSeed, [["amenity", "moat"]])).toBe("unknown_code");
    const hidden: [["listing_category", string]] = [["listing_category", "projects_investment"]];
    expect(codeProblem(catalogSeed, hidden)).toBe("hidden_code");
    expect(
      codeProblem(catalogSeed, hidden, new Set(["listing_category:projects_investment"])),
    ).toBe(null);
    expect(subtypeUnder(catalogSeed, "residential", "villa")).toBe(true);
    expect(subtypeUnder(catalogSeed, "residential", "shop")).toBe(false);
  });
});
