import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { fetchDependencies, linkDependency, searchTasks, unlinkDependency, type Task, type TaskDetail } from "../api/tasks";
import { pollInterval } from "./useLiveUpdates";

/** How often the links of an open task are read again while the live stream is down. */
export const DEPENDENCIES_POLL_MS = 30_000;

const depsKey = (id: string) => ["tasks", "dependencies", id] as const;
const detailKey = (id: string) => ["tasks", "detail", id] as const;

/** useTaskDependencies reads the direct links of a task (GET /tasks/{id}/dependencies). */
export function useTaskDependencies(id: string, pollMs: number = DEPENDENCIES_POLL_MS) {
  return useQuery({
    queryKey: depsKey(id),
    queryFn: () => fetchDependencies(id),
    refetchInterval: pollInterval(pollMs),
    // On a failure the view falls back to the dependency index; the next poll tries again.
    retry: false,
  });
}

/**
 * Link and unlink share a shape: send the change with the version the user
 * saw, adopt the server's task, and read every task view again, because a
 * link can change the status of the task. A 409 version_conflict reloads the
 * task, so that a second try uses the new version.
 */
function useDependencyChange(id: string, act: (id: string, version: number, dependsOn: string) => Promise<Task>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { version: number; dependsOn: string }) => act(id, v.version, v.dependsOn),
    onSuccess: (task) => qc.setQueryData<TaskDetail>(detailKey(id), (old) => (old ? { ...old, ...task } : old)),
    onError: (err) => {
      if (err instanceof ApiError && err.code === "version_conflict") void qc.invalidateQueries({ queryKey: detailKey(id) });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
}

export const useLinkDependency = (id: string) => useDependencyChange(id, linkDependency);
export const useUnlinkDependency = (id: string) => useDependencyChange(id, unlinkDependency);

/** useTaskSearch finds tasks for the link typeahead. An empty query reads nothing. */
export function useTaskSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["tasks", "search", q],
    queryFn: () => searchTasks(q),
    enabled: q !== "",
    staleTime: 10_000,
    retry: false,
  });
}
