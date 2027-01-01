import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// One pass through the main screens of the demo, signed in as an admin so
// that the admin pages show too. The session lives in memory, so the pass
// moves by clicking links, never by reloading. Each screen is saved as
// <screen>-<project>.png in VISUAL_OUT.
const OUT = process.env.VISUAL_OUT ?? "visual-qa-out";

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${name}-${test.info().project.name}.png`) });
}

async function go(page: Page, link: string) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: link }).click();
}

test("main screens", async ({ page }) => {
  await page.goto("");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await shot(page, "signin");

  await page.getByRole("button", { name: "Explore as an admin" }).click();
  await expect(page.getByRole("link", { name: "Launch the new pricing page" })).toBeVisible();
  await shot(page, "tasks-list");

  await page.getByRole("button", { name: "Board" }).click();
  await expect(page.getByRole("heading", { name: /To do/ })).toBeVisible();
  await shot(page, "tasks-board");

  await page.getByRole("button", { name: "List" }).click();
  await page.getByRole("link", { name: "Launch the new pricing page" }).click();
  await expect(page.getByRole("heading", { name: "Launch the new pricing page" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Agent activity" })).toBeVisible();
  await shot(page, "task-detail");

  await go(page, "Approvals");
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();
  await shot(page, "approvals");

  await go(page, "Brief");
  await expect(page.getByRole("heading", { name: "Top of your list" })).toBeVisible();
  await shot(page, "brief");

  await go(page, "Notifications");
  await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
  await expect(page.getByText("Loading notifications...")).toHaveCount(0);
  await shot(page, "notifications");

  await go(page, "Admin");
  await expect(page.getByRole("navigation", { name: "Admin sections" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Learning/ })).toBeVisible();
  await shot(page, "admin");

  await go(page, "Tasks");
  await expect(page.getByRole("link", { name: "Launch the new pricing page" })).toBeVisible();
  await page.getByRole("button", { name: "Search or run a command" }).click();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await shot(page, "palette");
});
