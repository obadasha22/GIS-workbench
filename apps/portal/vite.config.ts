import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The portal shares the back office's static files (the unpacked basemap and the boundary
// data under apps/web/public). In development they are served from there; the build does not
// copy them, because one Worker serves both apps from one copy (PLATFORM_PLAN, section 3).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: fileURLToPath(new URL("../web/public", import.meta.url)),
  build: { copyPublicDir: false },
  server: { host: "127.0.0.1", port: 5174, strictPort: true },
  preview: { host: "127.0.0.1", port: 4174, strictPort: true },
});
