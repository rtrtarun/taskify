import { expect, test, type Page } from "@playwright/test";
import { createTask, newTenant, proposePriority, signIn } from "./support";

/** Controls that have no accessible name: no label, aria-label, aria-labelledby, or text. */
async function unnamedControls(page: Page): Promise<string[]> {
  return page.locator("input:not([type=hidden]), select, textarea, button").evaluateAll((els) =>
    els
      .filter((el) => {
        const e = el as HTMLInputElement;
        if (e.closest("[hidden]")) return false;
        const labelled = e.getAttribute("aria-label")?.trim() || e.getAttribute("aria-labelledby");
        const viaLabel = (e.labels ? Array.from(e.labels) : []).some((l) => l.textContent?.trim());
        const text = el.tagName === "BUTTON" && el.textContent?.trim();
        return !(labelled || viaLabel || text);
      })
      .map((el) => el.outerHTML.slice(0, 120)),
  );
}

test("every control on the core screens has a name", async ({ page }) => {
  const t = await newTenant();
  await createTask(t, "Labelled task");
  await proposePriority(t, "Needs a decision", "p1_critical", "Looks urgent.");

  await signIn(page, t.member, "/tasks");
  await expect(page.getByRole("link", { name: "Labelled task" })).toBeVisible();
  expect(await unnamedControls(page)).toEqual([]);

  await page.getByRole("button", { name: "Board" }).click();
  await expect(page.getByRole("heading", { name: /To do/ })).toBeVisible();
  expect(await unnamedControls(page)).toEqual([]);

  // The session lives in memory, so move around by clicking, not by reloading.
  await page.getByRole("link", { name: "Labelled task" }).click();
  await expect(page.getByRole("complementary", { name: "Task details" }).getByRole("heading", { name: "Labelled task" })).toBeVisible();
  expect(await unnamedControls(page)).toEqual([]);

  await page.keyboard.press("e");
  await expect(page.getByRole("menu", { name: "Set the state of Labelled task" })).toBeVisible();
  expect(await unnamedControls(page)).toEqual([]);
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Approvals" }).click();
  await expect(page.getByRole("article", { name: "Proposal from Triage agent" })).toBeVisible();
  expect(await unnamedControls(page)).toEqual([]);
});

test("the core task flow works with the keyboard alone", async ({ page }) => {
  const t = await newTenant();
  await signIn(page, t.member, "/tasks");

  // Fill the quick-add form and submit it with Enter.
  await page.getByLabel("Title").focus();
  await page.keyboard.type("Keyboard task");
  await page.keyboard.press("Enter");
  const link = page.getByRole("link", { name: "Keyboard task" });
  await expect(link).toBeVisible();

  // Open the task by focusing its link and pressing Enter: it opens in the drawer.
  await link.focus();
  await page.keyboard.press("Enter");
  const d = page.getByRole("complementary", { name: "Task details" });
  await expect(d.getByRole("heading", { name: "Keyboard task" })).toBeVisible();

  // Change the priority with the arrow keys on the focused select.
  const priority = d.getByLabel("Priority");
  await priority.focus();
  await page.keyboard.press("ArrowUp");
  await expect(d.getByText(/version 2/)).toBeVisible();

  // Comment, then complete, from the keyboard.
  await d.getByRole("textbox", { name: "Comment" }).focus();
  await page.keyboard.type("Done with the keyboard");
  await d.getByRole("button", { name: "Add comment" }).focus();
  await page.keyboard.press("Enter");
  await expect(d.getByText("Done with the keyboard")).toBeVisible();
  await d.getByRole("button", { name: "Complete" }).focus();
  await page.keyboard.press("Enter");
  await expect(d.getByText(/Completed - version/)).toBeVisible();
});

test("a board card moves with its keyboard control, and the main navigation follows Tab order", async ({ page }) => {
  const t = await newTenant();
  await createTask(t, "Board card");
  await signIn(page, t.member, "/tasks?view=board");

  const move = page.getByLabel("Move Board card to");
  await move.focus();
  await page.keyboard.press("ArrowDown");
  const done = page.getByRole("region", { name: /In progress|Blocked|Completed/ }).getByRole("link", { name: "Board card" });
  await expect(done).toBeVisible();

  // Tab moves through the main navigation links in order.
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Tasks" }).focus();
  const names = ["Tasks"];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Tab");
    names.push((await page.evaluate(() => document.activeElement?.querySelector(".label")?.textContent ?? "")).trim());
  }
  expect(names).toEqual(["Tasks", "Approvals", "Brief", "Notifications"]);
});
