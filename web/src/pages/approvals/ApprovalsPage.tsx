import { useQueries } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AgentJob } from "../../api/agents";
import { agentLabel, formatTime, outcomeLabel, proposalRows, reasoningOf, toolLabel } from "../../api/agentText";
import { ApiError } from "../../api/client";
import { addComment, PRIORITY_LABEL, STATUS_LABEL, type TaskDetail } from "../../api/tasks";
import ErrorMessage, { describeError } from "../../components/ErrorMessage";
import { Avatar, Icon } from "../../components/Icon";
import { usePageCommands } from "../../components/PageCommands";
import TaskLink from "../../components/TaskLink";
import { quoteAttr, shortAgo, shortId } from "../../components/format";
import { wordDiff } from "../../components/wordDiff";
import { useHotkeys } from "../../hooks/useHotkeys";
import { taskNowQuery, useAgentRuns, useAwaitingApprovals, useDecideJob, type Decision } from "../../hooks/useAgents";
import { groupQueue, URGENCY_LABEL, URGENCY_WHY, urgencyOf, waitText, type Urgency } from "./urgency";

/** What a person is told when a decision does not go through. The server's code decides; its text is not parsed. */
export function describeDecisionError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "stale_version":
        return "This proposal is out of date: the task changed after the agent made it, so nothing was applied and the proposal is closed. The agent can propose again.";
      case "already_decided":
        return "Someone else already decided this proposal. Nothing was changed.";
      case "not_awaiting_approval":
        return "This proposal is no longer waiting for a decision.";
      case "forbidden":
        return "Only the task's assignee, its creator, or an admin can decide this proposal.";
    }
  }
  return describeError(err);
}

/** A decision the person just made, kept on screen after the job leaves the inbox. */
interface Outcome {
  id: string;
  ok: boolean;
  text: string;
}

/** What a queue item says the proposal changes: the tools and the fields, never the values. */
function summaryOf(job: AgentJob): string {
  const parts = (job.proposed_actions ?? []).map((p) => {
    const fields = proposalRows(p.tool, p.arguments, undefined).map((r) => r.field.toLowerCase());
    return fields.length > 0 ? `${toolLabel(p.tool)}: ${fields.join(", ")}` : toolLabel(p.tool);
  });
  return parts.length > 0 ? parts.join("; ") : "No changes listed";
}

