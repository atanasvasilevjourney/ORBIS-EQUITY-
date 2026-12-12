import { test, expect } from "@playwright/test";

const ERROR_JSON = { error: "Internal server error" };

test("SKEW / ANALYZE / ORB stay up when APIs return 500 JSON", async ({ page }) => {
  const overlay = page.getByText("Application error: a client-side exception has occurred");
  const crashes: string[] = [];
  page.on("pageerror", (err) => crashes.push(err.message));

  await page.route("**/api/skew", async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify(ERROR_JSON) });
  });
  await page.route("**/api/analysis", async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify(ERROR_JSON) });
  });
  await page.route("**/api/orb", async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify(ERROR_JSON) });
  });

  await page.goto("/skew");
  await expect(page.getByText("SKEW MAP")).toBeVisible();
  await expect(page.getByText("No skew snapshot")).toBeVisible();
  await expect(overlay).toHaveCount(0);

  await page.goto("/chart?module=analysis");
  await expect(page.getByRole("heading", { name: "Stock analysis", level: 1 })).toBeVisible();
  await expect(page.getByText("No stock analysis snapshot available.")).toBeVisible();
  await expect(overlay).toHaveCount(0);

  await page.goto("/chart?module=orb");
  await expect(page.getByRole("heading", { name: "Opening range", level: 1 })).toBeVisible();
  await expect(page.getByText("No ORB session is available.")).toBeVisible();
  await expect(overlay).toHaveCount(0);

  expect(crashes, crashes.join("\n")).toEqual([]);
});
