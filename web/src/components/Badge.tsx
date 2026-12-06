import { PRIORITY_LABEL, STATUS_LABEL, type Priority, type TaskStatus } from "../api/tasks";

/**
 * A task's status or priority as a coloured label. The words are always
 * there, so colour is never the only signal. The colours are tokens in
 * styles.css, checked for contrast by `npm run contrast`.
 */
export function StatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`badge status-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge prio prio-${priority}`}>{PRIORITY_LABEL[priority] ?? priority}</span>;
}
