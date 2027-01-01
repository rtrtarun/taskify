import type { Schemas } from "../api/client";
import { ADMIN, MEMBER, TENANT, WORKSPACE, seed, type DemoData } from "./seed";

/**
 * The demo API: an in-memory stand-in for the Taskify server, used by the
 * GitHub Pages build (VITE_DEMO=true). `demoFetch` answers the same routes,
 * status codes, and error bodies as contract/openapi.yaml for the calls the
 * screens make, so every screen runs unchanged. Nothing leaves the browser.
 * State resets on reload, like the session.
 */

type Task = Schemas["Task"];
type AgentJob = Schemas["AgentJob"];

let data: DemoData = seed();
let counter = 1000;

/** Starts over from the sample data. Used by tests. */
export function resetDemo(now?: number): void {
  data = seed(now);
  counter = 1000;
}

const uuid = (): string => `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`;
const nowIso = (): string => new Date().toISOString();

interface Identity {
  user: string;
  role: "admin" | "member";
}

/** A token the demo accepts: a JWT-shaped string with a far-off expiry and no real signature. */
export function demoToken(role: "admin" | "member"): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  return [b64({ alg: "none", typ: "JWT" }), b64({ sub: role === "admin" ? ADMIN : MEMBER, tenant_id: TENANT, role, exp }), "demo"].join(".");
}

function identityOf(req: Request): Identity | null {
  const m = /^Bearer (.+)$/.exec(req.headers.get("Authorization") ?? "");
  if (!m) return null;
  try {
    const p = JSON.parse(atob(m[1].split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: string; role?: string };
    return p.sub ? { user: p.sub, role: p.role === "admin" ? "admin" : "member" } : null;
  } catch {
    return null;
  }
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-Taskify-API-Version": __API_VERSION__, ...headers } });

const fail = (status: number, code: string, message: string, details?: Record<string, unknown>): Response =>
  json(status, { error: { code, message, ...(details ? { details } : {}) } });

const notFound = (what = "task"): Response => fail(404, "not_found", `That ${what} does not exist, or you cannot see it.`);

/** The version in `If-Match`: `"3"` or a detail ETag such as `"3.9f2c"`. */
function expectedVersion(req: Request): number | null {
  const raw = req.headers.get("If-Match");
  const m = raw ? /^"?(\d+)/.exec(raw.trim()) : null;
  return m ? Number(m[1]) : null;
}

function bump(t: Task, change: Partial<Task>): Task {
  const next: Task = { ...t, ...change, version: t.version + 1, updated_at: nowIso() };
  data.tasks.set(t.id, next);
  return next;
}

/** Applies an If-Match check. Returns a response when the request must stop. */
function checkVersion(req: Request, t: Task): Response | null {
  const v = expectedVersion(req);
  if (v === null) return fail(428, "version_required", "Send the task's version in If-Match.");
  if (v !== t.version) return fail(409, "version_conflict", "The task changed since you loaded it.", { current_version: t.version });
  return null;
}

const STATUSES = ["todo", "in_progress", "blocked", "completed", "archived"];
const PRIORITIES = ["p1_critical", "p2_high", "p3_medium", "p4_low"];

function applyUpdate(t: Task, body: Record<string, unknown>): Task | Response {
  const change: Partial<Task> = {};
  for (const [k, v] of Object.entries(body)) {
    switch (k) {
      case "version":
        break;
      case "title":
        if (typeof v !== "string" || v.trim() === "" || v.length > 200) return fail(422, "validation_failed", "The title must be 1 to 200 characters.");
        change.title = v.trim();
        break;
      case "description":
        change.description = String(v ?? "");
        break;
      case "priority":
        if (!PRIORITIES.includes(String(v))) return fail(422, "validation_failed", "That is not a priority.");
        change.priority = v as Task["priority"];
        break;
      case "status":
        if (!STATUSES.includes(String(v))) return fail(422, "validation_failed", "That is not a status.");
        change.status = v as Task["status"];
        change.blocked_reason = v === "blocked" ? "manual" : null;
        change.completed_at = v === "completed" ? nowIso() : null;
        break;
      case "assignee_id":
        change.assignee_id = (v as string | null) ?? null;
        break;
      case "labels":
        change.labels = Array.isArray(v) ? v.map(String) : [];
        break;
      case "due_at":
      case "remind_at":
        change[k] = (v as string | null) ?? null;
        break;
      default:
        return fail(400, "invalid_request", `Unknown field: ${k}.`);
    }
  }
  return bump(t, change);
}

function proposalApplies(job: AgentJob, t: Task): Task {
  let cur = t;
  for (const p of job.proposed_actions ?? []) {
    const a = p.arguments as Record<string, unknown>;
    if (p.tool === "UpdateTaskAttributes") {
      const r = applyUpdate(cur, Object.fromEntries(Object.entries(a).filter(([k]) => ["priority", "labels", "description"].includes(k))));
      if (!(r instanceof Response)) cur = r;
    } else if (p.tool === "ReassignTask") cur = bump(cur, { assignee_id: String(a.assignee_id ?? "") || null });
    else if (p.tool === "ShiftDueDate") cur = bump(cur, { due_at: String(a.due_at ?? "") || null });
    else if (p.tool === "ArchiveTask") cur = bump(cur, { status: "archived", archived_at: nowIso() });
    else if (p.tool === "DraftResolutionComment") {
      data.comments.push({ id: uuid(), task_id: t.id, author_id: "agent:" + job.agent_type, body: String(a.body ?? ""), mentions: [], created_at: nowIso() });
      cur = bump(cur, {});
    }
  }
  return cur;
}

// Dependency links, with the rules of contract/RULES.md R4.5 and R4.7.
const waitsOn = (id: string): string[] => data.deps.get(id) ?? [];
const resolved = (t: Task): boolean => t.status === "completed" || t.status === "archived";
const hasOpenBlocker = (id: string): boolean => waitsOn(id).some((d) => {
  const b = data.tasks.get(d);
  return b !== undefined && !resolved(b);
});

/** Whether `from` waits on `to`, directly or through other tasks. */
function reaches(from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const n = stack.pop()!;
    if (n === to) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...waitsOn(n));
  }
  return false;
}

