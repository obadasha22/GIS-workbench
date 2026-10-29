import { configDefaults, defineConfig } from "vitest/config";

// Database tests need a local PostGIS and run separately with `pnpm test:db`.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "**/*.db.test.ts"] },
});
