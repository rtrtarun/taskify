import { Link } from "react-router-dom";
import { STATUS_LABEL, type TaskDetail } from "../../api/tasks";
import { Icon, StatusIcon } from "../../components/Icon";
import TaskLink from "../../components/TaskLink";
import { shortId } from "../../components/format";
import { blockerOf, useDependencyIndex, type DependencyIndex, type DepTask } from "../../hooks/useDependencies";

function Row({ t }: { t: DepTask }) {
  return (
    <li>
      <StatusIcon status={t.status} />
      <span className="t-id">{shortId(t.id)}</span>
      <TaskLink id={t.id}>{t.title}</TaskLink>
      <span className="state-word">{STATUS_LABEL[t.status] ?? t.status}</span>
    </li>
  );
}

const known = (index: DependencyIndex, ids: string[]): DepTask[] => ids.map((id) => index.tasks.get(id) ?? { id, title: "A task you cannot see here", status: "todo" as const });

/**
 * The route of a task through its dependencies: what it waits on, the task,
 * and what waits for it. The links come from the dependency index.
 */
export default function DependencyRoute({ task }: { task: TaskDetail }) {
  const index = useDependencyIndex().data;
  const up = index ? known(index, index.waitsOn.get(task.id) ?? []) : [];
  const down = index ? known(index, index.waitedOnBy.get(task.id) ?? []) : [];
  const dependencyBlock = task.status === "blocked" && task.blocked_reason === "dependency";
  if (up.length === 0 && down.length === 0 && !dependencyBlock) return null;

  return (
    <section aria-labelledby={`deps-${task.id}`} className="dep-route">
      <h2 id={`deps-${task.id}`}>Dependencies</h2>
      <p className="route-cap">Waits on</p>
      {up.length > 0 ? (
        <ul aria-label="Waits on">
          {up.map((t) => (
            <Row key={t.id} t={t} />
          ))}
        </ul>
      ) : (
        <p className="none">{dependencyBlock ? "A task that this view cannot show." : "Nothing."}</p>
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
      <p>
        <Link to={`/tasks/${task.id}/graph`}>Show the dependency graph</Link>
      </p>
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
