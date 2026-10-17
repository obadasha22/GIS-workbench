import { Hono } from "hono";
import { DEFAULT_LOCALE } from "@damascus/shared";

const app = new Hono();

app.get("/healthz", (c) =>
  c.json({ ok: true, service: "damascus-api", locale: DEFAULT_LOCALE, time: new Date().toISOString() }),
);

export default app;
