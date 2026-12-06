import { Link } from "react-router-dom";
import type { Task } from "../../api/tasks";
import { PriorityBadge, StatusBadge } from "../../components/Badge";

export default function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <div className="table-card">
    <table className="tasks">
      <thead>
        <tr>
          <th scope="col">Title</th>
          <th scope="col">Status</th>
          <th scope="col">Priority</th>
          <th scope="col">Assignee</th>
          <th scope="col">Updated</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((t) => (
          <tr key={t.id}>
            <td>
              <Link to={`/tasks/${t.id}`}>{t.title}</Link>
            </td>
            <td>
              <StatusBadge status={t.status} />
            </td>
            <td>
              <PriorityBadge priority={t.priority} />
            </td>
            <td>{t.assignee_id ?? "Unassigned"}</td>
            <td>
              <time dateTime={t.updated_at}>{new Date(t.updated_at).toLocaleString()}</time>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}
