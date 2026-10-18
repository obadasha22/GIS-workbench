import {
  mapSchema,
  layerSchema,
  featureSchema,
  type MapData,
  type LayerInput,
  type FeatureInput,
} from "@damascus/shared";
import { authClient } from "./auth-client";

export class MapApiError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
async function request(path: string, input?: unknown): Promise<unknown> {
  const base = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, "");
  const { data, error } = await authClient.token();
  if (error || !data?.token) throw new MapApiError("access_denied");
  let response: Response;
  try {
    response = await fetch(`${base}/api/${path}`, {
      method: input === undefined ? "GET" : "PUT",
      headers: {
        Authorization: `Bearer ${data.token}`,
        ...(input === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch {
    throw new MapApiError("connection_failed");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : "storage_unavailable";
    throw new MapApiError(code);
  }
  return body;
}
export const mapApi = {
  async load(): Promise<MapData> {
    return mapSchema.parse(await request("map"));
  },
  async saveLayer(id: string, input: LayerInput) {
    return layerSchema.parse(await request(`layers/${id}`, input));
  },
  async saveFeature(id: string, input: FeatureInput) {
    return featureSchema.parse(await request(`features/${id}`, input));
  },
};
export function mapError(error: unknown): string {
  return error instanceof MapApiError ? error.code : "storage_unavailable";
}
