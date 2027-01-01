import { useState, type FormEvent, type Ref } from "react";
import { Link } from "react-router-dom";
import { ApiError, type Schemas } from "../../api/client";
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, type Priority, type TaskDetail, type TaskStatus } from "../../api/tasks";
import { PriorityBadge, StatusBadge } from "../../components/Badge";
import ErrorMessage from "../../components/ErrorMessage";
import { Avatar, Icon } from "../../components/Icon";
import { shortDate } from "../../components/format";
import AgentActivity from "./AgentActivity";
import DependencyRoute, { LockPill } from "./DependencyRoute";
import Subtasks from "./Subtasks";
import {
  useAddComment,
  useArchiveTask,
  useCompleteTask,
  useRestoreTask,
  useUpdateTask,
} from "../../hooks/useTaskDetail";

/** The text fields the user edits together and saves with one button. */
interface Draft {
  title: string;
  description: string;
  assignee: string;
  labels: string;
  watchers: string;
  due: string; // value of a datetime-local input
}

const list = (s: string): string[] => s.split(",").map((x) => x.trim()).filter(Boolean);
const toLocal = (iso: string | null): string => (iso ? new Date(iso).toISOString().slice(0, 16) : "");

function draftFrom(t: TaskDetail): Draft {
  return {
    title: t.title,
    description: t.description,
    assignee: t.assignee_id ?? "",
    labels: t.labels.join(", "),
    watchers: t.watcher_ids.join(", "),
    due: toLocal(t.due_at),
  };
}

/** The fields of the draft that differ from the task, in the shape the API takes. */
function changesFrom(t: TaskDetail, d: Draft): Schemas["TaskUpdate"] {
  const c: Schemas["TaskUpdate"] = {};
  if (d.title.trim() !== t.title) c.title = d.title.trim();
  if (d.description !== t.description) c.description = d.description;
  if (d.assignee.trim() !== (t.assignee_id ?? "")) c.assignee_id = d.assignee.trim() || null;
  if (JSON.stringify(list(d.labels)) !== JSON.stringify(t.labels)) c.labels = list(d.labels);
  if (JSON.stringify(list(d.watchers)) !== JSON.stringify(t.watcher_ids)) c.watcher_ids = list(d.watchers);
  if (d.due !== toLocal(t.due_at)) c.due_at = d.due ? new Date(d.due + "Z").toISOString() : null;
  return c;
}

export const isVersionConflict = (m: { error: unknown }) => m.error instanceof ApiError && m.error.code === "version_conflict";

/**
 * TaskView is the body of a task: fields, actions, dependencies, subtasks,
 * agent activity, and comments. The detail page shows it as a full page.
 * The inspector drawer shows the same view beside a list; there the title
 * is a second-level heading, and Archive and Restore are in the drawer's
 * header.
 */
