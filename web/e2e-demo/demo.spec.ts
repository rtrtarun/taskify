import { expect, test, type Page } from "@playwright/test";

async function enter(page: Page, role: "member" | "admin") {
  await page.goto("");
  await page.getByRole("button", { name: role === "admin" ? "Explore as an admin" : "Explore as a member" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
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
  await page.getByLabel("Priority").selectOption("p1_critical");
  await expect(page.getByText(/version 2/)).toBeVisible();
  await page.getByRole("textbox", { name: "Comment" }).fill("Looks <b>good</b>");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText("Looks <b>good</b>")).toBeVisible();
  await page.getByRole("button", { name: "Complete" }).click();
  await expect(page.getByText(/Completed - version/)).toBeVisible();
});

test("approve an agent's proposal", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Approvals" }).click();
  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await expect(card.getByRole("link", { name: /Payment webhook retries/ })).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/Approved and applied/)).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("decompose a task and see its subtasks", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Write the Q1 planning doc" }).click();
  await page.getByRole("button", { name: "Decompose" }).click();
  const list = page.getByRole("list", { name: "Subtasks" });
  await expect(list.getByRole("link", { name: "Outline the work" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("img", { name: /Dependency graph: 3 subtasks/ })).toBeVisible();
});

test("a task with agent history shows who changed it and why", async ({ page }) => {
  await enter(page, "member");
  await page.getByRole("link", { name: "Launch the new pricing page" }).click();
  const activity = page.getByRole("list", { name: "Agent activity" });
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
