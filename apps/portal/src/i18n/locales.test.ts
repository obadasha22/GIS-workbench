/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONFIDENCE_LEVELS,
  CURRENCIES,
  MAP_LAYER_KINDS,
  PARCEL_SOURCES,
  SORT_OPTIONS,
} from "@damascus/shared";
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

// Literal keys in t("key") and t(condition ? "a" : "b"); template keys are checked below.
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
    expect(keys.length).toBeGreaterThan(60);
    expect(keys.filter((key) => !defined.has(key))).toEqual([]);
  });

  it("define the keys built from code lists", () => {
    const defined = new Set(leafKeys(en));
    const keys = [
      ...CURRENCIES.flatMap((code) => [`money.${code}`, `filters.currency.${code}`]),
      ...SORT_OPTIONS.filter((sort) => sort !== "distance").map((sort) => `search.sorts.${sort}`),
      ...PARCEL_SOURCES.map((source) => `listing.sources.${source}`),
      ...CONFIDENCE_LEVELS.map((level) => `listing.confidence.${level}`),
      ...MAP_LAYER_KINDS.map((kind) => `map.clientLayers.kinds.${kind}`),
    ];
    expect(keys.filter((key) => !defined.has(key))).toEqual([]);
  });
});
