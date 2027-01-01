import { PRIORITY_LABEL, STATUS_LABEL, type Priority, type TaskStatus } from "../api/tasks";
import { PrioritySignal, StatusIcon } from "./Icon";

/**
 * A task's status as a pill: a shape, a word, and a colour. The word and the
 * shape are always there, so colour is never the only signal. The colours
 * are tokens in styles.css, checked for contrast by `npm run contrast`.
 */
export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span className={`badge status-${status}`}>
      <StatusIcon status={status} />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

/** A task's priority as signal bars and its name. Only P1 is red. */
export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span className={`prio prio-${priority}`}>
      <PrioritySignal priority={priority} />
      {PRIORITY_LABEL[priority] ?? priority}
    </span>
  );
}
