import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { liveAuth } from "../api/client";
import { LiveConnection, type LiveEvent, type LiveState } from "../api/live";

// The state of the live stream, for every query that polls. While the stream
// is live, the polls stop: an event says when to read again. While it is not,
// each query polls at its own interval, as before milestone F7.
let state: LiveState = "polling";
const listeners = new Set<() => void>();

export const liveState = (): LiveState => state;

export function setLiveState(next: LiveState): void {
  if (state === next) return;
  state = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** useLiveState tells a component whether the screen is live or polls. */
export const useLiveState = (): LiveState => useSyncExternalStore(subscribe, liveState, liveState);

/**
 * pollInterval is a refetchInterval for TanStack Query: no poll while the
 * stream is live, and `ms` otherwise. TanStack Query reads it again after
 * each fetch; a change of state reads every query again (useLiveUpdates), so
 * the polls stop or start at once.
 */
export const pollInterval =
  (ms: number) =>
  (): number | false =>
    state === "live" ? false : ms;

/** The session of this page load: each tab has its own stream, and a new stream of the same session closes the old one. */
function newSession(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
export const LIVE_SESSION = newSession();

/** The query keys that an event makes stale. */
export function keysFor(e: LiveEvent): (readonly unknown[])[] {
  switch (e.type) {
    case "ready":
      // A notice sent while no stream was open is lost: read everything again.
      return [["tasks"], ["agent-jobs"], ["me"]];
    case "task.changed":
      return [["tasks"], ["me", "brief"]];
    case "agent_job.changed":
      return [["agent-jobs"], ["tasks", "agent-runs"], ["tasks", "subtasks"], ["tasks", "dependency-index"], ["me", "brief"]];
    case "closed":
      return [];
  }
}

/**
 * Invalidator collects the keys of the events that arrive close together and
 * makes them stale once, after `delayMs`: a burst of notices (a decomposition
 * adds several tasks) reads each list one time.
 */
export class Invalidator {
  private keys = new Map<string, readonly unknown[]>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly qc: QueryClient,
    private readonly delayMs = 50,
  ) {}

  add(keys: (readonly unknown[])[]): void {
    for (const k of keys) this.keys.set(JSON.stringify(k), k);
    if (this.keys.size > 0 && !this.timer) this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const keys = [...this.keys.values()];
    this.keys.clear();
    for (const queryKey of keys) void this.qc.invalidateQueries({ queryKey });
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.keys.clear();
  }
}

/**
 * useLiveUpdates keeps the live stream open while `enabled` (a person is
 * signed in, and the build has a server). Each event makes the queries it
 * names stale. When the stream stops, every query is read again and the
 * polls start; when it is live again, they stop.
 */
export function useLiveUpdates(enabled: boolean): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const inv = new Invalidator(qc);
    // The same origin as the typed client (src/api/client.ts).
    const origin = globalThis.location?.origin ?? "http://localhost";
    const conn = new LiveConnection({
      url: `${origin}/api/v1/events?session=${encodeURIComponent(LIVE_SESSION)}`,
      getToken: liveAuth.getToken,
      onUnauthorized: liveAuth.onUnauthorized,
      onEvent: (e) => inv.add(keysFor(e)),
      onState: (s) => {
        const was = state;
        setLiveState(s);
        // Leaving "live": read everything now, which also starts the polls.
        if (was === "live" && s !== "live") inv.add([["tasks"], ["agent-jobs"], ["me"]]);
      },
    });
    conn.start();
    return () => {
      conn.stop();
      inv.cancel();
      setLiveState("polling");
    };
  }, [qc, enabled]);
}
