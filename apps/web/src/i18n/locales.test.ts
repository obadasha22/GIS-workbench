/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLACE_KINDS } from "@damascus/shared";
import ar from "./locales/ar.json";
import en from "./locales/en.json";

const srcRoot = new URL("../", import.meta.url);

function leafKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

function sourceFiles(dir: URL): URL[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return sourceFiles(new URL(`${entry.name}/`, dir));
    const isSource = /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name);
    return isSource ? [new URL(entry.name, dir)] : [];
  });
}

// Literal keys in t("key") and t(condition ? "a" : "b"); template keys are checked at runtime.
function usedKeys(): string[] {
  const keys = new Set<string>();
  for (const file of sourceFiles(srcRoot)) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bt\(\s*["']([\w.]+)["']/g)) keys.add(match[1]!);
    for (const match of source.matchAll(
      /\bt\([^()"'`]*\?\s*["']([\w.]+)["']\s*:\s*["']([\w.]+)["']/g,
    )) {
      keys.add(match[1]!);
      keys.add(match[2]!);
    }
  }
  return [...keys].sort();
}

describe("locales", () => {
  it("define the same keys in Arabic and English", () => {
    expect(leafKeys(ar).sort()).toEqual(leafKeys(en).sort());
  });

  it("define every literal key the interface uses", () => {
    const defined = new Set(leafKeys(en));
    const keys = usedKeys();
    expect(keys.length).toBeGreaterThan(50);
    expect(keys.filter((key) => !defined.has(key))).toEqual([]);
  });

  it("name every searchable place kind and source", () => {
    const defined = new Set(leafKeys(en));
    const keys = [
      ...PLACE_KINDS.map((kind) => `search.kinds.${kind}`),
      ...["ocha", "geonames", "overture"].map((source) => `search.sources.${source}`),
    ];
    expect(keys.filter((key) => !defined.has(key))).toEqual([]);
    // OpenStreetMap is named in the map credits, not on each card.
    expect(defined.has("search.sources.osm")).toBe(false);
    expect(Object.keys(en.search.kinds)).toHaveLength(PLACE_KINDS.length);
  });
});
