import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, vi } from "vitest";
import { setAuthHooks } from "../api/client";
import { Invalidator, keysFor, liveState, LIVE_SESSION, pollInterval, setLiveState, useLiveUpdates } from "./useLiveUpdates";

afterEach(() => {
  vi.unstubAllGlobals();
  setLiveState("polling");
  setAuthHooks({ getToken: () => null, onUnauthorized: () => {} });
});

test("the polls stop while the stream is live, and run at their own interval otherwise", () => {
  const every20s = pollInterval(20_000);
  expect(every20s()).toBe(20_000);
  setLiveState("live");
  expect(every20s()).toBe(false);
  setLiveState("connecting");
  expect(every20s()).toBe(20_000);
});

test("each event names the queries it makes stale", () => {
  expect(keysFor({ type: "task.changed", id: "t", version: 2, deleted: false })).toContainEqual(["tasks"]);
  expect(keysFor({ type: "agent_job.changed", id: "j", taskId: null, agentType: "digest", status: "completed" })).toContainEqual(["me", "brief"]);
  expect(keysFor({ type: "ready", session: "s", heartbeatSeconds: 15 })).toEqual([["tasks"], ["agent-jobs"], ["me"]]);
  expect(keysFor({ type: "closed", reason: "replaced" })).toEqual([]);
});

test("a burst of events makes each query stale once", () => {
  vi.useFakeTimers();
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  const inv = new Invalidator(qc, 50);
  inv.add([["tasks"]]);
  inv.add([["tasks"], ["me", "brief"]]);
  expect(spy).not.toHaveBeenCalled();
  vi.advanceTimersByTime(50);
  expect(spy).toHaveBeenCalledTimes(2);
  inv.add([["tasks"]]);
  inv.cancel();
  vi.advanceTimersByTime(100);
  expect(spy).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

function stream() {
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctrl = c) });
  return { body, write: (s: string) => ctrl.enqueue(new TextEncoder().encode(s)), end: () => ctrl.close() };
}

test("an event from the stream reads the query again; a stopped stream goes back to polling", async () => {
  const s = stream();
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    urls.push(url);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    return new Response(s.body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  });
  setAuthHooks({ getToken: () => "tok", onUnauthorized: () => {} });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let reads = 0;
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  const { result, unmount } = renderHook(
    () => {
      useLiveUpdates(true);
      return useQuery({ queryKey: ["tasks", "list", {}], queryFn: () => ++reads, refetchInterval: pollInterval(60_000) });
    },
    { wrapper },
  );
  await waitFor(() => expect(result.current.data).toBe(1));
  expect(urls[0]).toBe(`${globalThis.location.origin}/api/v1/events?session=${encodeURIComponent(LIVE_SESSION)}`);

  await act(async () => s.write('event: ready\ndata: {"session":"x","heartbeat_seconds":15}\n\n'));
  await waitFor(() => expect(liveState()).toBe("live"));
  await waitFor(() => expect(result.current.data).toBe(2)); // ready: read everything again

  await act(async () => s.write('event: task.changed\ndata: {"id":"t1","version":2,"deleted":false}\n\n'));
  await waitFor(() => expect(result.current.data).toBe(3));

  await act(async () => s.end());
  await waitFor(() => expect(liveState()).toBe("polling"));
  await waitFor(() => expect(result.current.data).toBe(4)); // leaving live: read again, and poll
  unmount();
});
