import { Link, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import ErrorMessage from "../../components/ErrorMessage";
import { useTaskDetail } from "../../hooks/useTaskDetail";
import TaskView from "./TaskView";

/** The full page of one task: the view you can share. The inspector drawer shows the same view beside a list. */
export default function TaskDetailPage({ pollMs }: { pollMs?: number }) {
  const { id = "" } = useParams();
  const detail = useTaskDetail(id, pollMs);

  if (detail.isPending) {
    return (
      <main>
        <p role="status">Loading task...</p>
      </main>
    );
  }
  if (detail.isError) {
    const gone = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <main>
        <h1>Task</h1>
        {gone ? (
          <p role="alert">This task does not exist, or you cannot see it.</p>
        ) : (
          <ErrorMessage error={detail.error} onRetry={() => void detail.refetch()} />
        )}
        <Link to="/tasks">Back to tasks</Link>
      </main>
    );
  }
  return (
    <main className="detail">
      <TaskView key={detail.data.id} task={detail.data} variant="page" />
    </main>
  );
}
