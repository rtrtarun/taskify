import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { usePageCommands } from "../../components/PageCommands";
import { stateAnchor, useTaskActions } from "../../components/TaskActions";
import { useOpenTask } from "../../components/TaskLink";
import { quoteAttr } from "../../components/format";
import { useHotkeys } from "../../hooks/useHotkeys";
import { fetchTaskList, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, type Priority, type Task, type TaskFilters, type TaskStatus } from "../../api/tasks";
import ErrorMessage, { describeError } from "../../components/ErrorMessage";
import { Icon } from "../../components/Icon";
import { useAuth } from "../../auth/AuthProvider";
import { useCreateTask, useMoveTask, useTaskList } from "../../hooks/useTaskList";
import { useWorkspaces } from "../../hooks/useWorkspaces";
import TaskBoard, { boardOrder } from "./TaskBoard";
import TaskList, { listOrder } from "./TaskList";

/** Moves focus to the title link of a row, so that the row is seen and Enter opens it. */
function focusRow(id: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row="${quoteAttr(id)}"] [data-task-link]`)?.focus());
}

function filtersFrom(params: URLSearchParams, userId: string | undefined): TaskFilters {
  const f: TaskFilters = {};
  const status = params.get("status");
  const priority = params.get("priority");
  if (status && (STATUSES as string[]).includes(status)) f.status = status as TaskStatus;
  if (priority && (PRIORITIES as string[]).includes(priority)) f.priority = priority as Priority;
  if (params.get("mine") === "1" && userId) f.assignee_id = userId;
  return f;
}

export default function TasksPage({ pollMs }: { pollMs?: number }) {
  const { identity } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "board" ? "board" : "list";
  const filters = filtersFrom(params, identity?.userId);
  const list = useTaskList(filters, pollMs);
  const qc = useQueryClient();

  // Pages after the first, fetched on request and dropped when the filters change.
  const filterKey = JSON.stringify(filters);
  const [more, setMore] = useState<{ key: string; tasks: Task[]; cursor: string | null } | null>(null);
  const [moreError, setMoreError] = useState<unknown>(null);
  const extra = more && more.key === filterKey ? more : null;

  const first = list.data?.data;
  const cursor = extra ? extra.cursor : (first?.next_cursor ?? null);
  const tasks = (() => {
    if (!first) return [];
    const seen = new Set(first.tasks.map((t) => t.id));
    return [...first.tasks, ...(extra?.tasks ?? []).filter((t) => !seen.has(t.id))];
  })();

  async function loadMore() {
    if (!cursor) return;
    setMoreError(null);
    try {
      const page = await fetchTaskList(filters, { cursor });
      if (!page) return;
      setMore({ key: filterKey, tasks: [...(extra?.tasks ?? []), ...page.data.tasks], cursor: page.data.next_cursor });
    } catch (e) {
      setMoreError(e);
    }
  }

  // The selected task: the one the drawer shows, or the last one J, K, a
  // click, or focus moved to. J and K move it; Enter opens it in the drawer.
  const drawerId = params.get("task");
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    if (drawerId) setPicked(drawerId);
  }, [drawerId]);
  const ordered = view === "board" ? boardOrder(tasks) : listOrder(tasks);
  const selectedId = drawerId ?? picked;
  const selected = ordered.find((t) => t.id === selectedId) ?? null;
  const openTask = useOpenTask();
  const { openPicker } = useTaskActions();

  function step(delta: number) {
    if (ordered.length === 0) return;
    const at = ordered.findIndex((t) => t.id === selectedId);
    const next = ordered[at < 0 ? (delta > 0 ? 0 : ordered.length - 1) : Math.min(Math.max(at + delta, 0), ordered.length - 1)];
    setPicked(next.id);
    if (drawerId) openTask(next.id, { replace: true });
    focusRow(next.id);
  }
  const refOf = (t: Task) => ({ id: t.id, title: t.title, status: t.status, version: t.version });
  const pick = (t: Task, anchor?: HTMLElement | null) => openPicker(refOf(t), anchor ?? stateAnchor(t.id));
  const block = (t: Task) => openPicker(refOf(t), stateAnchor(t.id), "block");

  useHotkeys({
    j: () => step(1),
    k: () => step(-1),
    enter: selected ? () => openTask(selected.id) : undefined,
    // With the drawer open, the drawer takes E and B.
    e: selected && !drawerId ? () => pick(selected) : undefined,
    b: selected && !drawerId ? () => block(selected) : undefined,
  });
  usePageCommands([
    { id: "next", label: "Select the next task", hint: "J", run: () => step(1) },
    { id: "prev", label: "Select the previous task", hint: "K", run: () => step(-1) },
    ...(selected && !drawerId
      ? [
          { id: "open", label: `Open "${selected.title}"`, hint: "Enter", run: () => openTask(selected.id) },
          { id: "state", label: `Change the state of "${selected.title}"`, hint: "E", run: () => pick(selected) },
          { id: "block", label: `Block "${selected.title}"`, hint: "B", run: () => block(selected) },
        ]
      : []),
  ]);

  function setParam(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  }

  // Quick add needs a workspace: a picker over the tenant's workspaces. If
  // that list cannot be read, the field falls back to text, starting as the
  // workspace of a task already on screen.
  const [title, setTitle] = useState("");
  const [workspace, setWorkspace] = useState("");
  const workspaces = useWorkspaces();
  const choices = workspaces.data ?? [];
  const defaultWorkspace = choices[0]?.id ?? first?.tasks[0]?.workspace_id ?? "";
  useEffect(() => {
    setWorkspace((w) => w || defaultWorkspace);
  }, [defaultWorkspace]);
  const create = useCreateTask();
  const titleInput = useRef<HTMLInputElement>(null);
  const wantsNew = params.get("new") === "1";
  useEffect(() => {
    if (wantsNew) titleInput.current?.focus();
  }, [wantsNew]);
  const move = useMoveTask();

  function add(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      { workspace_id: workspace.trim(), title: title.trim() },
      { onSuccess: () => setTitle("") },
    );
  }

  return (
    <main className="tasks-page">
      <div className="page-head">
        <h1>Tasks</h1>
        {first && <span className="n">{tasks.length}</span>}
        <div role="group" aria-label="View" className="seg">
          <button type="button" aria-pressed={view === "list"} onClick={() => setParam("view", "")}>
            <Icon name="list" />
            List
          </button>
          <button type="button" aria-pressed={view === "board"} onClick={() => setParam("view", "board")}>
            <Icon name="board" />
            Board
          </button>
        </div>
      </div>

      <form onSubmit={add} className="quick-add" aria-label="Add a task">
        <label>
          Title
          <input ref={titleInput} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        </label>
        <label>
          Workspace
          {choices.length > 0 ? (
            <select value={workspace} onChange={(e) => setWorkspace(e.target.value)} required>
              {choices.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          ) : (
            <input value={workspace} onChange={(e) => setWorkspace(e.target.value)} required />
          )}
        </label>
        <button type="submit" disabled={create.isPending || title.trim() === "" || workspace.trim() === ""}>
          <Icon name="plus" />
          {create.isPending ? "Adding..." : "Add task"}
        </button>
      </form>
      {create.isError && <ErrorMessage error={create.error} />}

      <div className="filters" role="group" aria-label="Filters">
        <label>
          Status
          <select value={params.get("status") ?? ""} onChange={(e) => setParam("status", e.target.value)}>
            <option value="">Open (all but archived)</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select value={params.get("priority") ?? ""} onChange={(e) => setParam("priority", e.target.value)}>
            <option value="">Any</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={params.get("mine") === "1"} onChange={(e) => setParam("mine", e.target.checked ? "1" : "")} />
          Assigned to me
        </label>
      </div>

      {move.isError && <ErrorMessage error={move.error} />}

      {list.isPending && <p role="status">Loading tasks...</p>}
      {list.isError && !first && <ErrorMessage error={list.error} onRetry={() => void list.refetch()} />}
      {list.isError && first && <p role="status">Could not refresh: {describeError(list.error)} Showing the last list.</p>}

      {first && tasks.length === 0 && (
        <p>{Object.keys(filters).length > 0 ? "No tasks match these filters." : "No tasks yet. Add the first one above."}</p>
      )}
      {first && tasks.length > 0 && (
        <>
          {view === "board" ? (
            <TaskBoard
              tasks={tasks}
              onMove={(task, status) => move.mutate({ id: task.id, version: task.version, status })}
              selected={selectedId}
              onSelect={setPicked}
              onPick={pick}
            />
          ) : (
            <TaskList tasks={tasks} selected={selectedId} onSelect={setPicked} onPick={pick} />
          )}
          {cursor && (
            <button type="button" onClick={() => void loadMore()}>
              Load more
            </button>
          )}
          {moreError != null && <ErrorMessage error={moreError} />}
        </>
      )}
      <div className="page-foot">
        <button type="button" className="link" onClick={() => void qc.invalidateQueries({ queryKey: ["tasks"] })}>
          Refresh
        </button>
        <p className="hints" aria-hidden="true">
          <span>
            <kbd>J</kbd>
            <kbd>K</kbd> move
          </span>
          <span>
            <kbd>Enter</kbd> open
          </span>
          <span>
            <kbd>E</kbd> state
          </span>
          <span>
            <kbd>1</kbd>-<kbd>5</kbd> pick a state
          </span>
          <span>
            <kbd>B</kbd> block
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
          <span>
            <kbd>Ctrl</kbd>
            <kbd>K</kbd> commands
          </span>
          <span>
            <kbd>C</kbd> new task
          </span>
        </p>
      </div>
    </main>
  );
}