export default function TaskView({ task, variant, titleRef }: { task: TaskDetail; variant: "page" | "drawer"; titleRef?: Ref<HTMLHeadingElement> }) {
  const update = useUpdateTask(task.id);
  const complete = useCompleteTask(task.id);
  const archive = useArchiveTask(task.id);
  const restore = useRestoreTask(task.id);
  const comment = useAddComment(task.id);

  const [draft, setDraft] = useState<Draft | null>(null);
  // What the user tried to save when the server said the task had changed.
  const [lost, setLost] = useState<string[] | null>(null);
  const [commentText, setCommentText] = useState("");

  const shown = draft ?? draftFrom(task);
  const set = (field: keyof Draft, value: string) => setDraft({ ...shown, [field]: value });
  const changes = draft ? changesFrom(task, draft) : {};
  const dirty = Object.keys(changes).length > 0;
  const page = variant === "page";

  function save(vars: Schemas["TaskUpdate"], after?: () => void) {
    update.mutate(
      { changes: vars, version: task.version },
      {
        onSuccess: () => {
          setLost(null);
          after?.();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "version_conflict") {
            // Nothing is dropped silently: the edit is listed in the notice.
            setLost(Object.entries(vars).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v ?? "none")}`));
            setDraft(null);
          }
        },
      },
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (dirty) save(changes, () => setDraft(null));
  }

  function act(m: typeof complete) {
    m.mutate(task.version, { onSuccess: () => setLost(null) });
  }

  const actionError = [complete, archive, restore].find((m) => m.isError && !isVersionConflict(m));
  const actionConflict = [complete, archive, restore].some((m) => m.isError && isVersionConflict(m));
  const updateConflict = update.isError && isVersionConflict(update);
  const open = task.status !== "completed" && task.status !== "archived";
  const Title = page ? "h1" : "h2";

  return (
    <>
      {page && (
        <p className="back">
          <Link to="/tasks">
            <Icon name="back" />
            Back to tasks
          </Link>
          <Link to={`/tasks/${task.id}/graph`}>
            <Icon name="graph" />
            Dependency graph
          </Link>
        </p>
      )}
      <Title ref={titleRef} tabIndex={-1} className="task-title">
        {task.title}
      </Title>
      <p className="pills">
        <StatusBadge status={task.status} />
        <PriorityBadge priority={task.priority} />
        <LockPill task={task} />
        {task.due_at && (
          <span className="chip">
            <Icon name="flag" />
            Due <time dateTime={task.due_at}>{shortDate(task.due_at)}</time>
          </span>
        )}
        {task.labels.map((l) => (
          <span key={l} className="label-tag">
            {l}
          </span>
        ))}
      </p>
      <p className="meta">
        {STATUS_LABEL[task.status]} - version {task.version} - created by {task.creator_id} in {task.workspace_id}
        {task.blocked_reason ? ` - blocked: ${task.blocked_reason}` : ""}
      </p>

      {(updateConflict || actionConflict) && (
        <div role="alert" className="conflict">
          <p>Someone else changed this task first, so your change was not saved. The latest version is shown below.</p>
          {lost && lost.length > 0 && (
            <>
              <p>What you tried to save:</p>
              <ul>
                {lost.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {update.isError && !updateConflict && <ErrorMessage error={update.error} />}
      {actionError && <ErrorMessage error={actionError.error} />}

      <div className="actions" role="group" aria-label="Task actions">
        {open && (
          <button type="button" className="primary" onClick={() => act(complete)} disabled={complete.isPending}>
            Complete
          </button>
        )}
        {page &&
          (task.status !== "archived" ? (
            <button type="button" onClick={() => act(archive)} disabled={archive.isPending}>
              Archive
            </button>
          ) : (
            <button type="button" onClick={() => act(restore)} disabled={restore.isPending}>
              Restore
            </button>
          ))}
        <label>
          Status
          <select
            value={task.status}
            onChange={(e) => save({ status: e.target.value as TaskStatus })}
            disabled={task.status === "archived"}
          >
            {STATUSES.filter((s) => s !== "archived").map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
            {task.status === "archived" && <option value="archived">Archived</option>}
          </select>
        </label>
        <label>
          Priority
          <select value={task.priority} onChange={(e) => save({ priority: e.target.value as Priority })}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <form onSubmit={submit} className="edit" aria-label="Edit task">
        <label>
          Title
          <input value={shown.title} onChange={(e) => set("title", e.target.value)} required maxLength={200} />
        </label>
        <label>
          Description
          <textarea value={shown.description} onChange={(e) => set("description", e.target.value)} rows={page ? 5 : 3} />
        </label>
        <label>
          Assignee
          <input value={shown.assignee} onChange={(e) => set("assignee", e.target.value)} placeholder="Unassigned" />
        </label>
        <label>
          Labels (comma separated)
          <input value={shown.labels} onChange={(e) => set("labels", e.target.value)} />
        </label>
        <label>
          Watchers (comma separated)
          <input value={shown.watchers} onChange={(e) => set("watchers", e.target.value)} />
        </label>
        <label>
          Due (UTC)
          <input type="datetime-local" value={shown.due} onChange={(e) => set("due", e.target.value)} />
        </label>
        <button type="submit" disabled={!dirty || update.isPending}>
          {update.isPending ? "Saving..." : "Save changes"}
        </button>
      </form>

      <DependencyRoute task={task} />
      <Subtasks taskId={task.id} taskStatus={task.status} />
      <AgentActivity taskId={task.id} />

      <section aria-labelledby={`comments-${task.id}`}>
        <h2 id={`comments-${task.id}`}>Comments</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            comment.mutate(commentText.trim(), { onSuccess: () => setCommentText("") });
          }}
          aria-label="Add a comment"
        >
          <label>
            Comment
            <textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} rows={3} required />
          </label>
          <button type="submit" disabled={comment.isPending || commentText.trim() === ""}>
            {comment.isPending ? "Posting..." : "Add comment"}
          </button>
        </form>
        {comment.isError && <ErrorMessage error={comment.error} />}
        {task.comments.length === 0 ? (
          <p>No comments yet.</p>
        ) : (
          <ul className="comments">
            {task.comments.map((c) => (
              <li key={c.id}>
                <Avatar id={c.author_id} />
                <strong>{c.author_id}</strong>{" "}
                <time dateTime={c.created_at}>{new Date(c.created_at).toLocaleString()}</time>
                <p className="body">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
