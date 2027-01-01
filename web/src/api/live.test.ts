import { afterEach, beforeEach, vi } from "vitest";
import { LiveConnection, SSEParser, toLiveEvent, type LiveEvent, type LiveState, type SSEEvent } from "./live";

describe("SSEParser", () => {
  function parse(chunks: string[]) {
    const events: SSEEvent[] = [];
    const comments: string[] = [];
    const retries: number[] = [];
    const p = new SSEParser((e) => events.push(e), (c) => comments.push(c), (r) => retries.push(r));
    for (const c of chunks) p.push(c);
    return { events, comments, retries };
  }

  test("reads events, comments, and retry, whatever the chunks", () => {
    const text = 'retry: 3000\nevent: ready\ndata: {"session":"a"}\n\n: ping\n\nevent: task.changed\ndata: {"id":"1"}\n\n';
    const whole = parse([text]);
    expect(whole.events).toEqual([
      { event: "ready", data: '{"session":"a"}' },
      { event: "task.changed", data: '{"id":"1"}' },
    ]);
    expect(whole.comments).toEqual(["ping"]);
    expect(whole.retries).toEqual([3000]);
    // One character at a time gives the same result.
    expect(parse([...text])).toEqual(whole);
  });

  test("accepts CR and CRLF, even when a CRLF is split across two chunks", () => {
    const { events } = parse(["event: a\r", "\ndata: 1\r\n\r", "\nevent: b\rdata: 2\r\r"]);
    expect(events).toEqual([
      { event: "a", data: "1" },
      { event: "b", data: "2" },
    ]);
  });

  test("joins data lines, keeps the id, and ignores unknown fields and events without data", () => {
    const { events } = parse(["id: 7\ndata: one\ndata:two\nfoo: bar\n\nevent: empty\n\ndata\n\n"]);
    expect(events).toEqual([
      { event: "message", data: "one\ntwo", id: "7" },
      { event: "message", data: "", id: "7" },
    ]);
  });
});

test("toLiveEvent reads the contract's events and ignores the rest", () => {
  expect(toLiveEvent({ event: "ready", data: '{"session":"s1","heartbeat_seconds":15}' })).toEqual({ type: "ready", session: "s1", heartbeatSeconds: 15 });
  expect(toLiveEvent({ event: "task.changed", data: '{"id":"t1","version":3,"deleted":false}' })).toEqual({ type: "task.changed", id: "t1", version: 3, deleted: false });
  expect(toLiveEvent({ event: "agent_job.changed", data: '{"id":"j1","task_id":null,"agent_type":"digest","status":"completed"}' })).toEqual({
    type: "agent_job.changed",
    id: "j1",
    taskId: null,
    agentType: "digest",
    status: "completed",
  });
  expect(toLiveEvent({ event: "closed", data: '{"reason":"replaced"}' })).toEqual({ type: "closed", reason: "replaced" });
  expect(toLiveEvent({ event: "something.new", data: "{}" })).toBeNull();
  expect(toLiveEvent({ event: "ready", data: "not json" })).toBeNull();
});

/** A fake stream: the test writes SSE text into it and ends it. */
function fakeStream() {
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctrl = c) });
  const enc = new TextEncoder();
  return {
    response: new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }),
    write: (s: string) => ctrl.enqueue(enc.encode(s)),
    end: () => ctrl.close(),
  };
}

