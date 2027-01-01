import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import type { InAppNotification } from "../../api/notifications";
import ErrorMessage from "../../components/ErrorMessage";
import { usePageCommands } from "../../components/PageCommands";
import { useTaskActions } from "../../components/TaskActions";
import TaskLink, { useOpenTask } from "../../components/TaskLink";
import { quoteAttr } from "../../components/format";
import { useHotkeys } from "../../hooks/useHotkeys";
import { useAck, useFeed } from "../../hooks/useNotifications";
import { STATUS_LABEL } from "../../api/tasks";

/** A notification is handled once the person acted on it or dismissed it, or while it is snoozed. */
function handled(n: InAppNotification, now: number): boolean {
  if (n.signal === "snoozed") return n.snoozed_until !== null && new Date(n.snoozed_until).getTime() > now;
  return n.read;
}

function focusItem(id: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-note="${quoteAttr(id)}"]`)?.focus());
}

export default function NotificationsPage({ pollMs, now = Date.now }: { pollMs?: number; now?: () => number }) {
  const feed = useFeed(pollMs);
  const ack = useAck();
  const openTask = useOpenTask();
  const { openPicker } = useTaskActions();
  const [params] = useSearchParams();
  const [showHandled, setShowHandled] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const all = feed.data?.pages.flatMap((p) => p.notifications) ?? [];
  const shown = showHandled ? all : all.filter((n) => !handled(n, now()));
  const unavailable = feed.error instanceof ApiError && feed.error.code === "upstream_unavailable";
  const selected = shown.find((n) => n.id === picked) ?? null;

  function step(delta: number) {
    if (shown.length === 0) return;
    const at = selected ? shown.indexOf(selected) : -1;
    const next = shown[at < 0 ? (delta > 0 ? 0 : shown.length - 1) : Math.min(Math.max(at + delta, 0), shown.length - 1)];
    setPicked(next.id);
    focusItem(next.id);
  }

  const open = (n: InAppNotification) => ack.mutate({ id: n.id, signal: "acted" }, { onSuccess: () => n.task_id && openTask(n.task_id) });
  const snooze = (n: InAppNotification) => ack.mutate({ id: n.id, signal: "snoozed", duration: "2h" });
  const drawerOpen = params.has("task");
  const taskRef = (n: InAppNotification) => (n.task ? { id: n.task.id, title: n.task.title, status: n.task.status } : null);

  useHotkeys({
    j: () => step(1),
    k: () => step(-1),
    s: selected && !ack.isPending ? () => snooze(selected) : undefined,
    enter: selected && !ack.isPending ? () => open(selected) : undefined,
    e: selected?.task && !drawerOpen ? () => openPicker(taskRef(selected)!) : undefined,
    b: selected?.task && !drawerOpen ? () => openPicker(taskRef(selected)!, null, "block") : undefined,
  });
  usePageCommands([
    { id: "next-note", label: "Select the next notification", hint: "J", run: () => step(1) },
    { id: "prev-note", label: "Select the previous notification", hint: "K", run: () => step(-1) },
    ...(selected
      ? [
          { id: "snooze", label: `Snooze "${selected.title}" for 2h`, hint: "S", run: () => snooze(selected) },
          ...(selected.task
            ? [
                { id: "note-state", label: `Change the state of "${selected.task.title}"`, hint: "E", run: () => openPicker(taskRef(selected)!) },
                { id: "note-block", label: `Block "${selected.task.title}"`, hint: "B", run: () => openPicker(taskRef(selected)!, null, "block") },
              ]
            : []),
        ]
      : []),
  ]);

  return (
    <main>
      <h1>Notifications</h1>

      {feed.isPending && <p role="status">Loading notifications...</p>}
      {feed.isError && !feed.data && (
        <div role="alert" className="error">
          <p>
            {unavailable
              ? "Notifications are unavailable right now. Your tasks are not affected. This page tries again on its own."
              : "Notifications could not be loaded."}
          </p>
          <button type="button" onClick={() => void feed.refetch()}>
            Try again
          </button>
        </div>
      )}
      {feed.isError && feed.data && <p role="status">Could not refresh notifications. Showing the last ones.</p>}
      {ack.isError && <ErrorMessage error={ack.error} />}

      {feed.data && (
        <>
          <label>
            <input type="checkbox" checked={showHandled} onChange={(e) => setShowHandled(e.target.checked)} />
            Show handled
          </label>
          {shown.length === 0 && <p>{all.length === 0 ? "You have no notifications." : "Nothing new. Everything here is handled."}</p>}
          <ul className="notifications">
            {shown.map((n) => (
              <li
                key={n.id}
                data-note={n.id}
                data-item-task={n.task_id ?? undefined}
                tabIndex={n.id === (selected ?? shown[0])?.id ? 0 : -1}
                className={[handled(n, now()) ? "handled" : "", n.id === selected?.id ? "is-selected" : ""].join(" ").trim() || undefined}
                onFocus={() => setPicked(n.id)}
              >
                <h2>{n.title}</h2>
                <p className="body">{n.body}</p>
                <p className="meta">
                  <time dateTime={n.created_at}>{new Date(n.created_at).toLocaleString()}</time>
                  {n.task && (
                    <>
                      {" - "}
                      <TaskLink id={n.task.id}>{n.task.title}</TaskLink> ({STATUS_LABEL[n.task.status]})
                    </>
                  )}
                  {n.signal && ` - ${n.signal === "snoozed" ? "snoozed" : n.signal}`}
                </p>
                <div role="group" aria-label={`Actions for ${n.title}`}>
                  <button type="button" disabled={ack.isPending} onClick={() => open(n)}>
                    {n.task_id ? "Open" : "Done"}
                  </button>
                  <button type="button" disabled={ack.isPending} onClick={() => snooze(n)} aria-keyshortcuts="S">
                    Snooze 2h
                  </button>
                  <button type="button" disabled={ack.isPending} onClick={() => ack.mutate({ id: n.id, signal: "dismissed" })}>
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {feed.hasNextPage && (
            <button type="button" onClick={() => void feed.fetchNextPage()} disabled={feed.isFetchingNextPage}>
              Load more
            </button>
          )}
          <p className="hints" aria-hidden="true">
            <span>
              <kbd>J</kbd>
              <kbd>K</kbd> move
            </span>
            <span>
              <kbd>Enter</kbd> open
            </span>
            <span>
              <kbd>S</kbd> snooze 2h
            </span>
            <span>
              <kbd>E</kbd> state
            </span>
            <span>
              <kbd>B</kbd> block
            </span>
          </p>
        </>
      )}
    </main>
  );
}
