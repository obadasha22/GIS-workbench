/// <reference types="vite/client" />

interface Window {
  /** Development-only handle used by the E2E tests to inspect the rendered map. */
  __gisMap?: import("maplibre-gl").Map;
}
