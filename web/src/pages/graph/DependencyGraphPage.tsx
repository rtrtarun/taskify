import { Link, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { STATUS_LABEL, type TaskStatus } from "../../api/tasks";
import DependencyGraph, { type GraphEdge, type GraphNode } from "../../components/DependencyGraph";
import ErrorMessage from "../../components/ErrorMessage";
import { Icon, StatusIcon } from "../../components/Icon";
import { useSubtasks } from "../../hooks/useAgents";
import { neighbourhood, useDependencyIndex } from "../../hooks/useDependencies";
import { useTaskDetail } from "../../hooks/useTaskDetail";

/**
 * The dependency graph of one task on a full page: everything it waits
 * for, everything that waits for it, and its subtasks with their links.
 * The list under the picture gives the same links in words.
 */
export default function DependencyGraphPage() {
  const { id = "" } = useParams();
  const detail = useTaskDetail(id);
  const index = useDependencyIndex();
  const subtasks = useSubtasks(id);

  if (detail.isPending) {
    return (
      <main>
        <p role="status">Loading the dependency graph...</p>
      </main>
    );
  }
  if (detail.isError) {
    const gone = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <main>
        <h1>Dependency graph</h1>
        {gone ? <p role="alert">This task does not exist, or you cannot see it.</p> : <ErrorMessage error={detail.error} onRetry={() => void detail.refetch()} />}
        <Link to="/tasks">Back to tasks</Link>
      </main>
    );
  }

  const task = detail.data;
  const nodes = new Map<string, GraphNode>([[task.id, { id: task.id, title: task.title, status: task.status }]]);
  const edges = new Map<string, GraphEdge>();
  const link = (from: string, to: string) => edges.set(`${from}>${to}`, { from, to });

  if (index.data) {
    const { upstream, downstream } = neighbourhood(index.data, task.id);
    for (const n of [...upstream, ...downstream]) {
      const t = index.data.tasks.get(n);
      nodes.set(n, t ? { id: t.id, title: t.title, status: t.status } : { id: n, title: "A task you cannot see here", status: "todo" });
    }
    for (const n of nodes.keys()) for (const d of index.data.waitsOn.get(n) ?? []) if (nodes.has(d)) link(d, n);
  }
  for (const s of subtasks.data ?? []) {
    nodes.set(s.task.id, { id: s.task.id, title: s.task.title, status: s.task.status });
  }
  for (const s of subtasks.data ?? []) for (const d of s.depends_on) if (nodes.has(d)) link(d, s.task.id);

  const all = [...nodes.values()];
  const lines = [...edges.values()];
  const title = (n: string) => nodes.get(n)?.title ?? n;
  const children = new Set((subtasks.data ?? []).map((s) => s.task.id));

  return (
    <main className="graph-page">
      <p className="back">
        <Link to={`/tasks/${task.id}`}>
          <Icon name="back" />
          Back to the task
        </Link>
      </p>
      <h1>Dependency graph</h1>
      <p className="meta">
        {task.title} - {all.length} {all.length === 1 ? "task" : "tasks"}, {lines.length} {lines.length === 1 ? "link" : "links"}. A task is to the right of the tasks it waits for.
      </p>
      {(index.isPending || subtasks.isPending) && <p role="status">Loading the links...</p>}
      <div className="graph-wrap graph-full">
        <DependencyGraph
          nodes={all}
          edges={lines}
          focusId={task.id}
          hrefFor={(n) => `/tasks/${n}/graph`}
          label={`Dependency graph of ${task.title}: ${all.length} tasks, ${lines.length} links`}
        />
      </div>
      {lines.length === 0 && !index.isPending && !subtasks.isPending && <p>This task has no links that this view can show.</p>}
      <section aria-labelledby="graph-list-h" className="graph-list">
        <h2 id="graph-list-h">The same links in words</h2>
        <ul aria-label="Tasks in the graph">
          {all.map((n) => {
            const waits = lines.filter((e) => e.to === n.id).map((e) => title(e.from));
            return (
              <li key={n.id}>
                <StatusIcon status={n.status} />
                <Link to={`/tasks/${n.id}`}>{n.title}</Link> - {STATUS_LABEL[n.status as TaskStatus] ?? n.status}
                {n.id === task.id && " - this task"}
                {children.has(n.id) && " - subtask"}
                {waits.length > 0 && <> - waits for {waits.join(", ")}</>}
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
