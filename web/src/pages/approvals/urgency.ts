import type { AgentJob } from "../../api/agents";
import type { TaskDetail } from "../../api/tasks";

export type Urgency = "critical" | "high" | "normal";

export const URGENCY_ORDER: Urgency[] = ["critical", "high", "normal"];

export const URGENCY_LABEL: Record<Urgency, string> = { critical: "Critical", high: "High", normal: "Normal" };

/** Why a proposal is in its group, as the group header says it. */
export const URGENCY_WHY: Record<Urgency, string> = {
  critical: "P1, or the agent asks for P1",
  high: "P2, blocked, or due this week",
  normal: "Everything else",
};

const DAY = 24 * 60 * 60 * 1000;

/**
 * urgencyOf puts a proposal in a group for the approvals list. It only sorts
 * the screen: the server decides nothing from it. A proposal is critical
 * when its task is P1 or the agent asks for P1. It is high when the task is
 * P2, blocked, or due in the next seven days, or when the agent asks for P2.
 */
export function urgencyOf(job: AgentJob, task: TaskDetail | undefined, now: number): Urgency {
  const asked = (job.proposed_actions ?? []).map((p) => (p.arguments as Record<string, unknown>)?.priority).filter((v): v is string => typeof v === "string");
  if (task?.priority === "p1_critical" || asked.includes("p1_critical")) return "critical";
  const dueSoon = task?.due_at ? new Date(task.due_at).getTime() - now < 7 * DAY : false;
  if (task?.priority === "p2_high" || task?.status === "blocked" || dueSoon || asked.includes("p2_high")) return "high";
  return "normal";
}

export interface QueueGroup {
  urgency: Urgency;
  jobs: AgentJob[];
}

/** The proposals in urgency groups, critical first, the longest wait first in each group. */
export function groupQueue(jobs: AgentJob[], taskOf: (id: string | null) => TaskDetail | undefined, now: number): QueueGroup[] {
  return URGENCY_ORDER.map((urgency) => ({
    urgency,
    jobs: jobs
      .filter((j) => urgencyOf(j, taskOf(j.task_id), now) === urgency)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)),
  })).filter((g) => g.jobs.length > 0);
}

/** A wait as one short token: "7m", "3h", "2d". */
export function waitText(since: string, now: number): string {
  const min = Math.max(0, Math.round((now - new Date(since).getTime()) / 60_000));
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}
