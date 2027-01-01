import { useState } from "react";
import { BOARD_STATUSES, STATUS_LABEL, type Task, type TaskStatus } from "../../api/tasks";
import { PriorityBadge } from "../../components/Badge";
import { Avatar, StatusIcon } from "../../components/Icon";
import TaskLink from "../../components/TaskLink";
import { shortId } from "../../components/format";
import { LockPill } from "../task-detail/DependencyRoute";
import { StateButton, type RowProps } from "./TaskList";

/** The tasks in the order the board shows them, column by column, for J and K. */
export const boardOrder = (tasks: Task[]): Task[] => BOARD_STATUSES.flatMap((s) => tasks.filter((t) => t.status === s));

interface Props extends RowProps {
  tasks: Task[];
  /** Asks the server to move a task; the board shows whatever the server decides. */
  onMove: (task: Task, status: TaskStatus) => void;
}

/**
 * One column per status. A card moves by dragging it to another column, or,
 * for keyboards, touch, and screen readers, with its "Move to" control.
 */
export default function TaskBoard({ tasks, onMove, selected = null, onSelect, onPick }: Props) {
  const [over, setOver] = useState<TaskStatus | null>(null);
  const byId = new Map(tasks.map((t) => [t.id, t]));

  return (
    <div className="board">
      {BOARD_STATUSES.map((status) => {
        const column = tasks.filter((t) => t.status === status);
        return (
          <section
            key={status}
            data-status={status}
            aria-labelledby={`col-${status}`}
            className={over === status ? "column over" : "column"}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const task = byId.get(e.dataTransfer.getData("text/plain"));
              if (task && task.status !== status) onMove(task, status);
            }}
          >
            <h2 id={`col-${status}`}>
              <StatusIcon status={status} />
              {STATUS_LABEL[status]} <span className="count">({column.length})</span>
            </h2>
            <ul>
              {column.map((t) => (
                <li
                  key={t.id}
                  data-row={t.id}
                  className={t.id === selected ? "is-selected" : undefined}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
                  onFocus={() => onSelect?.(t.id)}
                >
                  <span className="card-title">
                    <StateButton task={t} onPick={onPick} />
                    <TaskLink id={t.id}>{t.title}</TaskLink>
                    <LockPill task={t} />
                  </span>
                  <div className="meta">
                    <span className="t-id" title={t.id}>
                      {shortId(t.id)}
                    </span>
                    <PriorityBadge priority={t.priority} />{" "}
                    <span className="person">
                      <Avatar id={t.assignee_id} />
                      {t.assignee_id ?? "Unassigned"}
                    </span>
                  </div>
                  <select value={t.status} onChange={(e) => onMove(t, e.target.value as TaskStatus)} aria-label={`Move ${t.title} to`}>
                    {BOARD_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
