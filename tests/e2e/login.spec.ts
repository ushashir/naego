import { test, expect } from "@playwright/test";

/**
 * Only covers what doesn't need a live database: this sandbox has no
 * real Neon branch to sign in against (lib/db.ts's Neon adapter can't
 * reach a local or Testcontainers Postgres instance; confirmed while
 * building PR 3). The actual sign-in/lockout/refresh-rotation business
 * logic is covered by tests/integration/auth.test.ts against real
 * Postgres instead.
 */
test("rejects an invalid email before any request is sent", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByLabel("Password").fill("something");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
});

test("shows a server error banner when sign-in fails", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("person@example.com");
  await page.getByLabel("Password").fill("whatever-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").last()).toBeVisible();
});
