import { test, expect } from "@playwright/test";

test("member signs up, session persists, language flips, signs out and back in", async ({
  page,
}) => {
  test.skip(
    process.env.E2E_LIVE_AUTH !== "1",
    "Requires explicit approval to create a remote Neon account",
  );
  const email = `e2e-${Date.now()}@example.com`;
  const password = "Passw0rd!e2e";

  await page.goto("/login");
  await expect(page).toHaveURL(/\/login/);

  await page.getByTestId("login-toggle").click();
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("shell-user")).toContainText(email);

  await page.reload();
  await expect(page.getByTestId("shell-user")).toContainText(email);

  const html = page.locator("html");
  await expect(html).toHaveAttribute("dir", "rtl");
  await page.getByTestId("lang-toggle").click();
  await expect(html).toHaveAttribute("dir", "ltr");
  await page.getByTestId("lang-toggle").click();
  await expect(html).toHaveAttribute("dir", "rtl");

  await page.getByTestId("shell-signout").click();
  await expect(page).toHaveURL(/\/login/);

  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("shell-user")).toContainText(email);

  await page.screenshot({ path: "test-results/auth-home.png", fullPage: true });
});
