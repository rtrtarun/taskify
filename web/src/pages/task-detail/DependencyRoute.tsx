import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../api/client";
import { STATUS_LABEL, type Task, type TaskDetail } from "../../api/tasks";
import { describeError } from "../../components/ErrorMessage";
import { Icon, StatusIcon } from "../../components/Icon";
import TaskLink from "../../components/TaskLink";
import { shortId } from "../../components/format";
import { blockerOf, useDependencyIndex, type DependencyIndex, type DepTask } from "../../hooks/useDependencies";
import { useLinkDependency, useTaskDependencies, useTaskSearch, useUnlinkDependency } from "../../hooks/useTaskDependencies";

function Row({ t, onUnlink, busy }: { t: DepTask; onUnlink?: () => void; busy?: boolean }) {
  return (
    <li>
      <StatusIcon status={t.status} />
      <span className="t-id">{shortId(t.id)}</span>
      <TaskLink id={t.id}>{t.title}</TaskLink>
      <span className="state-word">{STATUS_LABEL[t.status] ?? t.status}</span>
      {onUnlink && (
        <button type="button" className="ghost icon-btn unlink" onClick={onUnlink} disabled={busy} aria-label={`Unlink: stop waiting on ${t.title}`} title="Unlink">
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}

const known = (index: DependencyIndex, ids: string[]): DepTask[] => ids.map((id) => index.tasks.get(id) ?? { id, title: "A task you cannot see here", status: "todo" as const });

const toDep = (t: Task): DepTask => ({ id: t.id, title: t.title, status: t.status });

/** The message for a refused link or unlink, shown next to the control. It goes by the error code. */
export function linkErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "dependency_cycle") return "This link would make a loop: that task already waits on this one, directly or through other tasks. Nothing was changed.";
    if (err.status === 422) return "A task cannot wait on itself. Pick another task.";
    if (err.code === "version_conflict") return "Someone changed this task first. The task was read again; try once more.";
  }
  return describeError(err);
}

/**
 * The typeahead that links the task to another task of the workspace. It is
 * a combobox: type to search, arrows to move, Enter to link, Esc to close.
 * The server decides whether the link is allowed; a refusal shows inline.
 */
function LinkControl({ task, onDone }: { task: TaskDetail; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const link = useLinkDependency(task.id);
  const search = useTaskSearch(debounced);
  const results = search.data ?? [];

  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(t);
  }, [query]);

  function choose(t: Task) {
    link.mutate({ version: task.version, dependsOn: t.id }, { onSuccess: onDone });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results[active]) choose(results[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onDone();
    }
  }

  const open = debounced.trim() !== "";
  return (
    <div className="link-dep">
      <label>
        Task to wait on
        <input
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? `${listId}-${results[active].id}` : undefined}
          value={query}
          placeholder="Search by title or ID"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            link.reset();
          }}
          onKeyDown={onKeyDown}
          disabled={link.isPending}
        />
      </label>
      {open && (
        <ul id={listId} role="listbox" aria-label="Matching tasks">
          {search.isPending && <li className="empty">Searching...</li>}
          {search.isError && <li className="empty">{describeError(search.error)}</li>}
          {search.isSuccess && results.length === 0 && <li className="empty">No task matches.</li>}
          {results.map((t, i) => (
            <li
              key={t.id}
              id={`${listId}-${t.id}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(t)}
              onMouseEnter={() => setActive(i)}
            >
              <StatusIcon status={t.status} />
              <span className="t-id">{shortId(t.id)}</span>
              <span className="link-dep-title">{t.title}</span>
              {t.id === task.id && <span className="state-word">This task</span>}
            </li>
          ))}
        </ul>
      )}
      {link.isPending && <p role="status">Linking...</p>}
      {link.isError && (
        <p role="alert" className="field-error">
          {linkErrorText(link.error)}
        </p>
      )}
      <button type="button" className="ghost" onClick={onDone}>
        Cancel
      </button>
    </div>
  );
}

/**
 * The route of a task through its dependencies: what it waits on, the task,
 * and what waits for it. The links come from GET /tasks/{id}/dependencies
 * (milestone F4); until that answers, or if it fails, from the dependency
 * index. A person links the task to another task, and unlinks what it
 * waits on.
 */
export default function DependencyRoute({ task }: { task: TaskDetail }) {
  const index = useDependencyIndex().data;
  const deps = useTaskDependencies(task.id);
  const unlink = useUnlinkDependency(task.id);
  const [adding, setAdding] = useState(false);
  const [unlinking, setUnlinking] = useState<string | null>(null);

  const up = deps.data ? deps.data.depends_on.map(toDep) : index ? known(index, index.waitsOn.get(task.id) ?? []) : [];
  const down = deps.data ? deps.data.dependents.map(toDep) : index ? known(index, index.waitedOnBy.get(task.id) ?? []) : [];
  const dependencyBlock = task.status === "blocked" && task.blocked_reason === "dependency";
  const canUnlink = deps.data !== undefined;

  return (
    <section aria-labelledby={`deps-${task.id}`} className="dep-route">
      <h2 id={`deps-${task.id}`}>Dependencies</h2>
      <p className="route-cap">Waits on</p>
      {up.length > 0 ? (
        <ul aria-label="Waits on">
          {up.map((t) => (
            <Row
              key={t.id}
              t={t}
              busy={unlink.isPending}
              onUnlink={
                canUnlink
                  ? () => {
                      setUnlinking(t.id);
                      unlink.mutate({ version: task.version, dependsOn: t.id });
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      ) : (
        <p className="none">{dependencyBlock ? "A task that this view cannot show." : "Nothing."}</p>
      )}
      {unlink.isError && unlinking && (
        <p role="alert" className="field-error">
          {linkErrorText(unlink.error)}
        </p>
      )}
      {adding ? (
        <LinkControl task={task} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className="ghost add-dep" onClick={() => setAdding(true)}>
          + Link dependency
        </button>
      )}
      <p className="route-this">
        <StatusIcon status={task.status} />
        <span>This task</span>
      </p>
      <p className="route-cap">Waiting for this</p>
      {down.length > 0 ? (
        <ul aria-label="Waiting for this">
          {down.map((t) => (
            <Row key={t.id} t={t} />
          ))}
        </ul>
      ) : (
        <p className="none">Nothing.</p>
      )}
      {up.length + down.length > 0 && (
        <p>
          <Link to={`/tasks/${task.id}/graph`}>Show the dependency graph</Link>
        </p>
      )}
    </section>
  );
}

/**
 * The lock pill of a task that a dependency blocks. It opens the blocking
 * task. When the index does not know that task, the pill only says why.
 */
export function LockPill({ task }: { task: { id: string; status: string; blocked_reason: string | null } }) {
  const index = useDependencyIndex().data;
  if (task.status !== "blocked" || task.blocked_reason !== "dependency") return null;
  const blocker = blockerOf(index, task.id);
  if (!blocker) {
    return (
      <span className="lock-pill" title="Blocked by a dependency">
        <Icon name="lock" />
        Waits
      </span>
    );
  }
  return (
    <TaskLink id={blocker.id} className="lock-pill">
      <Icon name="lock" />
      <span className="visually-hidden">Blocked by </span>
      <span className="t-id">{shortId(blocker.id)}</span>
      <span className="visually-hidden">: {blocker.title}</span>
    </TaskLink>
  );
}
