import { test, expect } from "@playwright/test";

test("home page responds", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Naego" })).toBeVisible();
});

test("liveness endpoint responds ok", async ({ request }) => {
  const res = await request.get("/api/v1/health/live");
  expect(res.ok()).toBe(true);
  expect(await res.json()).toEqual({ status: "ok" });
});
