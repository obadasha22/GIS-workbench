import { defineConfig, devices } from "@playwright/test";
const hostedUrl = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  workers: 2,
  use: {
    baseURL: hostedUrl ?? "http://127.0.0.1:5173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["iPhone 13"], browserName: "chromium" } },
  ],
  webServer: hostedUrl
    ? undefined
    : {
        command: "pnpm --filter @damascus/web dev",
        url: "http://127.0.0.1:5173",
        reuseExistingServer: true,
        timeout: 120_000,
        env: { VITE_BASE: "/" },
      },
});

