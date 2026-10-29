import { describe, expect, it } from "vitest";
import worker, { app } from "./index";

describe("GET /healthz", () => {
  it("returns ok", async () => {
    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("damascus-api");
  });

  it("reports database unavailability without bindings", async () => {
    const res = await app.request("/healthz/db");
    expect(res.status).toBe(503);
  });
});

describe("scheduled", () => {
  it("does nothing without a database", async () => {
    await expect(worker.scheduled({ scheduledTime: Date.now() }, {} as never)).resolves.toBe(
      undefined,
    );
  });
});
