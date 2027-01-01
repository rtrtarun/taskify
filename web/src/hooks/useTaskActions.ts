import { addComment, archiveTask, completeTask, pollTask, restoreTask, updateTask, type Task, type TaskStatus } from "../api/tasks";

/** The states a person can pick, in the order of the picker and its keys 1 to 5. */
export const PICKER_STATES: TaskStatus[] = ["todo", "in_progress", "blocked", "completed", "archived"];

/** What the picker needs to know about a task. The version is read from the server when it is not known. */
export interface TaskRef {
  id: string;
  title: string;
  status: TaskStatus;
  version?: number;
}

const BEFORE_KEY = (id: string) => `taskify.before-blocked.${id}`;

/**
 * The state a task had before this browser blocked it. The API does not
 * return the server's own record of it (departure D88), so the web keeps it
 * when it blocks a task. It is only the default of the picker.
 */
export function stateBeforeBlocked(id: string): TaskStatus | null {
  try {
    const v = localStorage.getItem(BEFORE_KEY(id));
    return v === "todo" || v === "in_progress" ? v : null;
  } catch {
    return null;
  }
}

function rememberBeforeBlocked(id: string, status: TaskStatus): void {
  try {
    if (status === "todo" || status === "in_progress") localStorage.setItem(BEFORE_KEY(id), status);
  } catch {
    // No storage: the picker falls back to its usual default.
  }
}

/** The state the picker offers first: the current one, or for a blocked task the one before it. */
export function defaultPick(ref: Pick<TaskRef, "id" | "status">): TaskStatus {
  if (ref.status !== "blocked") return ref.status;
  return stateBeforeBlocked(ref.id) ?? "in_progress";
}

export interface SetStateVars {
  task: TaskRef;
  to: TaskStatus;
  /** Required to block: it is posted as a comment, because the task has no field for it. */
  reason?: string;
}

async function versionOf(task: TaskRef): Promise<number> {
  if (task.version !== undefined) return task.version;
  const latest = await pollTask(task.id, null);
  return latest!.data.version;
}

/**
 * setTaskState moves a task to a state with the endpoint that matches the
 * taskctl verb: complete, archive (delete), restore, or an update of the
 * status. The server decides whether the move is allowed.
 */
export async function setTaskState({ task, to, reason }: SetStateVars): Promise<Task> {
  let version = await versionOf(task);
  let from = task.status;
  if (from === "archived" && to !== "archived") {
    const restored = await restoreTask(task.id, version);
    if (restored.status === to) return restored;
    version = restored.version;
    from = restored.status;
  }
  if (to === "archived") return archiveTask(task.id, version);
  if (to === "completed") return completeTask(task.id, version);
  const moved = await updateTask(task.id, version, { status: to });
  if (to === "blocked") {
    rememberBeforeBlocked(task.id, from);
    if (reason && reason.trim() !== "") await addComment(task.id, `Blocked: ${reason.trim()}`);
  }
  return moved;
}
