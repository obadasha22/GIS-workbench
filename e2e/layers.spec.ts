import { test, expect, type DevMap } from "./fixtures";

declare global {
  interface Window {
    __gisMap?: DevMap;
  }
}

// window.__gisMap only exists on the development server; hosted runs skip those checks.
const hosted = Boolean(process.env.E2E_BASE_URL);

test("map layers menu toggles basemap layers, keeps state and follows the theme", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const canvas = page.getByTestId("map-canvas");
  await expect(canvas).toHaveAttribute("data-ready", "true", { timeout: 45000 });

  const toggle = page.getByTestId("layers-toggle");
  const panel = page.locator("#map-layers-panel");
  const contours = page.getByTestId("layer-contours");
  const landcover = page.getByTestId("layer-landcover");

  // The menu opens beside the controls and the inputs reflect the current state.
  await toggle.click();
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await contours.setChecked(true);
  await landcover.setChecked(false);

  // The basemap layers follow the checkboxes.
  if (!hosted) {
    const visibility = (layer: string) =>
      page.evaluate((id) => window.__gisMap!.getLayoutProperty(id, "visibility"), layer);
    await expect.poll(() => visibility("contour-lines")).toBe("visible");
    await expect.poll(() => visibility("landcover-baseline")).toBe("none");
  }

  // Escape closes the menu and hands focus back to the toggle button.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();

  // The layer state survives a reload.
  await page.reload();
  await expect(canvas).toHaveAttribute("data-ready", "true", { timeout: 45000 });
  await toggle.click();
  await expect(contours).toBeChecked();
  await expect(landcover).not.toBeChecked();

  // Switching the theme repaints the basemap background (development server only).
  const darkModeButton = page.getByRole("button", {
    name: /^(Switch to dark mode|التبديل إلى الوضع الداكن)$/,
  });
  const lightModeButton = page.getByRole("button", {
    name: /^(Switch to light mode|التبديل إلى الوضع الفاتح)$/,
  });
  if (!hosted) {
    const background = () =>
      page.evaluate(() => window.__gisMap!.getPaintProperty("background", "background-color"));
    const lightBackground = await background();
    await darkModeButton.click();
    await expect.poll(background).not.toBe(lightBackground);
    await lightModeButton.click();
    await expect.poll(background).toBe(lightBackground);
  } else {
    await darkModeButton.click();
    await lightModeButton.click();
  }

  // Leave the basemap as it was found (the theme clicks close the menu).
  await page.keyboard.press("Escape");
  await toggle.click();
  await landcover.setChecked(true);
  await contours.setChecked(false);
  expect(failures).toEqual([]);
});