function focusItem(id: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-job="${quoteAttr(id)}"]`)?.focus());
}

/**
 * The approvals inbox as two panes. On the left, the proposals in groups by
 * urgency, critical first. On the right, the focused proposal as a diff for
 * each field, with Approve (A) and Reject (R). After a decision, the next
 * proposal gets focus. There is no snooze here (decided in milestones F2).
 */
export default function ApprovalsPage({ pollMs }: { pollMs?: number }) {
  const inbox = useAwaitingApprovals(pollMs);
  const decide = useDecideJob();
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const now = Date.now();

  const jobs = inbox.data?.data.agent_jobs ?? [];
  const more = inbox.data?.data.next_cursor != null;
  const taskIds = [...new Set(jobs.map((j) => j.task_id).filter((id): id is string => id !== null))];
  const taskResults = useQueries({ queries: taskIds.map((id) => taskNowQuery(id)) });
  const tasks = new Map(taskIds.map((id, i) => [id, taskResults[i]?.data]));
  const taskOf = (id: string | null) => (id ? tasks.get(id) : undefined);

  const groups = groupQueue(jobs, taskOf, now);
  const ordered = groups.flatMap((g) => g.jobs);
  const current = ordered.find((j) => j.id === picked) ?? ordered[0] ?? null;

  function select(id: string, focus = true) {
    setPicked(id);
    setRejecting(null);
    if (focus) focusItem(id);
  }

  function step(delta: number) {
    if (!current) return;
    const at = ordered.indexOf(current);
    const next = ordered[Math.min(Math.max(at + delta, 0), ordered.length - 1)];
    if (next) select(next.id);
  }

  /** The proposal that gets focus after this one leaves the queue. */
  function after(job: AgentJob): AgentJob | null {
    const at = ordered.indexOf(job);
    return ordered[at + 1] ?? ordered[at - 1] ?? null;
  }

  function act(job: AgentJob, decision: Decision, reason?: string) {
    const title = taskOf(job.task_id)?.title ?? (job.task_id ? "a task" : "your workspace");
    const subject = `${agentLabel(job.agent_type)}'s proposal for "${title}"`;
    const next = after(job);
    setBusy(job.id);
    decide.mutate(
      { id: job.id, decision },
      {
        onSuccess: async (res) => {
          let text = res.changed ? `${decision === "approve" ? "Approved and applied" : "Rejected"}: ${subject}.` : `Already decided: ${subject}. Nothing changed.`;
          if (decision === "reject" && reason && res.changed) {
            text += ` Reason: ${reason}`;
            // The dismiss endpoint takes no reason, so the reason goes on the task as a comment.
            if (job.task_id) {
              const tools = (job.proposed_actions ?? []).map((p) => toolLabel(p.tool)).join(", ") || "no changes";
              try {
                await addComment(job.task_id, `Rejected the ${agentLabel(job.agent_type)}'s proposal (${tools}). Reason: ${reason}`);
              } catch (err) {
                text += ` The reason was not added to the task: ${describeError(err)}`;
              }
            }
          }
          setOutcomes((o) => [{ id: job.id, ok: true, text }, ...o.filter((x) => x.id !== job.id)]);
          setRejecting(null);
          if (next) select(next.id);
        },
        onError: (err) => setOutcomes((o) => [{ id: job.id, ok: false, text: `${subject}: ${describeDecisionError(err)}` }, ...o.filter((x) => x.id !== job.id)]),
        onSettled: () => setBusy(null),
      },
    );
  }

  const canAct = current !== null && busy === null;
  useHotkeys({
    j: () => step(1),
    k: () => step(-1),
    a: canAct ? () => act(current!, "approve") : undefined,
    r: canAct ? () => setRejecting(current!.id) : undefined,
  });
  usePageCommands(
    current
      ? [
          { id: "approve", label: "Approve the focused proposal", hint: "A", run: () => canAct && act(current, "approve") },
          { id: "reject", label: "Reject the focused proposal", hint: "R", run: () => canAct && setRejecting(current.id) },
          { id: "next-proposal", label: "Next proposal", hint: "J", run: () => step(1) },
          { id: "prev-proposal", label: "Previous proposal", hint: "K", run: () => step(-1) },
        ]
      : [],
  );

  return (
    <main className="approvals-page">
      <div className="page-head">
        <h1>Approvals</h1>
        {inbox.data && <span className="n">{jobs.length} waiting</span>}
      </div>
      <p className="meta">Changes the agents propose wait here until you approve or reject them. Nothing is applied before then.</p>

      {outcomes.length > 0 && (
        <ul aria-label="Decisions" className="outcomes">
          {outcomes.map((o) => (
            <li key={o.id} role={o.ok ? "status" : "alert"} className={o.ok ? undefined : "error"}>
              {o.text}
            </li>
          ))}
        </ul>
      )}

      {inbox.isPending && <p role="status">Loading proposals...</p>}
      {inbox.isError && !inbox.data && <ErrorMessage error={inbox.error} onRetry={() => void inbox.refetch()} />}
      {inbox.isError && inbox.data && <p role="status">Could not refresh: {describeError(inbox.error)} Showing the last list.</p>}

      {inbox.data && jobs.length === 0 && <p>Nothing is waiting for your decision.</p>}
      {current && (
        <div className="split">
          <nav className="queue" aria-label="Proposals">
            {groups.map((g) => (
              <section key={g.urgency} className={`q-group q-${g.urgency}`} aria-labelledby={`q-${g.urgency}`}>
                <h2 id={`q-${g.urgency}`}>
                  <UrgencyMark urgency={g.urgency} />
                  {URGENCY_LABEL[g.urgency]} <span className="n">{g.jobs.length}</span>
                  <span className="why">{URGENCY_WHY[g.urgency]}</span>
                </h2>
                <ul>
                  {g.jobs.map((job) => {
                    const t = taskOf(job.task_id);
                    const long = now - new Date(job.created_at).getTime() > 60 * 60 * 1000;
                    return (
                      <li key={job.id}>
                        <button
                          type="button"
                          className="q-item"
                          data-job={job.id}
                          aria-current={job.id === current.id ? "true" : undefined}
                          tabIndex={job.id === current.id ? 0 : -1}
                          onClick={() => select(job.id, false)}
                        >
                          <span className="q-line">
                            <Avatar id={`agent:${job.agent_type}`} />
                            <span className="q-agent">{agentLabel(job.agent_type)}</span>
                            <span className={long ? "q-wait held" : "q-wait"}>
                              <Icon name="clock" />
                              <span className="visually-hidden">waiting </span>
                              {waitText(job.created_at, now)}
                            </span>
                          </span>
                          <span className="q-task">
                            {job.task_id && <span className="t-id">{shortId(job.task_id)}</span>}
                            <span className="q-title">{t?.title ?? (job.task_id ? "Loading the task..." : "Workspace")}</span>
                          </span>
                          <span className="q-sum">{summaryOf(job)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {more && <p className="meta">More proposals are waiting. Decide some of these to see them.</p>}
          </nav>
          <DecisionPane
            key={current.id}
            job={current}
            task={taskOf(current.task_id)}
            taskError={current.task_id ? (taskResults[taskIds.indexOf(current.task_id)]?.error ?? null) : null}
            urgency={urgencyOf(current, taskOf(current.task_id), now)}
            busy={busy === current.id}
            rejecting={rejecting === current.id}
            hasNext={ordered.length > 1}
            onApprove={() => act(current, "approve")}
            onReject={(reason) => act(current, "reject", reason)}
            onAskReject={() => setRejecting(current.id)}
            onCancelReject={() => {
              setRejecting(null);
              focusItem(current.id);
            }}
          />
        </div>
      )}
    </main>
  );
}

const BARS: [number, number, number][] = [
  [2.5, 9, 4.5],
  [6.75, 6, 7.5],
  [11, 2.5, 11],
];

function UrgencyMark({ urgency }: { urgency: Urgency }) {
  if (urgency === "critical") {
    return (
      <svg className="sig urgent" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <rect x="2" y="2" width="12" height="12" rx="2.5" className="fill" />
        <path d="M8 4.75v4" className="knock" />
        <circle cx="8" cy="11.1" r="1" className="knock-fill" />
      </svg>
    );
  }
  const lit = urgency === "high" ? 3 : 2;
  return (
    <svg className="sig" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {BARS.map(([x, y, h], i) => (
        <rect key={x} x={x} y={y} width="2.5" height={h} rx=".6" className={i < lit ? "fill" : "fill dim"} />
      ))}
    </svg>
  );
}

/** A changed value: the description word by word, the other fields whole. */
function DiffCells({ field, current, proposed }: { field: string; current: string; proposed: string }) {
  const none = current === "-" || current === "None";
  if (field === "Description" && !none) {
    const d = wordDiff(current, proposed);
    return (
      <>
        <td className="words">
          {d.before.map((r, i) =>
            r.kind === "del" ? (
              <span key={i} className="chg del">
                {r.text}
              </span>
            ) : (
              <span key={i}>{r.text}</span>
            ),
          )}
        </td>
        <td className="proposed words">
          {d.after.map((r, i) =>
            r.kind === "add" ? (
              <span key={i} className="chg add">
                {r.text}
              </span>
            ) : (
              <span key={i}>{r.text}</span>
            ),
          )}
        </td>
      </>
    );
  }
  return (
    <>
      <td>
        <span className={none ? "none" : "chg del"}>{current}</span>
      </td>
      <td className="proposed">
        <span className="chg add">{proposed}</span>
      </td>
    </>
  );
}

interface PaneProps {
  job: AgentJob;
  task: TaskDetail | undefined;
  taskError: unknown;
  urgency: Urgency;
  busy: boolean;
  rejecting: boolean;
  hasNext: boolean;
  onApprove: () => void;
  onReject: (reason: string) => void;
  onAskReject: () => void;
  onCancelReject: () => void;
}

function DecisionPane({ job, task, taskError, urgency, busy, rejecting, hasNext, onApprove, onReject, onAskReject, onCancelReject }: PaneProps) {
  const stale = task && job.base_task_version !== null && task.version > job.base_task_version;
  const fresh = task && job.base_task_version !== null && !stale;
  const proposals = job.proposed_actions ?? [];
  const waitedLong = Date.now() - new Date(job.updated_at).getTime() > 60 * 60 * 1000;
  const [reason, setReason] = useState("");
  const reasonBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (rejecting) reasonBox.current?.focus();
  }, [rejecting]);

  function submitReject(e: FormEvent) {
    e.preventDefault();
    if (reason.trim() !== "") onReject(reason.trim());
  }

  return (
    <article className="card proposal decision" aria-label={`Proposal from ${agentLabel(job.agent_type)}`}>
      <div className="proposal-head">
        <Avatar id={`agent:${job.agent_type}`} />
        <p className="who">
          <strong>{agentLabel(job.agent_type)}</strong> proposes changes to
        </p>
      </div>
      <h2>
        {job.task_id ? <TaskLink id={job.task_id}>{task?.title ?? "this task"}</TaskLink> : "something outside a task"}
        {job.task_id && <span className="t-id"> {shortId(job.task_id)}</span>}
      </h2>
      <p className="meta pills">
        <span className={waitedLong ? "chip held" : "chip"}>
          <Icon name="clock" />
          Asked <time dateTime={job.updated_at}>{formatTime(job.updated_at)}</time>
        </span>
        {job.base_task_version !== null && <span className="chip">Based on version {job.base_task_version}</span>}
        {fresh && (
          <span className="badge fresh">
            <Icon name="check" />
            Up to date: the task is still at version {job.base_task_version}
          </span>
        )}
        <span className={`chip urgency-${urgency}`}>{URGENCY_LABEL[urgency]}</span>
        <span className="chip mono">Job {shortId(job.id)}</span>
      </p>
      {job.task_id && <RunFacts taskId={job.task_id} jobId={job.id} />}

      {stale && (
        <p role="alert" className="stale">
          This proposal is out of date: the task has changed since the agent looked at it (it was version {job.base_task_version}, it is now
          version {task!.version}). Approving it will not apply it.
        </p>
      )}
      {taskError != null && <ErrorMessage error={taskError} />}

      {proposals.map((p, i) => {
        const reasoning = reasoningOf(p.arguments);
        const rows = proposalRows(p.tool, p.arguments, task);
        return (
          <section key={p.call_id ?? i} aria-label={toolLabel(p.tool)}>
            <h3>
              {toolLabel(p.tool)} <code>{p.tool}</code>
              {rows.length > 0 && (
                <span className="n">
                  {rows.length} {rows.length === 1 ? "field changes" : "fields change"}
                </span>
              )}
            </h3>
            {rows.length > 0 && (
              <table className="sidebyside diff">
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">Current</th>
                    <th scope="col">Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.field}>
                      <th scope="row">{r.field}</th>
                      <DiffCells field={r.field} current={r.current} proposed={r.proposed} />
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {reasoning && (
              <figure className="why">
                <figcaption>
                  <Avatar id={`agent:${job.agent_type}`} /> Why the agent proposes this
                </figcaption>
                <blockquote aria-label="Reasoning">{reasoning}</blockquote>
              </figure>
            )}
          </section>
        );
      })}
      {proposals.length === 0 && <p>This proposal lists no changes.</p>}

      {task && <LookedAt task={task} />}

      <div className="actions decide glass" role="group" aria-label="Decide">
        {rejecting ? (
          <form className="reject-form" onSubmit={submitReject} aria-label="Reject the proposal">
            <label>
              Why do you reject it?
              <input
                ref={reasonBox}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    onCancelReject();
                  }
                }}
                required
                maxLength={500}
              />
            </label>
            <button type="submit" className="danger" disabled={busy || reason.trim() === ""}>
              Reject proposal
            </button>
            <button type="button" className="ghost" onClick={onCancelReject}>
              Cancel
            </button>
          </form>
        ) : (
          <>
            <button type="button" className="primary approve" onClick={onApprove} disabled={busy} aria-keyshortcuts="A">
              <Icon name="check" />
              Approve
              <kbd aria-hidden="true">A</kbd>
            </button>
            <button type="button" className="danger" onClick={onAskReject} disabled={busy} aria-keyshortcuts="R">
              Reject
              <kbd aria-hidden="true">R</kbd>
            </button>
            {!stale && proposals.length > 0 && (
              <span className="effect">
                Approving applies {proposals.length === 1 ? "this change" : `all ${proposals.length} changes`}. Rejecting changes nothing and asks you for a reason.
              </span>
            )}
            {hasNext && (
              <span className="next-hint" aria-hidden="true">
                <kbd>J</kbd>
                <kbd>K</kbd> next proposal
              </span>
            )}
          </>
        )}
      </div>
    </article>
  );
}

/** The task as it is now, as the agent read it: its fields and the latest comment. */
function LookedAt({ task }: { task: TaskDetail }) {
  const last = task.comments[task.comments.length - 1];
  return (
    <section className="looked-at" aria-label="What the agent looked at">
      <h3>What the agent looked at</h3>
      <dl>
        <div>
          <dt>Status</dt>
          <dd>{STATUS_LABEL[task.status]}</dd>
        </div>
        <div>
          <dt>Priority</dt>
          <dd>{PRIORITY_LABEL[task.priority]}</dd>
        </div>
        <div>
          <dt>Assignee</dt>
          <dd>{task.assignee_id ?? "Unassigned"}</dd>
        </div>
        <div>
          <dt>Due</dt>
          <dd>{formatTime(task.due_at)}</dd>
        </div>
        <div className="wide">
          <dt>Description</dt>
          <dd className="body">{task.description || "No description."}</dd>
        </div>
        <div className="wide">
          <dt>Latest comment</dt>
          <dd className="body">
            {last ? (
              <>
                <span className="mono">{last.author_id}</span>, <time dateTime={last.created_at}>{shortAgo(last.created_at)}</time> ago: {last.body}
              </>
            ) : (
              "No comments."
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** The agent's run as one quiet line: turn, outcome, model, tokens, and latency. */
function RunFacts({ taskId, jobId }: { taskId: string; jobId: string }) {
  const runs = useAgentRuns(taskId);
  const entry = runs.data?.find((e) => e.job.id === jobId);
  const run = entry?.runs.filter((r) => r.tool_name !== null).at(-1) ?? entry?.runs.at(-1);
  if (!run) return null;
  const latency = run.latency_ms < 1000 ? `${run.latency_ms} ms` : `${(run.latency_ms / 1000).toFixed(1)} s`;
  return (
    <p className="run-facts">
      turn {run.turn} · {outcomeLabel(run.outcome)} · {run.model} · {run.prompt_tokens} / {run.completion_tokens} tokens · {latency}
    </p>
  );
}