describe("LiveConnection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(responses: (() => Response | Promise<Response>)[], token: string | null = "tok") {
    const events: LiveEvent[] = [];
    const states: LiveState[] = [];
    const requests: RequestInit[] = [];
    const unauthorized = vi.fn();
    let n = 0;
    const fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      requests.push(init!);
      const next = responses[Math.min(n++, responses.length - 1)];
      return next();
    }) as unknown as typeof globalThis.fetch;
    const conn = new LiveConnection({
      url: "http://localhost/api/v1/events?session=s1",
      getToken: () => token,
      onUnauthorized: unauthorized,
      onEvent: (e) => events.push(e),
      onState: (s) => states.push(s),
      fetch,
      random: () => 1,
    });
    return { conn, events, states, requests, unauthorized, fetch };
  }
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  test("sends the token in a header, never in the URL, and goes live on ready", async () => {
    const s = fakeStream();
    const t = setup([() => s.response]);
    t.conn.start();
    await tick();
    expect((t.requests[0].headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(t.fetch).toHaveBeenCalledWith("http://localhost/api/v1/events?session=s1", expect.anything());
    s.write('event: ready\ndata: {"session":"s1","heartbeat_seconds":15}\n\nevent: task.changed\ndata: {"id":"t1","version":2,"deleted":false}\n\n');
    await tick();
    expect(t.states).toEqual(["live"]);
    expect(t.events.map((e) => e.type)).toEqual(["ready", "task.changed"]);
    t.conn.stop();
  });

  test("falls back to polling when the stream stops, and tries again with a growing delay", async () => {
    const first = fakeStream();
    const t = setup([() => first.response, () => Promise.reject(new TypeError("offline")), () => fakeStream().response]);
    t.conn.start();
    await tick();
    first.write('event: ready\ndata: {"heartbeat_seconds":15}\n\n');
    await tick();
    first.end();
    await tick();
    expect(t.states).toEqual(["live", "polling"]);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    await tick(1000); // the first wait: 1 s
    expect(t.fetch).toHaveBeenCalledTimes(2);
    await tick(1999); // then 2 s
    expect(t.fetch).toHaveBeenCalledTimes(2);
    await tick(1);
    expect(t.fetch).toHaveBeenCalledTimes(3);
    t.conn.stop();
  });

  test("a stream that goes quiet for 2.5 heartbeats is dropped", async () => {
    const s = fakeStream();
    const t = setup([() => s.response, () => fakeStream().response]);
    t.conn.start();
    await tick();
    s.write('event: ready\ndata: {"heartbeat_seconds":2}\n\n');
    await tick(4000);
    s.write(": ping\n\n"); // a heartbeat keeps it
    await tick(4000);
    expect(t.states).toEqual(["live"]);
    await tick(1100);
    expect(t.states).toEqual(["live", "polling"]);
    t.conn.stop();
  });

  test("replaced: a newer stream of the session took over, so this one stops and the screen polls", async () => {
    const s = fakeStream();
    const t = setup([() => s.response]);
    t.conn.start();
    await tick();
    s.write('event: ready\ndata: {}\n\nevent: closed\ndata: {"reason":"replaced"}\n\n');
    s.end();
    await tick(60_000);
    expect(t.states).toEqual(["live", "polling"]);
    expect(t.fetch).toHaveBeenCalledTimes(1);
  });

  test("expired: connects again at once", async () => {
    const s = fakeStream();
    const t = setup([() => s.response, () => fakeStream().response]);
    t.conn.start();
    await tick();
    s.write('event: ready\ndata: {}\n\nevent: closed\ndata: {"reason":"expired"}\n\n');
    s.end();
    await tick(10);
    expect(t.fetch).toHaveBeenCalledTimes(2);
    t.conn.stop();
  });

  test("a 401 goes to the sign-in flow, and no token means no stream", async () => {
    const t = setup([() => new Response("{}", { status: 401 })]);
    t.conn.start();
    await tick(60_000);
    expect(t.unauthorized).toHaveBeenCalledTimes(1);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.states).toEqual(["polling"]);

    const none = setup([() => fakeStream().response], null);
    none.conn.start();
    await tick(60_000);
    expect(none.fetch).not.toHaveBeenCalled();
    expect(none.states).toEqual(["polling"]);
  });

  test("a server error is tried again later", async () => {
    const t = setup([() => new Response("{}", { status: 503 }), () => fakeStream().response]);
    t.conn.start();
    await tick();
    expect(t.states).toEqual(["polling"]);
    await tick(1000);
    expect(t.fetch).toHaveBeenCalledTimes(2);
    t.conn.stop();
  });
});
