import { test, expect, goToCoordinates } from "./fixtures";

test("public Damascus and Rif workspace, drawing, local persistence and legacy routes", async ({
  page,
}) => {
  const failures: string[] = [];
  const authRequests: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });
  page.on("request", (request) => {
    if (/neonauth|\/api\//.test(request.url())) authRequests.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByTestId("map-workspace")).toBeVisible();
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-scope", "damascus-rif");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByTestId("lang-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await goToCoordinates(page);
  await page.getByTestId("draw-Point").click();
  const canvas = page.locator(".maplibregl-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Map canvas missing");
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await page.getByTestId("feature-name").fill("GIS test point");
  await page.getByTestId("feature-save").click();
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  await page.goto("/login");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  await page.getByRole("button", { name: "All Damascus & Rif", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(authRequests).toEqual([]);
  expect(failures).toEqual([]);
  await page.screenshot({
    path: test.info().outputPath("damascus-rif-workspace.png"),
    fullPage: true,
  });
});

test("GeoJSON import previews, preserves fields, rejects foreign data and supports undo", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("lang-toggle").click();
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  const feature = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [36.298, 33.5138] },
    properties: { name: "Import test", count: 12, enabled: true },
  };
  const upload = async (data: unknown) =>
    page.locator('input[type="file"]').setInputFiles({
      name: "test.geojson",
      mimeType: "application/geo+json",
      buffer: Buffer.from(JSON.stringify({ type: "FeatureCollection", features: [data] })),
    });
  await upload(feature);
  await expect(page.getByRole("heading", { name: "Features (0)", exact: true })).toBeVisible();
  await expect(
    page.getByText("Preview: add 1 features. Existing work will be kept.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add features", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Data table", exact: true }).click();
  await expect(page.locator("table")).toContainText('"count": 12');
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Features (0)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  const alert = page.getByTestId("panel-error");
  await upload({ ...feature, geometry: { type: "Point", coordinates: [0, 0] } });
  await expect(alert).toContainText(
    "Feature 1 lies outside the Damascus and Rif Dimashq governorates",
  );
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  // The message stays until dismissed.
  await alert.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(alert).toHaveCount(0);
  // Homs is in Syria but outside both governorates.
  await upload({ ...feature, geometry: { type: "Point", coordinates: [36.7134, 34.7268] } });
  await expect(alert).toContainText(
    "Feature 1 lies outside the Damascus and Rif Dimashq governorates",
  );
  await expect(page.getByText(/^Preview: add/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  // Too many features names the limit, not "invalid"; a new file replaces the old message.
  await page.locator('input[type="file"]').setInputFiles({
    name: "many.geojson",
    mimeType: "application/geo+json",
    buffer: Buffer.from(
      JSON.stringify({ type: "FeatureCollection", features: Array(1200).fill(feature) }),
    ),
  });
  await expect(alert).toContainText("This file has 1,200 features");
  await expect(alert).toContainText("1,000-feature limit");
  await expect(alert).not.toContainText("lies outside");
  // A feature with nested attributes is named by its position in the file.
  await upload({ ...feature, properties: { name: "Nested", tags: { a: 1 } } });
  await expect(alert).toContainText("Feature 1: attributes must be text");
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
});

test("rectangle, circle and freehand save as measurable polygons", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByTestId("lang-toggle").click();
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  for (const [index, kind] of ["Rectangle", "Circle", "Freehand"].entries()) {
    await goToCoordinates(page);
    await page.getByTestId(`draw-${kind}`).click();
    const canvas = page.locator(".maplibregl-canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Map missing");
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    if (kind === "Freehand") {
      await page.mouse.move(x - 25, y - 25);
      await page.mouse.down();
      await page.mouse.move(x + 25, y - 25, { steps: 15 });
      await page.mouse.move(x + 25, y + 25, { steps: 15 });
      await page.mouse.move(x - 25, y + 25, { steps: 15 });
      await page.mouse.move(x - 25, y - 25, { steps: 15 });
      await page.mouse.up();
    } else {
      await page.mouse.click(x - 25, y - 25);
      await page.mouse.move(x + 25, y + 25, { steps: 5 });
      await page.mouse.click(x + 25, y + 25);
    }
    await expect(page.getByTestId("feature-save"), `${kind} drawing should finish`).toBeEnabled();
    await expect(page.locator(".gis-measurements")).toContainText("m²");
    await page.getByTestId("feature-name").fill(`GIS test ${kind}`);
    await page.getByTestId("feature-save").click();
    await expect(
      page.getByRole("heading", { name: `Features (${index + 1})`, exact: true }),
    ).toBeVisible();
  }
  expect(errors).toEqual([]);
});