/** Lifts the dependency block of a task that has no open dependency left. */
function liftIfFree(id: string): void {
  const t = data.tasks.get(id);
  if (t && t.status === "blocked" && t.blocked_reason === "dependency" && !hasOpenBlocker(id)) bump(t, { status: "todo", blocked_reason: null });
}

/** After a task is completed or archived, its dependents may be free. */
function resolveDependents(blockerId: string): void {
  for (const [id, ds] of data.deps) if (ds.includes(blockerId)) liftIfFree(id);
}

const dependentsOf = (id: string): Task[] =>
  [...data.deps].filter(([, ds]) => ds.includes(id)).map(([d]) => data.tasks.get(d)).filter((t): t is Task => t !== undefined);

async function dependencies(req: Request, t: Task, dependsOn: string | undefined): Promise<Response> {
  const method = req.method;
  if (!dependsOn && method === "GET") {
    const up = waitsOn(t.id).map((d) => data.tasks.get(d)).filter((x): x is Task => x !== undefined);
    return json(200, { task_id: t.id, depends_on: up, dependents: dependentsOf(t.id) });
  }
  if (!dependsOn && method === "POST") {
    const b = await body(req);
    const target = typeof b.depends_on === "string" ? b.depends_on : "";
    if (target === "") return fail(422, "validation_failed", "depends_on is required: the ID of the task to wait on.");
    const version = expectedVersion(req) ?? (typeof b.version === "number" ? b.version : null);
    if (version === null) return fail(428, "version_required", "Send the task's version in If-Match or in the body.");
    if (target === t.id) return fail(422, "validation_failed", "A task cannot depend on itself.");
    const blocker = data.tasks.get(target);
    if (!blocker) return notFound();
    if (version !== t.version) return fail(409, "version_conflict", "The task changed since you loaded it.", { current_version: t.version });
    if (reaches(target, t.id)) return fail(409, "dependency_cycle", "Linking these tasks would create a dependency cycle.");
    if (waitsOn(t.id).includes(target)) return json(200, t, { ETag: `"${t.version}"` });
    data.deps.set(t.id, [...waitsOn(t.id), target]);
    const r = t.status === "todo" && !resolved(blocker) ? bump(t, { status: "blocked", blocked_reason: "dependency" }) : t;
    return json(200, r, { ETag: `"${r.version}"` });
  }
  if (dependsOn && method === "DELETE") {
    const version = expectedVersion(req);
    if (version === null) return fail(428, "version_required", "Send the task's version in If-Match.");
    if (!data.tasks.get(dependsOn)) return notFound();
    if (version !== t.version) return fail(409, "version_conflict", "The task changed since you loaded it.", { current_version: t.version });
    if (waitsOn(t.id).includes(dependsOn)) {
      const rest = waitsOn(t.id).filter((d) => d !== dependsOn);
      if (rest.length > 0) data.deps.set(t.id, rest);
      else data.deps.delete(t.id);
      liftIfFree(t.id);
    }
    const r = data.tasks.get(t.id)!;
    return json(200, r, { ETag: `"${r.version}"` });
  }
  return fail(405, "invalid_request", "That method is not allowed on this route.");
}

