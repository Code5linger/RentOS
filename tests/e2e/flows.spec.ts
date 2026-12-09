import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("record a partial payment", async ({ page }) => {
  await signIn(page);
  await page.goto("/tenants");
  const row = page.getByRole("row").filter({ hasText: "Mahmudul Hasan" });
  await row.getByRole("button", { name: "Record payment" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Rent · November 2026")).toBeVisible();
  await dialog.getByLabel("Amount received (৳)").fill("3000");
  await dialog.getByRole("button", { name: "Cash" }).click();
  await expect(dialog.getByText("৳21,000 will still be owed after this.")).toBeVisible();
  await dialog.getByRole("button", { name: "Record ৳3,000" }).click();
  await expect(page.locator(".toast")).toContainText("৳3,000 recorded for Mahmudul Hasan. ৳21,000 still owed.");
  await page.goto("/tenants");
  await expect(page.getByRole("row").filter({ hasText: "Mahmudul Hasan" })).toContainText("৳21,000");
});

test("a second same-day, same-amount payment asks once", async ({ page }) => {
  await signIn(page);
  await page.goto("/tenants");
  await page.getByRole("row").filter({ hasText: "Mahmudul Hasan" }).getByRole("button", { name: "Record payment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Amount received (৳)").fill("3000");
  await dialog.getByRole("button", { name: "Record ৳3,000" }).click();
  await expect(dialog.getByText(/already recorded for 09 Dec 2026/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("generate November electricity bills", async ({ page }) => {
  await signIn(page);
  await page.goto("/electricity?m=2026-11");
  await expect(page.getByText("Waiting for 4B, 5A.")).toBeVisible();
  const b4 = page.getByLabel("Current reading 4B");
  const prev4 = Number((await b4.getAttribute("placeholder")) ?? 0);
  await b4.fill(String(prev4 + 207));
  await b4.press("Enter");
  const a5 = page.getByLabel("Current reading 5A");
  await expect(a5).toBeFocused();
  const prev5 = Number((await a5.getAttribute("placeholder")) ?? 0);
  await a5.fill(String(prev5 + 288));
  await a5.press("Tab");
  await expect(page.getByText(/Creates 9 charges totalling ৳23,772 at ৳12.00\/kWh/)).toBeVisible();
  await expect(page.getByText("82.1%").first()).toBeVisible();
  await expect(page.getByText("−৳5,168").first()).toBeVisible();
  await page.getByRole("button", { name: "Generate November 2026 bills" }).click();
  await expect(page.locator(".toast")).toContainText("9 electricity bills created, ৳23,772 in total.");
  await expect(page.getByText("Bills generated. Readings are locked")).toBeVisible();
  // Imran's ৳3,456 bill was paid from his advance.
  await page.goto("/tenants");
  await expect(page.getByRole("row").filter({ hasText: "Imran Hossain" })).toContainText("৳18,544 credit");
});

test("add a tenant mid-month", async ({ page }) => {
  await signIn(page);
  await page.goto("/tenants");
  await page.getByRole("button", { name: "Add tenant" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Full name").fill("Rumana Begum");
  await dialog.getByLabel("Phone").fill("01712-345678");
  await expect(dialog.getByLabel("Flat")).toHaveValue("unit_5B");
  await expect(dialog.getByLabel("Monthly rent (৳)")).toHaveValue("22000");
  await expect(dialog.getByLabel("Security deposit (৳)")).toHaveValue("44000");
  await expect(dialog.getByText(/23 of 31 days × ৳22,000 = ৳16,323/)).toBeVisible();
  await dialog.getByRole("button", { name: "Add tenant" }).click();
  await expect(page.getByRole("heading", { name: "Rumana Begum" })).toBeVisible();
  await expect(page.getByText("Rent · December 2026 (23 days)")).toBeVisible();
  await expect(page.getByText("৳16,323").first()).toBeVisible();
});
