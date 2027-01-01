import { expect, test, type Page } from "@playwright/test";
import { call, createTask, newTenant, proposePriority, signIn } from "./support";

test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

/** The page must not scroll sideways at phone width. */
async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("list, board, and detail fit a phone and the core flow works", async ({ page }) => {
  const t = await newTenant();
  const task = await createTask(t, "Phone task");
  await signIn(page, t.member, "/tasks");

  await expect(page.getByRole("link", { name: "Phone task" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByRole("button", { name: "Board" }).click();
  await expect(page.getByRole("heading", { name: /To do/ })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // On a phone the drawer is a sheet over the whole screen.
  await page.getByRole("link", { name: "Phone task" }).tap(); // the session is in memory: no reload
  const d = page.getByRole("complementary", { name: "Task details" });
  await expect(d.getByRole("heading", { name: "Phone task" })).toBeVisible();
  await expectNoHorizontalScroll(page);
  const box = await d.boundingBox();
  expect(box?.width ?? 0).toBeCloseTo(375, 0);

  // Edit, comment, and complete by tapping.
  await d.getByLabel("Priority").selectOption("p2_high");
  await expect(d.getByText(/version 2/)).toBeVisible();
  await d.getByRole("textbox", { name: "Comment" }).fill("From a phone");
  await d.getByRole("button", { name: "Add comment" }).tap();
  await expect(d.getByText("From a phone")).toBeVisible();
  await d.getByRole("button", { name: "Complete" }).tap();
  await expect(d.getByText(/Completed - version/)).toBeVisible();
  await d.getByRole("button", { name: "Back" }).tap();
  await expect(d).toHaveCount(0);

  const done = await call<{ status: string; priority: string }>(t.member, "GET", `/api/v1/tasks/${task.id}`);
  expect(done).toMatchObject({ status: "completed", priority: "p2_high" });
});

test("the approvals inbox fits a phone and a proposal can be approved", async ({ page }) => {
  const t = await newTenant();
  const { task } = await proposePriority(t, "Phone approval", "p1_critical", "Urgent.");
  await signIn(page, t.member, "/approvals");

  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await expect(card).toBeVisible();
  await expectNoHorizontalScroll(page);

  await card.getByRole("button", { name: "Approve" }).tap();
  await expect(page.getByText("Nothing is waiting for your decision.")).toBeVisible();
  const after = await call<{ priority: string }>(t.member, "GET", `/api/v1/tasks/${task.id}`);
  expect(after.priority).toBe("p1_critical");
});

test("on a phone the main navigation opens from the menu button", async ({ page }) => {
  const t = await newTenant();
  await signIn(page, t.member, "/tasks");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeHidden();
  await page.getByRole("button", { name: "Open the menu" }).tap();
  await expect(nav).toBeVisible();
  await expect(page.getByText(/tenant_e2e_\w+ · member/)).toBeVisible();
  await expectNoHorizontalScroll(page);
  await nav.getByRole("link", { name: "Notifications" }).tap();
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  await expect(nav).toBeHidden();
});

test("a task URL from another tenant does not load on a phone either", async ({ page }) => {
  const mine = await newTenant();
  const theirs = await newTenant();
  const secret = await createTask(theirs, "Not yours");
  await signIn(page, mine.member, `/tasks/${secret.id}`);
  await expect(page.getByRole("alert")).toContainText("does not exist, or you cannot see it");
  await expect(page.getByText("Not yours")).toHaveCount(0);
});
