import { z } from "zod";

export const LOCALES = ["ar", "en"] as const;
export const DEFAULT_LOCALE = "ar" as const;

export const localeSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof localeSchema>;
export * from "./map";
export * from "./search";
export * from "./realestate";
export * from "./catalog";
export * from "./places/place-search";
export * from "./zoning";
export * from "./crs";
