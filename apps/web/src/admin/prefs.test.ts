import { describe, expect, it } from "vitest";
import { arrangeMenu } from "./AdminLayout";
import { entriesFor } from "./pages";
import { DEFAULT_PREFS, parsePrefs, toggle } from "./prefs";
import { sampleUser } from "./data/testing";

describe("admin prefs", () => {
  it("reads stored prefs and falls back to the defaults", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{not json")).toEqual(DEFAULT_PREFS);
    expect(
      parsePrefs(JSON.stringify({ pinned: ["map", 3], hidden: "x", homeOff: ["recent", "?"] })),
    ).toEqual({ pinned: ["map"], hidden: [], homeOff: ["recent"] });
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });

  it("groups a role's pages, pins first and leaves hidden ones out unless open", () => {
    const entries = entriesFor(sampleUser("admin"));
    expect(entries[0]).toBe("listings");
    const plain = arrangeMenu(entries, DEFAULT_PREFS, "");
    expect(plain.pinned).toEqual([]);
    expect(plain.groups.map((g) => g.id)).toEqual(["listings", "mapData", "people", "setup"]);

    const prefs = {
      pinned: ["areas" as const],
      hidden: ["users" as const, "settings" as const],
      homeOff: [],
    };
    const menu = arrangeMenu(entries, prefs, "");
    expect(menu.pinned).toEqual(["areas"]);
    expect(menu.groups.flatMap((g) => g.entries)).not.toContain("areas");
    expect(menu.groups.flatMap((g) => g.entries)).not.toContain("users");
    expect(arrangeMenu(entries, prefs, "users").groups.flatMap((g) => g.entries)).toContain(
      "users",
    );

    // An agent opens listings only: one group, and no pin for a page it cannot open.
    const agent = arrangeMenu(entriesFor(sampleUser("agent")), { ...prefs, pinned: ["users"] }, "");
    expect(agent).toEqual({ pinned: [], groups: [{ id: "listings", entries: ["listings"] }] });
  });
});
