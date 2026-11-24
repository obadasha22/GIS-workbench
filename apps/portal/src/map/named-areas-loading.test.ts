import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_NAMED_AREAS } from "../data/fixtures";
import { REFRESH_AFTER_MS } from "./live-read";

const { namedAreas } = vi.hoisted(() => ({ namedAreas: vi.fn() }));
vi.mock("../data", () => ({ portalData: { namedAreas } }));

beforeEach(() => {
  vi.resetModules();
  namedAreas.mockReset();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("named area refresh", () => {
  it("shares concurrent loads but replaces a saved style on a later refresh", async () => {
    const { loadNamedAreas } = await import("./named-areas");
    namedAreas.mockResolvedValueOnce({ areas: SAMPLE_NAMED_AREAS });
    const first = loadNamedAreas();
    expect(loadNamedAreas()).toBe(first);
    await expect(first).resolves.toEqual(SAMPLE_NAMED_AREAS);
    await loadNamedAreas();
    expect(namedAreas).toHaveBeenCalledTimes(1);

    const edited = SAMPLE_NAMED_AREAS.map((area) => ({
      ...area,
      style: { color: "#475569", fill: 0, outline: "none", width: 2, label: true },
    }));
    // A refresh right after the load (the window takes focus) does not ask again.
    await expect(loadNamedAreas(true)).resolves.toEqual(SAMPLE_NAMED_AREAS);
    expect(namedAreas).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(REFRESH_AFTER_MS);
    namedAreas.mockResolvedValueOnce({ areas: edited });
    await expect(loadNamedAreas(true)).resolves.toEqual(edited);
    await expect(loadNamedAreas()).resolves.toEqual(edited);
    expect(namedAreas).toHaveBeenCalledTimes(2);
  });

  it("expires old data and retries failed refreshes", async () => {
    const { loadNamedAreas } = await import("./named-areas");
    namedAreas.mockResolvedValueOnce({ areas: SAMPLE_NAMED_AREAS });
    await loadNamedAreas();
    vi.advanceTimersByTime(5 * 60_000);
    namedAreas.mockRejectedValueOnce(new Error("offline"));
    await expect(loadNamedAreas()).rejects.toThrow("offline");
    namedAreas.mockResolvedValueOnce({ areas: [] });
    await expect(loadNamedAreas()).resolves.toEqual([]);
    expect(namedAreas).toHaveBeenCalledTimes(3);
  });
});
