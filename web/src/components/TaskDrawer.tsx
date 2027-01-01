import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../api/client";
import type { TaskDetail } from "../api/tasks";
import { isTypingTarget, useHotkeys } from "../hooks/useHotkeys";
import { useArchiveTask, useRestoreTask, useTaskDetail } from "../hooks/useTaskDetail";
import TaskView, { isVersionConflict } from "../pages/task-detail/TaskView";
import ErrorMessage, { describeError } from "./ErrorMessage";
import { shortId } from "./format";
import { Icon } from "./Icon";
import { usePageCommands } from "./PageCommands";
import { useTaskActions } from "./TaskActions";

/**
 * The inspector drawer: a 420px panel on the right of a list, with the same
 * view of a task as its full page. It does not trap focus: Tab moves on to
 * the rest of the page. Esc closes it. Below 48rem it covers the screen.
 */
export default function TaskDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useTaskDetail(id);
  const title = useRef<HTMLHeadingElement>(null);
  const focused = useRef(false);
  const loaded = detail.data !== undefined;

  // The first time the drawer shows a task, focus goes to its title, so that
  // a screen reader starts there. Moving to the next task leaves focus alone.
  useEffect(() => {
    if (loaded && !focused.current) {
      focused.current = true;
      title.current?.focus({ preventScroll: true });
    }
  }, [loaded]);

  useHotkeys({ escape: onClose });

  return (
    <aside
      className="drawer"
      aria-label="Task details"
      data-drawer
      onKeyDown={(e) => {
        // In a field, the first Esc leaves the field and the second one closes the drawer.
        if (e.key === "Escape" && !e.defaultPrevented && isTypingTarget(e.target)) {
          e.preventDefault();
          title.current?.focus({ preventScroll: true });
        }
      }}
    >
      {detail.data ? (
        <Loaded task={detail.data} onClose={onClose} titleRef={title} />
      ) : (
        <>
          <Bar onClose={onClose} />
          <div className="drawer-body">
            {detail.isPending && <p role="status">Loading task...</p>}
            {detail.isError &&
              (detail.error instanceof ApiError && detail.error.status === 404 ? (
                <p role="alert">This task does not exist, or you cannot see it.</p>
              ) : (
                <ErrorMessage error={detail.error} onRetry={() => void detail.refetch()} />
              ))}
          </div>
        </>
      )}
    </aside>
  );
}

function Bar({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <div className="drawer-bar">
      <button type="button" className="ghost drawer-back" onClick={onClose}>
        <Icon name="back" />
        Back
      </button>
      {children}
      <button type="button" className="ghost icon-btn drawer-close" onClick={onClose} aria-label="Close task details" aria-keyshortcuts="Escape" title="Close (Esc)">
        <Icon name="close" />
      </button>
    </div>
  );
}

function Loaded({ task, onClose, titleRef }: { task: TaskDetail; onClose: () => void; titleRef: RefObject<HTMLHeadingElement | null> }) {
  const archive = useArchiveTask(task.id);
  const restore = useRestoreTask(task.id);
  const { openPicker } = useTaskActions();
  const stateBtn = useRef<HTMLButtonElement>(null);
  const ref = { id: task.id, title: task.title, status: task.status, version: task.version };
  const failed = [archive, restore].find((m) => m.isError);

  useHotkeys({
    e: () => openPicker(ref, stateBtn.current),
    b: () => openPicker(ref, stateBtn.current, "block"),
  });
  usePageCommands([
    { id: "drawer-state", label: `Change the state of "${task.title}"`, hint: "E", run: () => openPicker(ref, stateBtn.current) },
    { id: "drawer-block", label: `Block "${task.title}"`, hint: "B", run: () => openPicker(ref, stateBtn.current, "block") },
    { id: "drawer-close", label: "Close the task details", hint: "Esc", run: onClose },
  ]);

  return (
    <>
      <Bar onClose={onClose}>
        <span className="drawer-id">
          <span className="t-id">{shortId(task.id)}</span>
          <span className="ws">{task.workspace_id}</span>
        </span>
        <span className="drawer-tools">
          <button
            ref={stateBtn}
            type="button"
            className="ghost state-btn"
            data-state-for={task.id}
            onClick={(e) => openPicker(ref, e.currentTarget)}
            aria-haspopup="menu"
            aria-keyshortcuts="E"
          >
            State
            <kbd aria-hidden="true">E</kbd>
          </button>
          {task.status !== "archived" ? (
            <button type="button" onClick={() => archive.mutate(task.version)} disabled={archive.isPending}>
              Archive
            </button>
          ) : (
            <button type="button" onClick={() => restore.mutate(task.version)} disabled={restore.isPending}>
              Restore
            </button>
          )}
          <Link to={`/tasks/${task.id}/graph`} className="icon-link" aria-label="Dependency graph" title="Dependency graph">
            <Icon name="graph" />
          </Link>
          <Link to={`/tasks/${task.id}`} className="icon-link" aria-label="Open the full page" title="Open the full page">
            <Icon name="expand" />
          </Link>
        </span>
      </Bar>
      <div className="drawer-body detail in-drawer">
        {failed && (
          <div role="alert" className={isVersionConflict(failed) ? "conflict" : undefined}>
            <p>{isVersionConflict(failed) ? "Someone else changed this task first, so it was not archived or restored." : describeError(failed.error)}</p>
          </div>
        )}
        <TaskView key={task.id} task={task} variant="drawer" titleRef={titleRef} />
      </div>
      <p className="hints drawer-hints" aria-hidden="true">
        <span>
          <kbd>J</kbd>
          <kbd>K</kbd> move
        </span>
        <span>
          <kbd>E</kbd> state
        </span>
        <span>
          <kbd>B</kbd> block
        </span>
        <span>
          <kbd>Esc</kbd> close
        </span>
      </p>
    </>
  );
}
