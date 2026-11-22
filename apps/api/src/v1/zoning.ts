import type { Hono } from "hono";
import plan101 from "@damascus/shared/data/zoning-plan-101.json";
import { zoningPlanSchema } from "@damascus/shared";
import type { Access, V1Env } from "./app";

// The zoning plans (مخطط تنظيمي) extracted from the councils' CAD files (docs/zoning/RULEBOOK.md),
// shipped with the Worker rather than as a public static file: the platform is closed, so only
// staff read them. Parsed once, so a malformed file fails the first request, not a map.

let plans: ReturnType<typeof zoningPlanSchema.parse>[] | undefined;
function zoningPlans() {
  plans ??= [zoningPlanSchema.parse(plan101)];
  return plans;
}

export function zoningRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/zoning", access("staff_read"), (c) => {
    // A new extraction ships with a new Worker; no edge or browser copy should outlive it.
    c.header("Cache-Control", "private, no-store");
    return c.json({ plans: zoningPlans() });
  });
}
