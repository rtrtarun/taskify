import { useQuery } from "@tanstack/react-query";
import { fetchJobs, fetchSubtasks } from "../api/agents";
import type { Task } from "../api/tasks";
import { pollInterval } from "./useLiveUpdates";

/** A task as the dependency views show it. */
export interface DepTask {
  id: string;
  title: string;
  status: Task["status"];
}

/**
 * What this browser knows about the "waits for" links between tasks.
 *
 * The API has no endpoint for the links of one task (gap G23, milestone
 * F4). It gives the links only for the children of a task
 * (`GET /tasks/{id}/subtasks`). So the index reads the tasks that a
 * decomposer split (the completed decomposer jobs the caller can see), and
 * then their children. Links that an agent made between other tasks are not
 * in the index (departure D89).
 */
export interface DependencyIndex {
  tasks: Map<string, DepTask>;
  /** task id -> the ids of the tasks it waits for */
  waitsOn: Map<string, string[]>;
  /** task id -> the ids of the tasks that wait for it */
  waitedOnBy: Map<string, string[]>;
  /** child id -> parent id */
  parentOf: Map<string, string>;
}

export const emptyIndex = (): DependencyIndex => ({ tasks: new Map(), waitsOn: new Map(), waitedOnBy: new Map(), parentOf: new Map() });

/** The most parents read for one index. */
const MAX_PARENTS = 25;

export async function fetchDependencyIndex(): Promise<DependencyIndex> {
  const jobs = await fetchJobs({ agent_type: "decomposer", status: "completed" }, { limit: 50 });
  const parents = [...new Set((jobs?.data.agent_jobs ?? []).map((j) => j.task_id).filter((id): id is string => id !== null))].slice(0, MAX_PARENTS);
  const lists = await Promise.all(parents.map((p) => fetchSubtasks(p).then((s) => ({ parent: p, subtasks: s }), () => ({ parent: p, subtasks: [] }))));
  const index = emptyIndex();
  for (const { parent, subtasks } of lists) {
    for (const s of subtasks) {
      index.tasks.set(s.task.id, { id: s.task.id, title: s.task.title, status: s.task.status });
      index.parentOf.set(s.task.id, parent);
      if (s.depends_on.length > 0) index.waitsOn.set(s.task.id, [...new Set([...(index.waitsOn.get(s.task.id) ?? []), ...s.depends_on])]);
      for (const d of s.depends_on) {
        const by = index.waitedOnBy.get(d) ?? [];
        if (!by.includes(s.task.id)) index.waitedOnBy.set(d, [...by, s.task.id]);
      }
    }
  }
  return index;
}

/** useDependencyIndex reads the index once a minute. A failure leaves the dependency views empty, without an error. */
export function useDependencyIndex() {
  return useQuery({
    queryKey: ["tasks", "dependency-index"],
    queryFn: fetchDependencyIndex,
    staleTime: 30_000,
    refetchInterval: pollInterval(60_000),
    retry: false,
  });
}

/** The first unfinished task that a task waits for: the one its lock pill opens. */
export function blockerOf(index: DependencyIndex | undefined, id: string): DepTask | null {
  const ids = index?.waitsOn.get(id) ?? [];
  const open = ids.map((d) => index!.tasks.get(d) ?? { id: d, title: "A task", status: "todo" as const }).filter((t) => t.status !== "completed" && t.status !== "archived");
  return open[0] ?? null;
}

/** The tasks linked to one task, transitively: all it waits for, and all that wait for it. */
export function neighbourhood(index: DependencyIndex, id: string): { upstream: string[]; downstream: string[] } {
  const walk = (start: string, next: Map<string, string[]>): string[] => {
    const seen = new Set<string>();
    const stack = [...(next.get(start) ?? [])];
    while (stack.length > 0) {
      const n = stack.pop()!;
      if (seen.has(n) || n === start) continue;
      seen.add(n);
      stack.push(...(next.get(n) ?? []));
    }
    return [...seen];
  };
  return { upstream: walk(id, index.waitsOn), downstream: walk(id, index.waitedOnBy) };
}
