import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the overview works on a 390px phone", async ({ page }) => {
  await signIn(page);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: /Electricity/ })).toBeVisible();
  // Tables become label rows: each cell carries its column name.
  await expect(page.locator('td[data-l="Balance"]').first()).toBeVisible();
});
