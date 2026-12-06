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

  await page.getByRole("link", { name: "Phone task" }).tap(); // the session is in memory: no reload
  await expect(page.getByRole("heading", { name: "Phone task" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Edit, comment, and complete by tapping.
  await page.getByLabel("Priority").selectOption("p2_high");
  await expect(page.getByText(/version 2/)).toBeVisible();
  await page.getByRole("textbox", { name: "Comment" }).fill("From a phone");
  await page.getByRole("button", { name: "Add comment" }).tap();
  await expect(page.getByText("From a phone")).toBeVisible();
  await page.getByRole("button", { name: "Complete" }).tap();
  await expect(page.getByText(/Completed - version/)).toBeVisible();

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

test("a task URL from another tenant does not load on a phone either", async ({ page }) => {
  const mine = await newTenant();
  const theirs = await newTenant();
  const secret = await createTask(theirs, "Not yours");
  await signIn(page, mine.member, `/tasks/${secret.id}`);
  await expect(page.getByRole("alert")).toContainText("does not exist, or you cannot see it");
  await expect(page.getByText("Not yours")).toHaveCount(0);
});
