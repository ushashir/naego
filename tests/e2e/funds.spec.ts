import { test, expect } from "@playwright/test";

/**
 * Only covers what doesn't need a live database or a signed-in session
 * (see tests/e2e/login.spec.ts's comment): this sandbox has no live
 * Neon branch, and signing a fake access-token cookie here would need
 * the dev server under test to share a JWT_SECRET, which isn't
 * guaranteed when Playwright reuses an already-running `pnpm dev`
 * (playwright.config.ts's reuseExistingServer). The actual fund and
 * contributor CRUD, authorization, and concurrency behavior is covered
 * by tests/integration/funds.test.ts against real Postgres instead.
 */
test("redirects a signed-out visitor from a new-fund page to login, preserving the destination", async ({ page }) => {
  await page.goto("/funds/new");
  await expect(page).toHaveURL(/\/login\?next=%2Ffunds%2Fnew/);
});

test("redirects a signed-out visitor from a fund's ledger to login", async ({ page }) => {
  await page.goto("/funds/00000000-0000-7000-8000-000000000000/ledger");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("redirects a signed-out visitor from a fund's dashboard to login", async ({ page }) => {
  await page.goto("/funds/00000000-0000-7000-8000-000000000000");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("redirects a signed-out visitor from admin users to login", async ({ page }) => {
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("redirects a signed-out visitor from the activity log to login", async ({ page }) => {
  await page.goto("/admin/activity");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("redirects a signed-out visitor from a fund's earmarks to login", async ({ page }) => {
  await page.goto("/funds/00000000-0000-7000-8000-000000000000/earmarks");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("redirects a signed-out visitor from a fund's obligations to login", async ({ page }) => {
  await page.goto("/funds/00000000-0000-7000-8000-000000000000/obligations");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("redirects a signed-out visitor from a fund's reconciliation page to login", async ({ page }) => {
  await page.goto("/funds/00000000-0000-7000-8000-000000000000/reconciliation");
  await expect(page).toHaveURL(/\/login\?next=/);
});
