/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are untyped JSON in these tests */
import { demoFetch, demoToken, resetDemo } from "./server";
import { ids } from "./seed";

const member = demoToken("member");
const admin = demoToken("admin");

async function call(method: string, path: string, opts: { token?: string | null; body?: unknown; headers?: Record<string, string> } = {}) {
  const token = opts.token === undefined ? member : opts.token;
  const res = await demoFetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json", ...opts.headers },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  );
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as any) : undefined, headers: res.headers };
}

beforeEach(() => {
  vi.useFakeTimers();
  resetDemo();
});
afterEach(() => vi.useRealTimers());

// demoFetch waits 60 ms, so each call needs the clock moved on.
async function run<T>(p: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(100);
  return p;
}
const c = (...a: Parameters<typeof call>) => run(call(...a));

describe("demo server", () => {
  it("refuses a request with no token", async () => {
    const r = await c("GET", "/api/v1/me", { token: null });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("unauthorized");
  });

  it("says who the token makes the caller", async () => {
    expect((await c("GET", "/api/v1/me")).body).toEqual({ tenant_id: "tenant_demo", user_id: "usr_demo", role: "member" });
    expect((await c("GET", "/api/v1/me", { token: admin })).body.role).toBe("admin");
  });

  it("lists open tasks, newest first, and pages by cursor", async () => {
    const all = (await c("GET", "/api/v1/tasks?limit=200")).body;
    expect(all.tasks.length).toBeGreaterThan(5);
    expect(all.tasks.every((t: any) => t.status !== "archived")).toBe(true);
    const sorted = [...all.tasks].sort((a: any, b: any) => b.updated_at.localeCompare(a.updated_at));
    expect(all.tasks.map((t: any) => t.id)).toEqual(sorted.map((t: any) => t.id));

    const first = (await c("GET", "/api/v1/tasks?limit=4")).body;
    const second = (await c("GET", `/api/v1/tasks?limit=4&cursor=${first.next_cursor}`)).body;
    expect(first.tasks).toHaveLength(4);
    expect(second.tasks[0].id).toBe(all.tasks[4].id);
  });

  it("creates a task and refuses an empty title", async () => {
    const ok = await c("POST", "/api/v1/tasks", { body: { workspace_id: "ws_demo", title: "  New thing " } });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ title: "New thing", version: 1, creator_id: "usr_demo" });
    const bad = await c("POST", "/api/v1/tasks", { body: { workspace_id: "ws_demo", title: " " } });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("validation_failed");
  });

  it("needs If-Match, and a stale version is a conflict that names the current one", async () => {
    const url = `/api/v1/tasks/${ids.planning}`;
    expect((await c("PATCH", url, { body: { priority: "p2_high" } })).body.error.code).toBe("version_required");

    const v = (await c("GET", url)).body.version;
    const ok = await c("PATCH", url, { body: { priority: "p2_high" }, headers: { "If-Match": `"${v}"` } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ priority: "p2_high", version: v + 1 });

    const stale = await c("PATCH", url, { body: { priority: "p1_critical" }, headers: { "If-Match": `"${v}"` } });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: "version_conflict", details: { current_version: v + 1 } });
    expect((await c("GET", url)).body.priority).toBe("p2_high");
  });

  it("completes a task once, and comments appear in its detail", async () => {
    const url = `/api/v1/tasks/${ids.planning}`;
    const v = (await c("GET", url)).body.version;
    const done = await c("POST", `${url}/complete`, { body: {}, headers: { "If-Match": `"${v}"` } });
    expect(done.body.status).toBe("completed");
    const again = await c("POST", `${url}/complete`, { body: {}, headers: { "If-Match": `"${v + 1}"` } });
    expect(again.body.error.code).toBe("invalid_transition");

    await c("POST", `${url}/comments`, { body: { body: "Hello @usr_admin <b>x</b>" } });
    const detail = (await c("GET", url)).body;
    expect(detail.comments.at(-1)).toMatchObject({ body: "Hello @usr_admin <b>x</b>", mentions: ["usr_admin"], author_id: "usr_demo" });
  });

  it("applies a proposal, and says a proposal is stale once the task moved on", async () => {
    const pending = (await c("GET", "/api/v1/agent-jobs?status=awaiting_approval")).body.agent_jobs;
    expect(pending.map((j: any) => j.agent_type).sort()).toEqual(["blocker_investigator", "triage", "triage", "triage"]);
    const triage = pending.find((j: any) => j.agent_type === "triage" && j.task_id === ids.webhooks);

    const applied = await c("POST", `/api/v1/agent-jobs/${triage.id}/apply`);
    expect(applied.body).toMatchObject({ changed: true, job: { status: "completed", decided_by: "usr_demo" } });
    expect((await c("GET", `/api/v1/tasks/${ids.webhooks}`)).body.priority).toBe("p2_high");
    expect((await c("POST", `/api/v1/agent-jobs/${triage.id}/apply`)).body.changed).toBe(false);

    const blocker = pending.find((j: any) => j.agent_type === "blocker_investigator");
    const v = (await c("GET", `/api/v1/tasks/${ids.postgres}`)).body.version;
    await c("PATCH", `/api/v1/tasks/${ids.postgres}`, { body: { description: "moved" }, headers: { "If-Match": `"${v}"` } });
    const stale = await c("POST", `/api/v1/agent-jobs/${blocker.id}/apply`);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("stale_version");
  });

  it("dismisses a proposal without changing the task", async () => {
    const job = (await c("GET", "/api/v1/agent-jobs?status=awaiting_approval")).body.agent_jobs[0];
    const r = await c("POST", `/api/v1/agent-jobs/${job.id}/dismiss`);
    expect(r.body.job.status).toBe("dismissed");
    expect((await c("GET", `/api/v1/tasks/${ids.webhooks}`)).body.priority).toBe("p3_medium");
  });

  it("decomposes in the background: pending, running, then the subtasks exist", async () => {
    const job = (await c("POST", `/api/v1/tasks/${ids.planning}/decompose`)).body;
    expect(job.status).toBe("pending");
    expect((await c("POST", `/api/v1/tasks/${ids.planning}/decompose`)).body.id).toBe(job.id); // the open one is returned
    await vi.advanceTimersByTimeAsync(1000);
    expect((await c("GET", `/api/v1/agent-jobs/${job.id}`)).body.status).toBe("running");
    await vi.advanceTimersByTimeAsync(1500);
    expect((await c("GET", `/api/v1/agent-jobs/${job.id}`)).body.status).toBe("completed");
    const subs = (await c("GET", `/api/v1/tasks/${ids.planning}/subtasks`)).body.subtasks;
    expect(subs).toHaveLength(3);
    expect(subs.map((s: any) => s.depends_on.length)).toEqual([0, 1, 1]);
  });

  it("keeps admin endpoints from a member", async () => {
    for (const p of ["/api/v1/admin/outbox", "/api/v1/admin/learning/suggestions"]) expect((await c("GET", p)).status).toBe(403);
    expect((await c("GET", "/api/v1/admin/outbox", { token: admin })).body.entries.length).toBeGreaterThan(0);
  });

  it("replays only a dead-lettered entry, and decides a suggestion", async () => {
    const entries = (await c("GET", "/api/v1/admin/outbox", { token: admin })).body.entries;
    const dead = entries.find((e: any) => e.status === "dead_letter");
    const fine = entries.find((e: any) => e.status === "dispatched");
    expect((await c("POST", `/api/v1/admin/outbox/${fine.id}/replay`, { token: admin })).body.error.code).toBe("not_dead_letter");
    expect((await c("POST", `/api/v1/admin/outbox/${dead.id}/replay`, { token: admin })).body.status).toBe("pending");
    const s = await c("POST", "/api/v1/admin/learning/suggestions/sug_1/decision", { token: admin, body: { decision: "approve" } });
    expect(s.body.status).toBe("APPROVED");
  });

  it("acknowledges a notification", async () => {
    const feed = (await c("GET", "/api/v1/notifications/in-app")).body;
    const n = feed.notifications[0];
    expect(n.read).toBe(false);
    const ack = await c("POST", `/api/v1/notifications/${n.id}/ack`, { body: { signal: "snoozed", duration: "2h" } });
    expect(ack.body).toMatchObject({ signal: "snoozed" });
    expect(ack.body.snoozed_until).not.toBeNull();
    const after = (await c("GET", "/api/v1/notifications/in-app")).body.notifications.find((x: any) => x.id === n.id);
    expect(after).toMatchObject({ read: true, signal: "snoozed" });
  });

  it("builds a brief from the caller's open tasks", async () => {
    const b = (await c("GET", "/api/v1/me/brief")).body;
    expect(b.user_id).toBe("usr_demo");
    expect(b.pending_approvals_total).toBe(4);
    expect(b.top_items[0].priority).toBe("p2_high");
  });

  it("answers an unknown route and another tenant's id with the contract's errors", async () => {
    expect((await c("GET", "/api/v1/nope")).status).toBe(404);
    const r = await c("GET", "/api/v1/tasks/00000000-0000-4000-8000-00000000ffff");
    expect(r.body.error.code).toBe("not_found");
  });

  it("links and unlinks dependencies with the server's rules", async () => {
    const a = (await c("POST", "/api/v1/tasks", { body: { workspace_id: "ws_demo", title: "Book the venue" } })).body;
    const b = (await c("POST", "/api/v1/tasks", { body: { workspace_id: "ws_demo", title: "Get the budget" } })).body;
    const deps = (id: string) => `/api/v1/tasks/${id}/dependencies`;

    const linked = await c("POST", deps(a.id), { headers: { "If-Match": '"1"' }, body: { depends_on: b.id } });
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({ status: "blocked", blocked_reason: "dependency", version: 2 });
    expect(linked.headers.get("ETag")).toBe('"2"');
    expect((await c("GET", deps(a.id))).body.depends_on.map((t: any) => t.id)).toEqual([b.id]);
    expect((await c("GET", deps(b.id))).body.dependents.map((t: any) => t.id)).toEqual([a.id]);

    expect((await c("POST", deps(b.id), { body: { depends_on: a.id, version: 1 } })).body.error.code).toBe("dependency_cycle");
    expect((await c("POST", deps(a.id), { body: { depends_on: a.id, version: 2 } })).status).toBe(422);
    expect((await c("POST", deps(a.id), { body: { version: 2 } })).status).toBe(422);
    expect((await c("POST", deps(a.id), { body: { depends_on: b.id } })).status).toBe(428);
    expect((await c("POST", deps(a.id), { body: { depends_on: b.id, version: 1 } })).body.error.code).toBe("version_conflict");
    expect((await c("POST", deps(a.id), { body: { depends_on: "nope", version: 2 } })).status).toBe(404);
    const again = await c("POST", deps(a.id), { body: { depends_on: b.id, version: 2 } });
    expect(again.body.version).toBe(2);

    expect((await c("DELETE", `${deps(a.id)}/${b.id}`)).status).toBe(428);
    const unlinked = await c("DELETE", `${deps(a.id)}/${b.id}`, { headers: { "If-Match": '"2"' } });
    expect(unlinked.body).toMatchObject({ status: "todo", blocked_reason: null, version: 3 });
    expect((await c("GET", deps(a.id))).body.depends_on).toEqual([]);

    // Completing the upstream task frees the dependent.
    await c("POST", deps(a.id), { body: { depends_on: b.id, version: 3 } });
    await c("POST", `/api/v1/tasks/${b.id}/complete`, { headers: { "If-Match": '"1"' } });
    expect((await c("GET", `/api/v1/tasks/${a.id}`)).body).toMatchObject({ status: "todo", version: 5 });
  });
});