function detail(t: Task) {
  const comments = data.comments.filter((c) => c.task_id === t.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { ...t, comments };
}

function page<T>(items: T[], url: URL): { slice: T[]; next: string | null } {
  const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);
  const start = Number(url.searchParams.get("cursor")) || 0;
  const slice = items.slice(start, start + limit);
  return { slice, next: start + limit < items.length ? String(start + limit) : null };
}

/** The decomposer: queued now, running a moment later, then the subtasks appear. */
function startDecompose(t: Task): AgentJob {
  const open = data.jobs.find((j) => j.task_id === t.id && j.agent_type === "decomposer" && (j.status === "pending" || j.status === "running"));
  if (open) return open;
  const job: AgentJob = {
    id: uuid(), task_id: t.id, agent_type: "decomposer", status: "pending", base_task_version: t.version, proposed_actions: null,
    execution_result: null, error_message: null, attempts: 0, decided_by: null, decided_at: null, created_at: nowIso(), updated_at: nowIso(),
  };
  data.jobs.unshift(job);
  const set = (patch: Partial<AgentJob>) => {
    const i = data.jobs.findIndex((j) => j.id === job.id);
    if (i >= 0) data.jobs[i] = { ...data.jobs[i], ...patch, updated_at: nowIso() };
  };
  setTimeout(() => set({ status: "running", attempts: 1 }), 700);
  setTimeout(() => {
    const parent = data.tasks.get(t.id);
    if (!parent) return;
    const titles = ["Outline the work", "Do the first pass", "Review and ship"];
    const made = titles.map((title) => {
      const sub: Task = { ...parent, id: uuid(), title, description: "", status: "todo", priority: parent.priority, labels: parent.labels, completed_at: null, due_at: null, version: 1, created_at: nowIso(), updated_at: nowIso() };
      data.tasks.set(sub.id, sub);
      return sub;
    });
    data.children.set(t.id, [...(data.children.get(t.id) ?? []), ...made.map((m) => m.id)]);
    data.deps.set(made[1].id, [made[0].id]);
    data.deps.set(made[2].id, [made[1].id]);
    data.runs.set(job.id, [
      { turn: 1, model: "demo-model", tool_name: "CreateSubtaskDAG", tool_args: { parent_task_id: t.id, reasoning: "Three sequential steps.", subtasks: titles.map((title, i) => (i === 0 ? { title } : { title, depends_on: [titles[i - 1]] })) }, tool_result: { created: 3 }, outcome: "tool_call", prompt_tokens: 800, completion_tokens: 100, latency_ms: 1200, created_at: nowIso() },
      { turn: 2, model: "demo-model", tool_name: null, tool_args: null, tool_result: "Split into three subtasks.", outcome: "final", prompt_tokens: 900, completion_tokens: 20, latency_ms: 400, created_at: nowIso() },
    ]);
    set({ status: "completed", execution_result: { summary: "Split into three subtasks." } });
  }, 1800);
  return job;
}

