import { expect, test } from "@playwright/test";
import { call, createTask, newTenant, signIn, type ApiTask } from "./support";

// Milestone F7: a change in one browser shows in another in under a second,
// over the event stream. The polls run every 20 to 60 s, so only the stream
// can pass these checks. Milestone F4: links made by hand in the drawer.

test("a dependency linked in one browser shows in another in under a second", async ({ browser }) => {
  const t = await newTenant();
  const venue = await createTask(t, "Book the venue");
  await createTask(t, "Get the budget");
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await signIn(a, t.member, "/tasks");
  await signIn(b, t.member, `/tasks/${venue.id}`);
  await expect(a.locator("html")).toHaveAttribute("data-live", "live");
  await expect(b.locator("html")).toHaveAttribute("data-live", "live");
  await expect(b.getByRole("heading", { name: "Book the venue", level: 1 })).toBeVisible();

  // A links the task in the drawer, with the typeahead.
  await a.getByRole("link", { name: "Book the venue" }).click();
  const drawer = a.getByRole("complementary", { name: "Task details" });
  await drawer.getByRole("button", { name: "+ Link dependency" }).click();
  await drawer.getByRole("combobox", { name: "Task to wait on" }).fill("budget");
  await drawer.getByRole("option", { name: /Get the budget/ }).click();
  await expect(drawer.getByRole("list", { name: "Waits on" }).getByRole("link", { name: "Get the budget" })).toBeVisible();

  // B sees the link, and the block, without a reload.
  const started = Date.now();
  await expect(b.getByRole("list", { name: "Waits on" }).getByRole("link", { name: "Get the budget" })).toBeVisible({ timeout: 1000 });
  expect(Date.now() - started).toBeLessThan(1000);

  // The link the other way would close a loop: the refusal shows inline.
  await drawer.getByRole("list", { name: "Waits on" }).getByRole("link", { name: "Get the budget" }).click();
  await expect(drawer.getByRole("heading", { name: "Get the budget" })).toBeVisible();
  await drawer.getByRole("button", { name: "+ Link dependency" }).click();
  await drawer.getByRole("combobox", { name: "Task to wait on" }).fill("venue");
  await drawer.getByRole("option", { name: /Book the venue/ }).click();
  await expect(drawer.getByRole("alert")).toContainText("would make a loop");

  // A change made through the API reaches both screens too.
  const now = await call<ApiTask>(t.member, "GET", `/api/v1/tasks/${venue.id}`);
  await call(t.member, "DELETE", `/api/v1/tasks/${venue.id}/dependencies/${(await call<{ depends_on: ApiTask[] }>(t.member, "GET", `/api/v1/tasks/${venue.id}/dependencies`)).depends_on[0].id}`, undefined, {
    "If-Match": `"${now.version}"`,
  });
  await expect(b.getByRole("list", { name: "Waits on" })).toHaveCount(0, { timeout: 1000 });
});

test("when the stream cannot open, the screens poll as before", async ({ page }) => {
  const t = await newTenant();
  await page.route("**/api/v1/events*", (route) => route.abort());
  await signIn(page, t.member, "/tasks");
  await expect(page.locator("html")).toHaveAttribute("data-live", "polling");
  await createTask(t, "Made elsewhere");
  // The list polls every 20 s.
  await expect(page.getByRole("link", { name: "Made elsewhere" })).toBeVisible({ timeout: 30_000 });
});
