import { defineConfig } from "vitest/config";

// `pnpm db:up` first. The files share one database, so they run one at a time.
export default defineConfig({
  test: { include: ["src/**/*.db.test.ts"], fileParallelism: false },
});
