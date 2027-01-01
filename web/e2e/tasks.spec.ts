import { expect, test } from "@playwright/test";
import { call, createTask, newTenant, signIn, token } from "./support";

test("create a task, edit it, comment, and complete it", async ({ page }) => {
  const t = await newTenant();
  await signIn(page, t.member);

  await page.getByLabel("Title").fill("Ship the release");
  await page.getByLabel("Workspace").selectOption(t.workspace);
  await page.getByRole("button", { name: "Add task" }).click();
  // A click on the task opens it in the drawer beside the list.
  await page.getByRole("link", { name: "Ship the release" }).click();
  const d = page.getByRole("complementary", { name: "Task details" });
  await expect(d.getByRole("heading", { name: "Ship the release" })).toBeVisible();
  await expect(page).toHaveURL(/\/tasks\?task=/);

  await d.getByLabel("Priority").selectOption("p1_critical");
  await expect(d.getByText(/version 2/)).toBeVisible();

  await d.getByLabel("Description").fill("Cut the tag and publish.");
  await d.getByLabel("Labels (comma separated)").fill("release, ops");
  await d.getByRole("button", { name: "Save changes" }).click();
  await expect(d.getByText(/version 3/)).toBeVisible();

  await d.getByRole("textbox", { name: "Comment" }).fill("Starting now <b>not bold</b>");
  await d.getByRole("button", { name: "Add comment" }).click();
  await expect(d.getByText("Starting now <b>not bold</b>")).toBeVisible();

  await d.getByRole("button", { name: "Complete" }).click();
  await expect(d.getByText(/Completed - version/)).toBeVisible();
  await expect(d.getByRole("button", { name: "Complete" })).toHaveCount(0);

  // The server agrees with what the page shows.
  const list = await call<{ tasks: { title: string; status: string; priority: string; labels: string[] }[] }>(
    t.member, "GET", "/api/v1/tasks?status=completed");
  expect(list.tasks).toMatchObject([{ title: "Ship the release", status: "completed", priority: "p1_critical", labels: ["release", "ops"] }]);
});

test("two sessions edit one task: the second sees a conflict and loses nothing silently", async ({ browser }) => {
  const t = await newTenant();
  const task = await createTask(t, "Shared task");
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await signIn(a, t.member, `/tasks/${task.id}`);
  await signIn(b, t.member, `/tasks/${task.id}`);
  await expect(a.getByRole("heading", { name: "Shared task" })).toBeVisible();
  await expect(b.getByRole("heading", { name: "Shared task" })).toBeVisible();

  // Session A saves first.
  await a.getByLabel("Priority").selectOption("p2_high");
  await expect(a.getByText(/version 2/)).toBeVisible();

  // Session B, still on version 1, tries to change the same task.
  await b.getByLabel("Priority").selectOption("p1_critical");
  const notice = b.getByRole("alert");
  await expect(notice).toContainText("your change was not saved");
  await expect(notice).toContainText("priority: p1_critical"); // what B tried to save is shown, not dropped
  await expect(b.getByLabel("Priority")).toHaveValue("p2_high"); // rolled back and reloaded: A's value
  await expect(b.getByText(/version 2/)).toBeVisible();

  const latest = await call<{ priority: string; version: number }>(t.member, "GET", `/api/v1/tasks/${task.id}`);
  expect(latest).toMatchObject({ priority: "p2_high", version: 2 });
});

test("a user in one tenant cannot load another tenant's task URL", async ({ page }) => {
  const mine = await newTenant();
  const theirs = await newTenant();
  const secret = await createTask(theirs, "Other tenant's secret");

  await signIn(page, mine.member, `/tasks/${secret.id}`);
  await expect(page.getByRole("alert")).toContainText("does not exist, or you cannot see it");
  await expect(page.getByText("Other tenant's secret")).toHaveCount(0);
});

test("an expired session returns to sign-in", async ({ page }) => {
  const t = await newTenant();
  await signIn(page, token({ tenant: t.tenant, user: "usr_bob", ttlSeconds: 8 }));
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("status")).toContainText("session expired");
});

test("the drawer works with the keyboard alone: open, change the state, close", async ({ page }) => {
  const t = await newTenant();
  const task = await createTask(t, "Drawer by keys");
  await signIn(page, t.member, "/tasks");
  const link = page.getByRole("link", { name: "Drawer by keys" });
  await expect(link).toBeVisible();

  // J selects the first row, Enter opens it in the drawer, and focus goes to the title.
  await page.keyboard.press("j");
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  const d = page.getByRole("complementary", { name: "Task details" });
  await expect(d.getByRole("heading", { name: "Drawer by keys" })).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`task=${task.id}`));

  // E opens the five-state picker; 2 is In progress.
  await page.keyboard.press("e");
  const menu = page.getByRole("menu", { name: "Set the state of Drawer by keys" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("2");
  await expect(menu).toHaveCount(0);
  await expect(d.getByText(/In progress - version 2/)).toBeVisible();

  // Edit a field with the keyboard: the first Esc leaves the field.
  await d.getByLabel("Priority").focus();
  await page.keyboard.press("ArrowUp");
  await expect(d.getByText(/version 3/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(d.getByRole("heading", { name: "Drawer by keys" })).toBeFocused();

  // Esc closes the drawer and gives focus back to the row.
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await expect(page).not.toHaveURL(/task=/);
  await expect(link).toBeFocused();

  const latest = await call<{ status: string; version: number }>(t.member, "GET", `/api/v1/tasks/${task.id}`);
  expect(latest).toMatchObject({ status: "in_progress", version: 3 });
});

test("a copied drawer link opens the task again after sign-in, and Back closes it", async ({ page }) => {
  const t = await newTenant();
  const task = await createTask(t, "Linked task");
  await signIn(page, t.member, `/tasks?task=${task.id}`);
  const d = page.getByRole("complementary", { name: "Task details" });
  await expect(d.getByRole("heading", { name: "Linked task" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Linked task" })).toBeVisible(); // the list stays beside it

  await d.getByRole("link", { name: "Dependency graph" }).click();
  await expect(page.getByRole("heading", { name: "Dependency graph", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: /Dependency graph of Linked task/ })).toBeVisible();
  await page.goBack();
  await expect(d.getByRole("heading", { name: "Linked task" })).toBeVisible();
});
