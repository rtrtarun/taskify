import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import type { Task, TaskDetail } from "../../api/tasks";
import { SessionStore } from "../../auth/session";
import { json, meHandler, mockApi, renderWithProviders, signInAs, type Call } from "../../test-utils";
import DependencyRoute, { linkErrorText } from "./DependencyRoute";
import { ApiError } from "../../api/client";

afterEach(() => vi.unstubAllGlobals());

const ID = "0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";
const UP = "0193a1b2-c3d4-7e5f-8a6b-aaaaaaaaaaaa";
const OTHER = "0193a1b2-c3d4-7e5f-8a6b-bbbbbbbbbbbb";

function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    id, tenant_id: "tenant_acme", workspace_id: "ws_core", title, description: "", status: "todo", priority: "p3_medium",
    creator_id: "usr_bob", assignee_id: null, labels: [], metadata: {}, watcher_ids: [], due_at: null, remind_at: null,
    completed_at: null, archived_at: null, blocked_reason: null, version: 1, created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z", ...over,
  } as Task;
}
const detail = (over: Partial<TaskDetail> = {}): TaskDetail => ({ ...task(ID, "Book the venue"), comments: [], ...over }) as TaskDetail;

const isDeps = (c: Call) => c.method === "GET" && c.path === `/api/v1/tasks/${ID}/dependencies`;
const isLink = (c: Call) => c.method === "POST" && c.path === `/api/v1/tasks/${ID}/dependencies`;
const quiet = (c: Call) => (c.path === "/api/v1/agent-jobs" ? json(200, { agent_jobs: [], next_cursor: null }) : undefined);
const search = (c: Call) => (c.method === "GET" && c.path === "/api/v1/tasks" ? json(200, { tasks: [task(UP, "Get the budget"), task(OTHER, "Print the flyers"), task(ID, "Book the venue")], next_cursor: null }) : undefined);

async function setup(t: TaskDetail, ...handlers: Parameters<typeof mockApi>) {
  const api = mockApi(meHandler("member"), ...handlers, search, quiet);
  const store = new SessionStore();
  await signInAs(store);
  return { api, ...renderWithProviders(<DependencyRoute task={t} />, { store }) };
}

test("lists the links from the API, in both directions", async () => {
  await setup(detail({ status: "blocked", blocked_reason: "dependency" }), (c) =>
    isDeps(c) ? json(200, { task_id: ID, depends_on: [task(UP, "Get the budget")], dependents: [task(OTHER, "Print the flyers")] }) : undefined,
  );
  expect(await within(await screen.findByRole("list", { name: "Waits on" })).findByRole("link", { name: "Get the budget" })).toBeInTheDocument();
  expect(within(screen.getByRole("list", { name: "Waiting for this" })).getByRole("link", { name: "Print the flyers" })).toBeInTheDocument();
});

test("links a task found by the typeahead, with the version the user saw", async () => {
  let linked = false;
  const { api } = await setup(detail({ version: 4 }), (c) => {
    if (isDeps(c)) return json(200, { task_id: ID, depends_on: linked ? [task(UP, "Get the budget")] : [], dependents: [] });
    if (isLink(c)) {
      linked = true;
      return json(200, task(ID, "Book the venue", { status: "blocked", blocked_reason: "dependency", version: 5 }), { ETag: '"5"' });
    }
    return undefined;
  });
  await userEvent.click(await screen.findByRole("button", { name: "+ Link dependency" }));
  const box = screen.getByRole("combobox", { name: "Task to wait on" });
  expect(box).toHaveFocus();
  await userEvent.type(box, "budget");
  const option = await screen.findByRole("option", { name: /Get the budget/ });
  expect(screen.queryByRole("option", { name: /Print the flyers/ })).not.toBeInTheDocument();
  expect(option).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(api.calls.filter(isLink)).toHaveLength(1));
  const call = api.calls.find(isLink)!;
  expect(call.headers.get("If-Match")).toBe('"4"');
  expect(call.body).toEqual({ depends_on: UP });
  expect(await within(await screen.findByRole("list", { name: "Waits on" })).findByRole("link", { name: "Get the budget" })).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

test("shows a cycle (409) and a self-link (422) inline, and keeps the typeahead open", async () => {
  await setup(detail(), (c) => {
    if (isDeps(c)) return json(200, { task_id: ID, depends_on: [], dependents: [] });
    if (isLink(c)) {
      const to = (c.body as { depends_on: string }).depends_on;
      return to === ID
        ? json(422, { error: { code: "validation_failed", message: "a task cannot depend on itself" } })
        : json(409, { error: { code: "dependency_cycle", message: "cycle" } });
    }
    return undefined;
  });
  await userEvent.click(await screen.findByRole("button", { name: "+ Link dependency" }));
  await userEvent.type(screen.getByRole("combobox"), "the");
  await userEvent.click(await screen.findByRole("option", { name: /Print the flyers/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("would make a loop");

  await userEvent.clear(screen.getByRole("combobox"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await userEvent.type(screen.getByRole("combobox"), "venue");
  const self = await screen.findByRole("option", { name: /Book the venue/ });
  expect(self).toHaveTextContent("This task");
  await userEvent.click(self);
  expect(await screen.findByRole("alert")).toHaveTextContent("cannot wait on itself");
  expect(screen.getByRole("combobox")).toBeInTheDocument();

  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

test("unlinks an upstream task", async () => {
  let linked = true;
  const { api } = await setup(detail({ status: "blocked", blocked_reason: "dependency", version: 2 }), (c) => {
    if (isDeps(c)) return json(200, { task_id: ID, depends_on: linked ? [task(UP, "Get the budget")] : [], dependents: [] });
    if (c.method === "DELETE" && c.path === `/api/v1/tasks/${ID}/dependencies/${UP}`) {
      linked = false;
      return json(200, task(ID, "Book the venue", { version: 3 }), { ETag: '"3"' });
    }
    return undefined;
  });
  await userEvent.click(await screen.findByRole("button", { name: "Unlink: stop waiting on Get the budget" }));
  await waitFor(() => expect(screen.queryByRole("list", { name: "Waits on" })).not.toBeInTheDocument());
  const del = api.calls.find((c) => c.method === "DELETE")!;
  expect(del.headers.get("If-Match")).toBe('"2"');
});

test("the inline messages go by the error code", () => {
  expect(linkErrorText(new ApiError(409, { error: { code: "version_conflict", message: "x" } }))).toContain("changed this task first");
  expect(linkErrorText(new ApiError(404, { error: { code: "not_found", message: "x" } }))).toContain("no longer exists");
  expect(linkErrorText(new Error("boom"))).toContain("Something went wrong");
});
