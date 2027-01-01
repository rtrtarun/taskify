import { expect, test } from "@playwright/test";
import { call, createTask, enableAgent, newTenant, proposePriority, scriptLLM, signIn, token, type ApiJob, type ApiTask, type TestTenant } from "./support";

const getTask = (t: { member: string }, id: string) => call<{ priority: string; version: number; description: string }>(t.member, "GET", `/api/v1/tasks/${id}`);

test("approve a proposal: the change is applied and the inbox empties", async ({ page }) => {
  const t = await newTenant();
  const { task } = await proposePriority(t, "Payments are down", "p1_critical", "Payments are down for everyone.");

  await signIn(page, t.member, "/approvals");
  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await expect(card.getByRole("link", { name: "Payments are down" })).toBeVisible();
  // Current beside proposed, with the agent's reasoning.
  const row = card.getByRole("row", { name: /Priority/ });
  await expect(row.getByRole("cell").nth(0)).toHaveText("P3 Medium");
  await expect(row.getByRole("cell").nth(1)).toHaveText("P1 Critical");
  await expect(card.getByLabel("Reasoning")).toHaveText("Payments are down for everyone.");
  expect((await getTask(t, task.id)).priority).toBe("p3_medium"); // nothing happens before the decision

  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/Approved and applied: Triage agent's proposal for "Payments are down"/)).toBeVisible();
  await expect(page.getByText("Nothing is waiting for your decision.")).toBeVisible();
  expect((await getTask(t, task.id)).priority).toBe("p1_critical");

  // The task, opened in the drawer, names the agent and its reasoning.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Tasks" }).click();
  await page.getByRole("link", { name: "Payments are down" }).click();
  const activity = page.getByRole("complementary", { name: "Task details" }).getByRole("list", { name: "Agent activity" });
  await expect(activity.getByRole("heading", { name: /Triage agent/ })).toBeVisible();
  await expect(activity.getByText("Update task details")).toBeVisible();
  await expect(activity.getByLabel("Reasoning")).toHaveText("Payments are down for everyone.");
});

