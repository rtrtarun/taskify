import { expect, test, type Page } from "@playwright/test";

async function enter(page: Page, role: "member" | "admin") {
  await page.goto("");
  await page.getByRole("button", { name: role === "admin" ? "Explore as an admin" : "Explore as a member" }).click();
  await expect(page.getByRole("button", { name: "Search or run a command" })).toBeVisible();
}

test("the demo opens at its sub-path and says it is a demo", async ({ page }) => {
  await page.goto("");
  await expect(page).toHaveURL(/\/taskify\/signin$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "Explore as a member" }).click();
  await expect(page.getByRole("status").filter({ hasText: "This is a demo with sample data" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Launch the new pricing page" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
});

test("the demo sends no request to any API", async ({ page }) => {
  const api: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) api.push(r.url());
  });
  await enter(page, "member");
  await page.getByRole("link", { name: "Launch the new pricing page" }).click();
  await expect(page.getByRole("heading", { name: "Launch the new pricing page" })).toBeVisible();
  expect(api).toEqual([]);
});

test("create a task, edit it, comment, and complete it", async ({ page }) => {
  await enter(page, "member");
  await page.getByLabel("Title").fill("Try the demo");
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("link", { name: "Try the demo" }).click();
  const d = page.getByRole("complementary", { name: "Task details" });
  await d.getByLabel("Priority").selectOption("p1_critical");
  await expect(d.getByText(/version 2/)).toBeVisible();
  await d.getByRole("textbox", { name: "Comment" }).fill("Looks <b>good</b>");
  await d.getByRole("button", { name: "Add comment" }).click();
  await expect(d.getByText("Looks <b>good</b>")).toBeVisible();
  await d.getByRole("button", { name: "Complete" }).click();
  await expect(d.getByText(/Completed - version/)).toBeVisible();
});

test("approve an agent's proposal", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Approvals" }).click();
  const queue = page.getByRole("navigation", { name: "Proposals" });
  // The queue puts the critical proposal first; pick the webhooks one.
  await expect(queue.getByRole("heading", { name: /Critical/ })).toBeVisible();
  await queue.getByRole("button", { name: /Payment webhook retries/ }).click();
  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await expect(card.getByRole("link", { name: /Payment webhook retries/ })).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/Approved and applied: Triage agent's proposal for "Payment webhook retries/)).toBeVisible();
  await expect(queue.getByRole("button", { name: /Payment webhook retries/ })).toHaveCount(0);
});

test("reject a proposal with the keyboard: the reason shows", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Approvals" }).click();
  const card = page.getByRole("article", { name: /Proposal from/ });
  await expect(card.getByRole("button", { name: "Approve" })).toBeVisible();
  await page.keyboard.press("r");
  await expect(card.getByLabel("Why do you reject it?")).toBeFocused();
  await page.keyboard.type("Not now");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Rejected: .* Reason: Not now/)).toBeVisible();
});

test("a task that waits on another shows a lock that opens the blocking task", async ({ page }) => {
  await enter(page, "member");
  const row = page.getByRole("row", { name: /Publish the page and update the sitemap/ });
  const lock = row.getByRole("link", { name: /Blocked by/ });
  await expect(lock).toBeVisible();
  await lock.click();
  const d = page.getByRole("complementary", { name: "Task details" });
  await expect(d.getByRole("heading", { level: 2 }).first()).toBeVisible();
  await expect(d.getByRole("list", { name: "Waiting for this" })).toContainText("Publish the page and update the sitemap");
});

test("decompose a task and see its subtasks", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Write the Q1 planning doc" }).click();
  const d = page.getByRole("complementary", { name: "Task details" });
  await d.getByRole("button", { name: "Decompose" }).click();
  const list = d.getByRole("list", { name: "Subtasks" });
  await expect(list.getByRole("link", { name: "Outline the work" })).toBeVisible({ timeout: 20_000 });
  await expect(d.getByRole("img", { name: /Dependency graph: 3 subtasks/ })).toBeVisible();
});

test("a task with agent history shows who changed it and why", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Launch the new pricing page" }).click();
  const activity = page.getByRole("complementary", { name: "Task details" }).getByRole("list", { name: "Agent activity" });
  await expect(activity.getByRole("heading", { name: /Decomposer/ })).toBeVisible();
  await expect(activity.getByText("Create subtasks")).toBeVisible();
});

test("the admin sees the admin pages and a member does not", async ({ page }) => {
  await enter(page, "admin");
  await page.getByRole("link", { name: "Admin" }).click();
  await expect(page.getByText(/dismissed 11 of 14 ops task updates/)).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).first().click();
  await expect(page.getByText(/dismissed 11 of 14 ops task updates/)).toHaveCount(0);
});

test("a reload starts over, back at sign-in", async ({ page }) => {
  await enter(page, "member");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("the demo fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await enter(page, "member");
  await expect(page.getByRole("link", { name: "Launch the new pricing page" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("link a dependency by hand, see a loop refused, and unlink it", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Payment webhook retries are flooding the logs" }).click();
  const d = page.getByRole("complementary", { name: "Task details" });
  await d.getByRole("button", { name: "+ Link dependency" }).click();
  await d.getByRole("combobox", { name: "Task to wait on" }).fill("planning");
  await d.getByRole("option", { name: /Write the Q1 planning doc/ }).click();
  const up = d.getByRole("list", { name: "Waits on" });
  await expect(up.getByRole("link", { name: "Write the Q1 planning doc" })).toBeVisible();

  // The other way round would make a loop: the demo refuses it, as the server does.
  await up.getByRole("link", { name: "Write the Q1 planning doc" }).click();
  await expect(d.getByRole("heading", { name: "Write the Q1 planning doc" })).toBeVisible();
  await d.getByRole("button", { name: "+ Link dependency" }).click();
  await d.getByRole("combobox", { name: "Task to wait on" }).fill("webhook");
  await d.getByRole("option", { name: /Payment webhook retries/ }).click();
  await expect(d.getByRole("alert")).toContainText("would make a loop");

  await page.goBack();
  await expect(d.getByRole("heading", { name: "Payment webhook retries are flooding the logs" })).toBeVisible();
  await d.getByRole("button", { name: "Unlink: stop waiting on Write the Q1 planning doc" }).click();
  await expect(d.getByRole("list", { name: "Waits on" })).toHaveCount(0);
});
