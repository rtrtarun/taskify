import type { AgentJob } from "../../api/agents";
import type { TaskDetail } from "../../api/tasks";
import { groupQueue, urgencyOf, waitText } from "./urgency";

const NOW = Date.parse("2026-11-20T12:00:00Z");

const job = (id: string, over: Partial<AgentJob> = {}): AgentJob =>
  ({ id, task_id: `t-${id}`, agent_type: "triage", status: "awaiting_approval", base_task_version: 1, proposed_actions: [], created_at: "2026-11-20T10:00:00Z", updated_at: "2026-11-20T10:00:00Z", ...over }) as AgentJob;
const task = (over: Partial<TaskDetail> = {}): TaskDetail => ({ priority: "p3_medium", status: "todo", due_at: null, ...over }) as TaskDetail;
const asks = (priority: string) => [{ tool: "UpdateTaskAttributes", arguments: { priority } }] as AgentJob["proposed_actions"];

describe("urgency", () => {
  test("critical: the task is P1, or the agent asks for P1", () => {
    expect(urgencyOf(job("a"), task({ priority: "p1_critical" }), NOW)).toBe("critical");
    expect(urgencyOf(job("a", { proposed_actions: asks("p1_critical") }), task(), NOW)).toBe("critical");
  });

  test("high: P2, blocked, due within seven days, or the agent asks for P2", () => {
    expect(urgencyOf(job("a"), task({ priority: "p2_high" }), NOW)).toBe("high");
    expect(urgencyOf(job("a"), task({ status: "blocked" }), NOW)).toBe("high");
    expect(urgencyOf(job("a"), task({ due_at: "2026-11-25T00:00:00Z" }), NOW)).toBe("high");
    expect(urgencyOf(job("a", { proposed_actions: asks("p2_high") }), task(), NOW)).toBe("high");
  });

  test("normal: everything else, also while the task is not loaded", () => {
    expect(urgencyOf(job("a"), task({ due_at: "2026-12-30T00:00:00Z" }), NOW)).toBe("normal");
    expect(urgencyOf(job("a"), undefined, NOW)).toBe("normal");
  });

  test("groups come critical first, and the longest wait first in each group", () => {
    const jobs = [job("n1"), job("c2", { created_at: "2026-11-20T11:00:00Z" }), job("c1", { created_at: "2026-11-20T09:00:00Z" })];
    const tasks: Record<string, TaskDetail> = { "t-c1": task({ priority: "p1_critical" }), "t-c2": task({ priority: "p1_critical" }) };
    const groups = groupQueue(jobs, (id) => (id ? tasks[id] : undefined), NOW);
    expect(groups.map((g) => [g.urgency, g.jobs.map((j) => j.id)])).toEqual([
      ["critical", ["c1", "c2"]],
      ["normal", ["n1"]],
    ]);
  });

  test("a wait is one short token", () => {
    expect(waitText("2026-11-20T11:53:00Z", NOW)).toBe("7m");
    expect(waitText("2026-11-20T09:00:00Z", NOW)).toBe("3h");
    expect(waitText("2026-11-17T12:00:00Z", NOW)).toBe("3d");
  });
});