function brief(me: Identity): Schemas["MorningBrief"] {
  const mine = [...data.tasks.values()].filter((t) => t.assignee_id === me.user && t.status !== "completed" && t.status !== "archived");
  const rank = (t: Task) => PRIORITIES.indexOf(t.priority);
  const item = (t: Task): Schemas["BriefTask"] => ({ task_id: t.id, title: t.title, workspace_id: t.workspace_id, status: t.status, priority: t.priority, due_at: t.due_at, overdue: t.due_at !== null && new Date(t.due_at) < new Date() });
  const pending = data.jobs.filter((j) => j.status === "awaiting_approval" && j.task_id);
  const unblocked = mine.filter((t) => t.status === "todo" && data.deps.has(t.id));
  const top = [...mine].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  return {
    job_id: "00000000-0000-4000-8000-000000000999",
    written_at: nowIso(),
    brief_date: nowIso().slice(0, 10),
    user_id: me.user,
    top_items: top.map(item),
    open_tasks: mine.length,
    pending_approvals: pending.map((j) => ({ job_id: j.id, agent_type: j.agent_type, task_id: j.task_id!, task_title: data.tasks.get(j.task_id!)?.title ?? "", proposed_tools: (j.proposed_actions ?? []).map((p) => p.tool), asked_at: j.created_at })),
    pending_approvals_total: pending.length,
    unblocked_tasks: unblocked.map(item),
    unblocked_total: unblocked.length,
    text: `Good morning. You have ${mine.length} open tasks and ${pending.length} proposals waiting for your decision. Start with "${top[0]?.title ?? "your list"}".`,
  };
}