test("reject a proposal: nothing is applied", async ({ page }) => {
  const t = await newTenant();
  const { task, job } = await proposePriority(t, "Rename the button", "p1_critical", "Looks urgent.");

  await signIn(page, t.member, "/approvals");
  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await card.getByRole("button", { name: "Reject" }).click();
  await card.getByLabel("Why do you reject it?").fill("Only a label change");
  await card.getByRole("button", { name: "Reject proposal" }).click();
  await expect(page.getByText(/Rejected: Triage agent's proposal for "Rename the button"\. Reason: Only a label change/)).toBeVisible();
  await expect(page.getByText("Nothing is waiting for your decision.")).toBeVisible();
  expect((await getTask(t, task.id)).priority).toBe("p3_medium");
  expect((await call<{ status: string }>(t.member, "GET", `/api/v1/agent-jobs/${job.id}`)).status).toBe("dismissed");
  // The dismiss endpoint takes no reason, so the reason is on the task as a comment.
  const comments = (await call<{ comments: { body: string }[] }>(t.member, "GET", `/api/v1/tasks/${task.id}`)).comments.map((c) => c.body);
  expect(comments).toContain("Rejected the Triage agent's proposal (Update task details). Reason: Only a label change");
});

/** Two tasks, each with a triage proposal for P1 that waits for approval, the first one older. */
async function twoProposals(t: TestTenant, titles: [string, string]): Promise<{ task: ApiTask; job: ApiJob }[]> {
  const tasks = [await createTask(t, titles[0]), await createTask(t, titles[1])]; // before agents are on
  await enableAgent(t, "triage");
  const out: { task: ApiTask; job: ApiJob }[] = [];
  for (const task of tasks) {
    await scriptLLM(task.id, [
      { tool_calls: [{ name: "UpdateTaskAttributes", arguments: { task_id: task.id, priority: "p1_critical", reasoning: "Urgent." } }] },
      { content: "Proposed a priority." },
    ]);
    await call(t.member, "PATCH", `/api/v1/tasks/${task.id}`, { description: "Please look at this" }, { "If-Match": `"${task.version}"` });
    let job: ApiJob | undefined;
    for (let i = 0; i < 100 && !job; i++) {
      job = (await call<{ agent_jobs: ApiJob[] }>(t.member, "GET", `/api/v1/agent-jobs?task_id=${task.id}&status=awaiting_approval`)).agent_jobs[0];
      if (!job) await new Promise((r) => setTimeout(r, 100));
    }
    if (!job) throw new Error("the agent never proposed anything");
    out.push({ task, job });
  }
  return out;
}

test("the keyboard alone: A approves one proposal, R rejects the next with a reason", async ({ page }) => {
  const t = await newTenant();
  const [alpha, beta] = await twoProposals(t, ["Alpha outage", "Beta outage"]);

  await signIn(page, t.member, "/approvals");
  const rail = page.getByRole("navigation", { name: "Main" });
  await expect(rail.getByTitle("2 waiting")).toBeVisible();
  const queue = page.getByRole("navigation", { name: "Proposals" });
  await expect(queue.getByRole("button")).toHaveCount(2);
  await expect(queue.getByRole("heading", { name: /Critical/ })).toBeVisible();
  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await expect(card.getByRole("link", { name: "Alpha outage" })).toBeVisible();
  await expect(card.getByRole("region", { name: "What the agent looked at" })).toBeVisible();

  // A approves the shown proposal; focus moves to the next one, and the rail count follows.
  await page.keyboard.press("a");
  await expect(page.getByText(/Approved and applied: Triage agent's proposal for "Alpha outage"/)).toBeVisible();
  await expect(queue.getByRole("button", { name: /Beta outage/ })).toBeFocused();
  await expect(rail.getByTitle("1 waiting")).toBeVisible();

  // R asks for a reason; Enter rejects.
  await page.keyboard.press("r");
  const reason = card.getByLabel("Why do you reject it?");
  await expect(reason).toBeFocused();
  await page.keyboard.type("Already fixed");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Rejected: Triage agent's proposal for "Beta outage"\. Reason: Already fixed/)).toBeVisible();
  await expect(page.getByText("Nothing is waiting for your decision.")).toBeVisible();
  await expect(rail.getByTitle(/waiting/)).toHaveCount(0);

  expect((await getTask(t, alpha.task.id)).priority).toBe("p1_critical");
  expect((await getTask(t, beta.task.id)).priority).toBe("p3_medium");
  expect((await call<{ status: string }>(t.member, "GET", `/api/v1/agent-jobs/${beta.job.id}`)).status).toBe("dismissed");
});

test("a stale proposal says so, and is not applied", async ({ page }) => {
  const t = await newTenant();
  const { task } = await proposePriority(t, "Old news", "p1_critical", "Seems urgent.");
  await signIn(page, t.member, "/approvals");
  const card = page.getByRole("article", { name: "Proposal from Triage agent" });
  await expect(card.getByRole("button", { name: "Approve" })).toBeVisible();

  // Someone edits the task after the agent looked at it.
  const now = await getTask(t, task.id);
  await call(t.member, "PATCH", `/api/v1/tasks/${task.id}`, { description: "Edited meanwhile" }, { "If-Match": `"${now.version}"` });

  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("alert").first()).toContainText("This proposal is out of date: the task changed after the agent made it");
  const after = await getTask(t, task.id);
  expect(after.priority).toBe("p3_medium");
  expect(after.description).toBe("Edited meanwhile");
  await expect(card).toHaveCount(0); // the proposal is closed
});

test("a person who may not decide is told so, and the proposal stays", async ({ page }) => {
  const t = await newTenant();
  const { job } = await proposePriority(t, "Not yours", "p1_critical", "Urgent.");
  // usr_eve is neither the creator, the assignee, nor an admin.
  const eve = token({ tenant: t.tenant, user: "usr_eve" });
  await signIn(page, eve, "/approvals");
  await page.getByRole("article", { name: "Proposal from Triage agent" }).getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("alert").first()).toContainText("Only the task's assignee, its creator, or an admin can decide this proposal.");
  expect((await call<{ status: string }>(t.member, "GET", `/api/v1/agent-jobs/${job.id}`)).status).toBe("awaiting_approval");
});

test("decompose: the page shows progress, then the subtasks and their dependency graph", async ({ page }) => {
  const t = await newTenant();
  const task = await createTask(t, "Launch the store");
  await call(t.admin, "PATCH", `/api/v1/workspaces/${t.workspace}/settings`, {
    agent_settings: { agents_enabled: true, require_hitl_for_all: false, disabled_agents: ["triage", "blocker_investigator", "digest", "learning"] },
  });
  await scriptLLM(task.id, [
    { tool_calls: [{ name: "CreateSubtaskDAG", arguments: { parent_task_id: task.id, reasoning: "Two steps.", subtasks: [
      { title: "Build the catalogue" }, { title: "Open the doors", depends_on: ["Build the catalogue"] }] } }] },
    { content: "Split into two subtasks." },
  ]);

  await signIn(page, t.member, `/tasks/${task.id}`);
  await expect(page.getByText("No subtasks yet.")).toBeVisible();
  await page.getByRole("button", { name: "Decompose" }).click();
  await expect(page.getByRole("status", { name: "Decomposition progress" })).toBeVisible();
  const list = page.getByRole("list", { name: "Subtasks" });
  await expect(list.getByRole("link", { name: "Build the catalogue" })).toBeVisible({ timeout: 20_000 });
  await expect(list.getByText(/Open the doors.*waits for Build the catalogue/)).toBeVisible();
  await expect(page.getByRole("img", { name: "Dependency graph: 2 subtasks, 1 links" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Decomposition progress" })).toContainText("is done");
  await expect(page.getByRole("list", { name: "Agent activity" }).getByText("Create subtasks")).toBeVisible();
});
