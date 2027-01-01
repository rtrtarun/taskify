import { STATUS_LABEL, type Task, type TaskStatus } from "../../api/tasks";
import { PriorityBadge } from "../../components/Badge";
import { Avatar, StatusIcon } from "../../components/Icon";
import TaskLink from "../../components/TaskLink";
import { shortAgo, shortDate, shortId } from "../../components/format";
import { LockPill } from "../task-detail/DependencyRoute";

/** The order of the groups: work in hand first, then what waits, then what is done. */
export const GROUPS: TaskStatus[] = ["in_progress", "blocked", "todo", "completed", "archived"];

/** The tasks in the order the list shows them, for J and K. */
export const listOrder = (tasks: Task[]): Task[] => GROUPS.flatMap((s) => tasks.filter((t) => t.status === s));

export interface RowProps {
  /** The task that J and K are on, or that the drawer shows. */
  selected?: string | null;
  onSelect?: (id: string) => void;
  /** Opens the five-state picker for a task, next to its state button. */
  onPick?: (task: Task, anchor: HTMLElement) => void;
}

/** The state icon of a row: a button that opens the five-state picker. */
export function StateButton({ task, onPick }: { task: Task; onPick?: RowProps["onPick"] }) {
  return (
    <button
      type="button"
      className="state-btn"
      data-state-for={task.id}
      aria-haspopup="menu"
      aria-label={`${STATUS_LABEL[task.status]}: change the state of ${task.title}`}
      title={`${STATUS_LABEL[task.status]} (E to change)`}
      onClick={(e) => onPick?.(task, e.currentTarget)}
    >
      <StatusIcon status={task.status} />
    </button>
  );
}

/**
 * The tasks in one table, grouped by state. Each group has a header row
 * with its count; each row starts with the state's shape. Columns give way
 * by container query as the list gets narrow, so the title keeps its room.
 */
export default function TaskList({ tasks, selected = null, onSelect, onPick }: { tasks: Task[] } & RowProps) {
  const groups = GROUPS.map((status) => ({ status, rows: tasks.filter((t) => t.status === status) })).filter((g) => g.rows.length > 0);
  const now = Date.now();

  return (
    <div className="table-card">
      <table className="tasks">
        <colgroup>
          <col className="c-state" />
          <col className="c-id" />
          <col className="c-title" />
          <col className="c-prio" />
          <col className="c-who" />
          <col className="c-due" />
          <col className="c-upd" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">State</span>
            </th>
            <th scope="col" className="col-id">
              ID
            </th>
            <th scope="col">Title</th>
            <th scope="col" className="col-prio">
              Priority
            </th>
            <th scope="col" className="col-who">
              Assignee
            </th>
            <th scope="col" className="col-due">
              Due
            </th>
            <th scope="col">Updated</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.status}>
            <tr className="grp">
              <th scope="colgroup" colSpan={7}>
                <span>
                  <StatusIcon status={g.status} />
                  {STATUS_LABEL[g.status]}
                  <span className="n">{g.rows.length}</span>
                </span>
              </th>
            </tr>
            {g.rows.map((t) => (
              <tr key={t.id} data-row={t.id} className={`row is-${t.status}${t.id === selected ? " is-selected" : ""}`} onFocus={() => onSelect?.(t.id)}>
                <td className="col-state">
                  <StateButton task={t} onPick={onPick} />
                </td>
                <td className="col-id t-id" title={t.id}>
                  {shortId(t.id)}
                </td>
                <td className="col-title">
                  <span className="t-title">
                    <TaskLink id={t.id}>{t.title}</TaskLink>
                    <LockPill task={t} />
                    {t.labels.length > 0 && (
                      <span className="labels">
                        {t.labels.map((l) => (
                          <span key={l} className="label-tag">
                            {l}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </td>
                <td className="col-prio">
                  <PriorityBadge priority={t.priority} />
                </td>
                <td className="col-who">
                  <span className="person">
                    <Avatar id={t.assignee_id} />
                    {t.assignee_id ?? "Unassigned"}
                  </span>
                </td>
                <td className="col-due">{t.due_at ? <time dateTime={t.due_at}>{shortDate(t.due_at)}</time> : <span className="none">-</span>}</td>
                <td className="col-upd">
                  <time dateTime={t.updated_at} title={new Date(t.updated_at).toLocaleString()}>
                    {shortAgo(t.updated_at, now)}
                  </time>
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
