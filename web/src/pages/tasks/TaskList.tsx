import { Link } from "react-router-dom";
import { STATUS_LABEL, type Task, type TaskStatus } from "../../api/tasks";
import { PriorityBadge } from "../../components/Badge";
import { Avatar, StatusIcon } from "../../components/Icon";
import { shortAgo, shortDate, shortId } from "../../components/format";

/** The order of the groups: work in hand first, then what waits, then what is done. */
const GROUPS: TaskStatus[] = ["in_progress", "blocked", "todo", "completed", "archived"];

/**
 * The tasks in one table, grouped by state. Each group has a header row
 * with its count; each row starts with the state's shape. Columns give way
 * by container query as the list gets narrow, so the title keeps its room.
 */
export default function TaskList({ tasks }: { tasks: Task[] }) {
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
              <tr key={t.id} className={`row is-${t.status}`}>
                <td className="col-state">
                  <StatusIcon status={t.status} />
                  <span className="visually-hidden">{STATUS_LABEL[t.status]}</span>
                </td>
                <td className="col-id t-id" title={t.id}>
                  {shortId(t.id)}
                </td>
                <td className="col-title">
                  <span className="t-title">
                    <Link to={`/tasks/${t.id}`}>{t.title}</Link>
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
