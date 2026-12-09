import { expect, type Page } from "@playwright/test";

export async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@rentos.local");
  await page.getByLabel("Password").fill("rentos-demo");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "This month at a glance" })).toBeVisible();
}
