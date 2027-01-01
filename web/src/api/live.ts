/**
 * The live update stream (GET /api/v1/events, milestones F7, architecture
 * section 9.6). The browser's EventSource cannot send an Authorization
 * header, and the token must never go in the URL (decision 20). So the
 * stream is a streaming fetch, read with a ReadableStream and parsed here.
 */

/** One Server-Sent Event. */
export interface SSEEvent {
  event: string;
  data: string;
  id?: string;
}

/**
 * SSEParser turns chunks of a text/event-stream body into events, as the
 * HTML standard describes: lines end with LF, CR, or CRLF, a blank line ends
 * an event, a line that starts with a colon is a comment, and several data
 * lines are joined with LF. A chunk can end anywhere, even inside a CRLF.
 */
export class SSEParser {
  private buffer = "";
  private event = "";
  private data: string[] = [];
  private id: string | undefined;
  private pendingCR = false;

  constructor(
    private readonly onEvent: (e: SSEEvent) => void,
    private readonly onComment: (text: string) => void = () => {},
    private readonly onRetry: (ms: number) => void = () => {},
  ) {}

  push(chunk: string): void {
    let text = chunk;
    if (this.pendingCR && text.startsWith("\n")) text = text.slice(1);
    this.pendingCR = false;
    this.buffer += text;
    for (;;) {
      const m = /\r\n|\r|\n/.exec(this.buffer);
      if (!m) return;
      // A CR at the very end may be the first half of a CRLF.
      if (m[0] === "\r" && m.index === this.buffer.length - 1) this.pendingCR = true;
      const line = this.buffer.slice(0, m.index);
      this.buffer = this.buffer.slice(m.index + m[0].length);
      this.line(line);
    }
  }

  private line(line: string): void {
    if (line === "") {
      if (this.data.length > 0) this.onEvent({ event: this.event || "message", data: this.data.join("\n"), ...(this.id !== undefined ? { id: this.id } : {}) });
      this.event = "";
      this.data = [];
      return;
    }
    if (line.startsWith(":")) {
      this.onComment(line.slice(1).trimStart());
      return;
    }
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    switch (field) {
      case "event":
        this.event = value;
        break;
      case "data":
        this.data.push(value);
        break;
      case "id":
        if (!value.includes("\0")) this.id = value;
        break;
      case "retry":
        if (/^\d+$/.test(value)) this.onRetry(Number(value));
        break;
    }
  }
}

/** The events of contract/openapi.yaml (LiveReady, LiveTaskChanged, ...). */
export type LiveEvent =
  | { type: "ready"; session: string; heartbeatSeconds: number }
  | { type: "task.changed"; id: string; version: number; deleted: boolean }
  | { type: "agent_job.changed"; id: string; taskId: string | null; agentType: string; status: string }
  | { type: "closed"; reason: string };

/** toLiveEvent reads an SSE event of the stream. An unknown event, or bad data, gives null: clients ignore what they do not know. */
export function toLiveEvent(e: SSEEvent): LiveEvent | null {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(e.data) as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (e.event) {
    case "ready":
      return { type: "ready", session: String(d.session ?? ""), heartbeatSeconds: Number(d.heartbeat_seconds) || 15 };
    case "task.changed":
      return { type: "task.changed", id: String(d.id), version: Number(d.version), deleted: d.deleted === true };
    case "agent_job.changed":
      return { type: "agent_job.changed", id: String(d.id), taskId: typeof d.task_id === "string" ? d.task_id : null, agentType: String(d.agent_type), status: String(d.status) };
    case "closed":
      return { type: "closed", reason: String(d.reason ?? "") };
  }
  return null;
}

/** The state of the stream, as the rest of the app needs it. */
export type LiveState = "connecting" | "live" | "polling";

export interface LiveOptions {
  /** The URL of the stream, with the session query. */
  url: string;
  getToken: () => string | null;
  onUnauthorized: () => void;
  onEvent: (e: LiveEvent) => void;
  onState: (s: LiveState) => void;
  fetch?: typeof fetch;
  /** The first wait before a new try, doubled after each failure up to maxDelayMs. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
}

/**
 * LiveConnection holds one stream open and opens it again when it stops:
 * after 1 s, then 2 s, 4 s, up to 30 s, with jitter. While it is not live,
 * the state is "polling", and the screens poll as before. When the server
 * closes the stream because the same session opened a newer one
 * ("replaced"), the connection stops for good and the screens keep polling.
 * A 401 stops it too, and goes to the sign-in flow.
 */
export class LiveConnection {
  private readonly opts: Required<Omit<LiveOptions, "fetch">> & { fetch: typeof fetch };
  private abort: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private stopped = false;
  private heartbeatMs = 15_000;
  state: LiveState = "connecting";

  constructor(opts: LiveOptions) {
    this.opts = {
      baseDelayMs: 1000,
      maxDelayMs: 30_000,
      random: Math.random,
      ...opts,
      fetch: opts.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    };
  }

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.abort?.abort();
    this.abort = null;
  }

  private setState(s: LiveState): void {
    if (this.state === s) return;
    this.state = s;
    this.opts.onState(s);
  }

  private clearTimers(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.watchdog) clearTimeout(this.watchdog);
    this.timer = this.watchdog = null;
  }

  /** The stream must show a sign of life (an event or a heartbeat) within 2.5 heartbeats. */
  private feed(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.abort?.abort(), this.heartbeatMs * 2.5);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const token = this.opts.getToken();
    if (!token) {
      this.setState("polling");
      return;
    }
    const abort = new AbortController();
    this.abort = abort;
    let reconnect: "backoff" | "now" | "never" = "backoff";
    try {
      const res = await this.opts.fetch(this.opts.url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
        signal: abort.signal,
        cache: "no-store",
      });
      if (res.status === 401) {
        reconnect = "never";
        this.opts.onUnauthorized();
        return;
      }
      if (!res.ok || !res.body) return;
      this.feed();
      const reader = res.body.getReader();
      // An abort (the watchdog, or stop) ends the read at once.
      abort.signal.addEventListener("abort", () => void reader.cancel().catch(() => {}));
      const decoder = new TextDecoder();
      const parser = new SSEParser(
        (raw) => {
          this.feed();
          const e = toLiveEvent(raw);
          if (!e) return;
          if (e.type === "ready") {
            this.failures = 0;
            this.heartbeatMs = e.heartbeatSeconds * 1000;
            this.feed();
            this.setState("live");
          } else if (e.type === "closed") {
            reconnect = e.reason === "replaced" ? "never" : e.reason === "expired" ? "now" : "backoff";
          }
          this.opts.onEvent(e);
        },
        () => this.feed(),
      );
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
    } catch {
      // A network failure, an abort by the watchdog, or stop().
    } finally {
      if (this.abort === abort) this.abort = null;
      if (this.watchdog) clearTimeout(this.watchdog);
      this.watchdog = null;
      if (!this.stopped) this.after(reconnect);
    }
  }

  private after(reconnect: "backoff" | "now" | "never"): void {
    this.setState("polling");
    if (reconnect === "never") {
      this.stopped = true;
      return;
    }
    let delay = 0;
    if (reconnect === "backoff") {
      const base = Math.min(this.opts.maxDelayMs, this.opts.baseDelayMs * 2 ** this.failures);
      this.failures++;
      delay = base / 2 + (this.opts.random() * base) / 2;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, delay);
  }
}
