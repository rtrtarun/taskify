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
  // On a phone the main navigation is behind the menu button.
  const menu = page.getByRole("button", { name: "Open the menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: link }).click();
}

const phone = () => test.info().project.name.includes("phone");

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
  const drawer = page.getByRole("complementary", { name: "Task details" });
  await expect(drawer.getByRole("heading", { name: "Launch the new pricing page" })).toBeVisible();
  await expect(drawer.getByRole("list", { name: "Agent activity" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Blocked by/ }).first()).toBeAttached();
  await shot(page, "drawer");

  // Milestone F4: the typeahead that links a dependency by hand.
  await drawer.getByRole("button", { name: "+ Link dependency" }).click();
  await drawer.getByRole("combobox", { name: "Task to wait on" }).fill("the");
  await expect(drawer.getByRole("listbox", { name: "Matching tasks" }).getByRole("option").first()).toBeVisible();
  await drawer.getByRole("button", { name: "Cancel" }).scrollIntoViewIfNeeded(); // the list is below the fold on a desktop
  await shot(page, "drawer-link-dependency");
  await drawer.getByRole("button", { name: "Cancel" }).click();

  await drawer.getByRole("button", { name: "State", exact: true }).click();
  await expect(page.getByRole("menu", { name: /Set the state of/ })).toBeVisible();
  await shot(page, "state-picker");
  await page.keyboard.press("Escape");

  await drawer.getByRole("link", { name: "Open the full page" }).click();
  await expect(page.getByRole("heading", { name: "Launch the new pricing page", level: 1 })).toBeVisible();
  await expect(page.getByRole("list", { name: "Agent activity" })).toBeVisible();
  await shot(page, "task-detail");

  await page.getByRole("link", { name: "Dependency graph", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dependency graph", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: /Dependency graph of/ })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, "graph");

  await go(page, "Approvals");
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();
  await shot(page, "approvals");

  await page.keyboard.press("r");
  await expect(page.getByLabel("Why do you reject it?")).toBeFocused();
  await shot(page, "approvals-reject");
  await page.keyboard.press("Escape");

  await go(page, "Brief");
  await expect(page.getByRole("heading", { name: "Top of your list" })).toBeVisible();
  await shot(page, "brief");

  if (phone()) {
    await page.getByRole("button", { name: "Open the menu" }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await shot(page, "menu");
    await page.keyboard.press("Escape");
  }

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