const body = async (req: Request): Promise<Record<string, unknown>> => {
  try {
    const v: unknown = await req.json();
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Answers one request. Plugged into the API client as its `fetch` in demo mode. */
export async function demoFetch(req: Request): Promise<Response> {
  await new Promise((r) => setTimeout(r, 60)); // a little latency, so loading states are seen
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?(\/api\/v1)/, "$1");
  const method = req.method;
  const me = identityOf(req);
  if (!me) return fail(401, "unauthorized", "Sign in to continue.");
  let m: RegExpExecArray | null;

  if (path === "/api/v1/me" && method === "GET") return json(200, { tenant_id: TENANT, user_id: me.user, role: me.role });
  if (path === "/api/v1/me/brief" && method === "GET") return json(200, brief(me));

  if (path === "/api/v1/workspaces" && method === "GET") {
    const ts = nowIso();
    return json(200, { workspaces: [{ id: WORKSPACE, name: "Demo workspace", agent_settings: data.settings, created_at: ts, updated_at: ts }], next_cursor: null });
  }
  if ((m = /^\/api\/v1\/workspaces\/([^/]+)\/settings$/.exec(path))) {
    if (m[1] !== WORKSPACE) return notFound("workspace");
    if (me.role !== "admin") return fail(403, "forbidden", "Only an admin can do that.");
    if (method === "PATCH") {
      const b = (await body(req)).agent_settings as Partial<Schemas["AgentSettings"]> | undefined;
      data.settings = { ...data.settings, ...(b ?? {}) };
    }
    const ts = nowIso();
    return json(200, { id: WORKSPACE, name: "Demo workspace", agent_settings: data.settings, created_at: ts, updated_at: ts });
  }
  if (/^\/api\/v1\/workspaces\/[^/]+\/bootstrap-rules$/.test(path) && method === "POST") {
    if (me.role !== "admin") return fail(403, "forbidden", "Only an admin can do that.");
    return json(200, { rules: data.rules });
  }

  // Tasks
  if (path === "/api/v1/tasks" && method === "GET") {
    const q = url.searchParams;
    let list = [...data.tasks.values()].filter((t) => (q.get("status") ? t.status === q.get("status") : t.status !== "archived"));
    if (q.get("priority")) list = list.filter((t) => t.priority === q.get("priority"));
    if (q.get("assignee_id")) list = list.filter((t) => t.assignee_id === q.get("assignee_id"));
    list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const { slice, next } = page(list, url);
    return json(200, { tasks: slice, next_cursor: next });
  }
  if (path === "/api/v1/tasks" && method === "POST") {
    const b = await body(req);
    const title = typeof b.title === "string" ? b.title.trim() : "";
    if (title === "" || title.length > 200) return fail(422, "validation_failed", "The title must be 1 to 200 characters.");
    if (b.workspace_id !== WORKSPACE) return fail(422, "validation_failed", "That workspace does not exist.");
    const ts = nowIso();
    const t: Task = {
      id: uuid(), tenant_id: TENANT, workspace_id: WORKSPACE, title, description: String(b.description ?? ""), status: "todo",
      priority: PRIORITIES.includes(String(b.priority)) ? (b.priority as Task["priority"]) : "p3_medium", creator_id: me.user,
      assignee_id: typeof b.assignee_id === "string" ? b.assignee_id : null, labels: [], metadata: {}, watcher_ids: [], due_at: null, remind_at: null,
      completed_at: null, archived_at: null, blocked_reason: null, version: 1, created_at: ts, updated_at: ts,
    };
    data.tasks.set(t.id, t);
    return json(201, t, { ETag: `"1"` });
  }
  if ((m = /^\/api\/v1\/tasks\/([^/]+)\/dependencies(?:\/([^/]+))?$/.exec(path))) {
    const t = data.tasks.get(m[1]);
    return t ? dependencies(req, t, m[2]) : notFound();
  }
  if ((m = /^\/api\/v1\/tasks\/([^/]+)(?:\/([a-z-]+))?$/.exec(path))) {
    const t = data.tasks.get(m[1]);
    if (!t) return notFound();
    const sub = m[2];
    if (!sub && method === "GET") return json(200, detail(t), { ETag: `"${t.version}.${t.updated_at.slice(-8, -1)}${data.comments.filter((c) => c.task_id === t.id).length}"` });
    if (!sub && method === "PATCH") {
      const stop = checkVersion(req, t);
      if (stop) return stop;
      const r = applyUpdate(t, await body(req));
      if (r instanceof Response) return r;
      if (resolved(r)) resolveDependents(r.id);
      return json(200, r, { ETag: `"${r.version}"` });
    }
    if (!sub && method === "DELETE") {
      const stop = checkVersion(req, t);
      if (stop) return stop;
      const r = bump(t, { status: "archived", archived_at: nowIso() });
      resolveDependents(r.id);
      return json(200, r, { ETag: `"${r.version}"` });
    }
    if (sub === "complete" && method === "POST") {
      const stop = checkVersion(req, t);
      if (stop) return stop;
      if (t.status === "completed" || t.status === "archived") return fail(409, "invalid_transition", "That task cannot be completed from its current status.");
      const r = bump(t, { status: "completed", completed_at: nowIso(), blocked_reason: null });
      resolveDependents(r.id);
      return json(200, r, { ETag: `"${r.version}"` });
    }
    if (sub === "restore" && method === "POST") {
      const stop = checkVersion(req, t);
      if (stop) return stop;
      const r = bump(t, { status: "todo", archived_at: null });
      return json(200, r, { ETag: `"${r.version}"` });
    }
    if (sub === "comments" && method === "POST") {
      const text = String((await body(req)).body ?? "").trim();
      if (text === "") return fail(422, "validation_failed", "A comment cannot be empty.");
      const c = { id: uuid(), task_id: t.id, author_id: me.user, body: text, mentions: [...text.matchAll(/@([\w-]+)/g)].map((x) => x[1]), created_at: nowIso() };
      data.comments.push(c);
      return json(201, c);
    }
    if (sub === "subtasks" && method === "GET") {
      const subtasks = (data.children.get(t.id) ?? []).map((cid) => ({ task: data.tasks.get(cid)!, depends_on: data.deps.get(cid) ?? [] }));
      return json(200, { subtasks });
    }
    if (sub === "agent-runs" && method === "GET") {
      const jobs = data.jobs.filter((j) => j.task_id === t.id);
      return json(200, { agent_runs: jobs.map((job) => ({ job, runs: data.runs.get(job.id) ?? [] })) });
    }
    if (sub === "decompose" && method === "POST") return json(202, startDecompose(t));
  }

  // Agent jobs
  if (path === "/api/v1/agent-jobs" && method === "GET") {
    const q = url.searchParams;
    let jobs = data.jobs.filter((j) => (q.get("status") ? j.status === q.get("status") : true));
    if (q.get("task_id")) jobs = jobs.filter((j) => j.task_id === q.get("task_id"));
    if (q.get("agent_type")) jobs = jobs.filter((j) => j.agent_type === q.get("agent_type"));
    jobs = [...jobs].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const { slice, next } = page(jobs, url);
    return json(200, { agent_jobs: slice, next_cursor: next });
  }
  if ((m = /^\/api\/v1\/agent-jobs\/([^/]+)(?:\/(apply|dismiss))?$/.exec(path))) {
    const i = data.jobs.findIndex((j) => j.id === m![1]);
    if (i < 0) return notFound("job");
    const job = data.jobs[i];
    if (!m[2] && method === "GET") return json(200, job);
    if (m[2] && method === "POST") {
      if (job.status === "completed" || job.status === "dismissed") return json(200, { job, changed: false });
      if (job.status !== "awaiting_approval") return fail(409, "not_awaiting_approval", "That job is not waiting for a decision.");
      const t = job.task_id ? data.tasks.get(job.task_id) : undefined;
      if (m[2] === "apply") {
        if (t && job.base_task_version !== null && t.version > job.base_task_version) {
          return fail(409, "stale_version", "The task changed since the agent proposed this. Dismiss it and let the agent look again.", { current_version: t.version });
        }
        if (t) proposalApplies(job, t);
      }
      data.jobs[i] = { ...job, status: m[2] === "apply" ? "completed" : "dismissed", decided_by: me.user, decided_at: nowIso(), updated_at: nowIso() };
      return json(200, { job: data.jobs[i], changed: true });
    }
  }

  // Notifications
  if (path === "/api/v1/notifications/in-app" && method === "GET") {
    const list = [...data.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const { slice, next } = page(list, url);
    return json(200, { notifications: slice, next_cursor: next });
  }
  if ((m = /^\/api\/v1\/notifications\/([^/]+)\/ack$/.exec(path)) && method === "POST") {
    const i = data.notifications.findIndex((n) => n.id === m![1]);
    if (i < 0) return notFound("notification");
    const b = await body(req);
    const signal = String(b.signal) as Schemas["AckSignal"];
    const hours = signal === "snoozed" ? Math.max(1, parseInt(String(b.duration ?? "1"), 10) || 1) : 0;
    const until = signal === "snoozed" ? new Date(Date.now() + hours * 3_600_000).toISOString() : null;
    data.notifications[i] = { ...data.notifications[i], read: true, signal, snoozed_until: until };
    return json(200, { notification_id: m[1], signal, snoozed_until: until, acked_at: nowIso() });
  }

  // Admin
  if (path.startsWith("/api/v1/admin/")) {
    if (me.role !== "admin") return fail(403, "forbidden", "Only an admin can do that.");
    if (path === "/api/v1/admin/learning/suggestions" && method === "GET") return json(200, { suggestions: data.suggestions });
    if ((m = /^\/api\/v1\/admin\/learning\/suggestions\/([^/]+)\/decision$/.exec(path)) && method === "POST") {
      const i = data.suggestions.findIndex((s) => s.id === m![1]);
      if (i < 0) return notFound("suggestion");
      const approve = (await body(req)).decision === "approve";
      data.suggestions[i] = { ...data.suggestions[i], status: approve ? "APPROVED" : "REJECTED" };
      return json(200, data.suggestions[i]);
    }
    if (path === "/api/v1/admin/outbox" && method === "GET") {
      const status = url.searchParams.get("status");
      const { slice, next } = page(data.outbox.filter((e) => !status || e.status === status), url);
      return json(200, { entries: slice, next_cursor: next });
    }
    if ((m = /^\/api\/v1\/admin\/outbox\/([^/]+)\/replay$/.exec(path)) && method === "POST") {
      const i = data.outbox.findIndex((e) => e.id === m![1]);
      if (i < 0) return notFound("outbox entry");
      if (data.outbox[i].status !== "dead_letter") return fail(409, "not_dead_letter", "Only a dead-lettered entry can be replayed.");
      data.outbox[i] = { ...data.outbox[i], status: "pending", attempts: 0, last_error: null, next_attempt_at: nowIso() };
      return json(200, data.outbox[i]);
    }
    if ((m = /^\/api\/v1\/admin\/agent-jobs\/([^/]+)\/runs$/.exec(path)) && method === "GET") {
      const job = data.jobs.find((j) => j.id === m![1]);
      return job ? json(200, { job, runs: data.runs.get(job.id) ?? [] }) : notFound("job");
    }
  }

  return fail(404, "not_found", "That route does not exist in the demo.");
}
