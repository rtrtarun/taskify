import { api, unwrap, type Schemas } from "./client";

export type Task = Schemas["Task"];
export type TaskDetail = Schemas["TaskDetail"];
export type TaskStatus = Schemas["TaskStatus"];
export type Priority = Schemas["Priority"];
export type TaskList = Schemas["TaskList"];

export const STATUSES: TaskStatus[] = ["todo", "in_progress", "blocked", "completed", "archived"];
export const BOARD_STATUSES: TaskStatus[] = ["todo", "in_progress", "blocked", "completed"];
export const PRIORITIES: Priority[] = ["p1_critical", "p2_high", "p3_medium", "p4_low"];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  completed: "Completed",
  archived: "Archived",
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  p1_critical: "P1 Critical",
  p2_high: "P2 High",
  p3_medium: "P3 Medium",
  p4_low: "P4 Low",
};

export interface TaskFilters {
  status?: TaskStatus;
  priority?: Priority;
  assignee_id?: string;
}

/** A page of tasks with the ETag that names it, kept to poll cheaply. */
export interface ListSnapshot {
  data: TaskList;
  etag: string | null;
}

/**
 * fetchTaskList reads one page. With the ETag of the last answer it sends
 * If-None-Match; a 304 returns null and the caller keeps what it has.
 */
export async function fetchTaskList(
  filters: TaskFilters,
  opts: { cursor?: string; etag?: string | null; limit?: number } = {},
): Promise<ListSnapshot | null> {
  const result = await api.GET("/api/v1/tasks", {
    params: {
      query: { ...filters, cursor: opts.cursor, limit: opts.limit ?? 50 },
      header: opts.etag ? { "If-None-Match": opts.etag } : {},
    },
    // The app does its own conditional requests; the browser's HTTP cache
    // would hide a 304 from it.
    cache: "no-store",
  });
  if (result.response.status === 304) return null;
  return { data: unwrap(result), etag: result.response.headers.get("ETag") };
}

export async function createTask(input: { workspace_id: string; title: string }): Promise<Task> {
  return unwrap(await api.POST("/api/v1/tasks", { body: input }));
}

/** updateTask sends a change with the version the user saw (If-Match). */
export async function updateTask(id: string, version: number, body: Schemas["TaskUpdate"]): Promise<Task> {
  return unwrap(
    await api.PATCH("/api/v1/tasks/{id}", {
      params: { path: { id }, header: { "If-Match": `"${version}"` } },
      body,
    }),
  );
}

export type Comment = Schemas["Comment"];

/**
 * pollTask reads a task with the ETag of the last answer, as If-None-Match.
 * A 304 returns null and the caller keeps what it has. The ETag covers the
 * comments as well as the version. cache: no-store keeps the browser's own
 * cache from hiding the 304.
 */
export async function pollTask(id: string, etag: string | null): Promise<{ data: TaskDetail; etag: string | null } | null> {
  const result = await api.GET("/api/v1/tasks/{id}", {
    params: { path: { id }, header: etag ? { "If-None-Match": etag } : {} },
    cache: "no-store",
  });
  if (result.response.status === 304) return null;
  return { data: unwrap(result), etag: result.response.headers.get("ETag") };
}

const ifMatch = (version: number) => ({ "If-Match": `"${version}"` });

export async function completeTask(id: string, version: number): Promise<Task> {
  return unwrap(await api.POST("/api/v1/tasks/{id}/complete", { params: { path: { id }, header: ifMatch(version) }, body: {} }));
}

export async function archiveTask(id: string, version: number): Promise<Task> {
  const result = await api.DELETE("/api/v1/tasks/{id}", { params: { path: { id }, header: ifMatch(version) } });
  return unwrap(result as { data?: Task; error?: unknown; response: Response });
}

export async function restoreTask(id: string, version: number): Promise<Task> {
  return unwrap(await api.POST("/api/v1/tasks/{id}/restore", { params: { path: { id }, header: ifMatch(version) } }));
}

export async function addComment(id: string, body: string): Promise<Comment> {
  return unwrap(await api.POST("/api/v1/tasks/{id}/comments", { params: { path: { id } }, body: { body } }));
}

export type TaskDependencies = Schemas["TaskDependencies"];

/** fetchDependencies reads the direct links of a task, in the two directions. */
export async function fetchDependencies(id: string): Promise<TaskDependencies> {
  return unwrap(await api.GET("/api/v1/tasks/{id}/dependencies", { params: { path: { id } } }));
}

/**
 * linkDependency makes task `id` wait on `dependsOn`, with the version the
 * user saw. The server refuses a cycle (409 dependency_cycle) and a link to
 * the task itself (422).
 */
export async function linkDependency(id: string, version: number, dependsOn: string): Promise<Task> {
  return unwrap(
    await api.POST("/api/v1/tasks/{id}/dependencies", {
      params: { path: { id }, header: ifMatch(version) },
      body: { depends_on: dependsOn },
    }),
  );
}

/** unlinkDependency removes the link from task `id` to `dependsOn`. */
export async function unlinkDependency(id: string, version: number, dependsOn: string): Promise<Task> {
  const result = await api.DELETE("/api/v1/tasks/{id}/dependencies/{depends_on}", {
    params: { path: { id, depends_on: dependsOn }, header: ifMatch(version) },
  });
  return unwrap(result as { data?: Task; error?: unknown; response: Response });
}

const HEX_PREFIX = /^[0-9a-f-]{4,36}$/i;

/**
 * searchTasks finds tasks of the workspace for a typeahead. The API has no
 * text search: the function reads the newest open tasks and keeps those whose
 * title holds the query. A query that looks like the start of an ID also asks
 * the server for the tasks with that ID prefix.
 */
export async function searchTasks(query: string, limit = 8): Promise<Task[]> {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const reads = [api.GET("/api/v1/tasks", { params: { query: { limit: 200 } } })];
  if (HEX_PREFIX.test(q)) reads.push(api.GET("/api/v1/tasks", { params: { query: { id_prefix: q, limit: 20 } } }));
  const lists = await Promise.all(reads.map(async (r) => unwrap(await r).tasks));
  const seen = new Set<string>();
  const out: Task[] = [];
  for (const t of lists.flat()) {
    if (seen.has(t.id) || !(t.title.toLowerCase().includes(q) || t.id.startsWith(q))) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out.slice(0, limit);
}
