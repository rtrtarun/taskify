import type { Schemas } from "../api/client";

/**
 * Sample data for demo mode (the GitHub Pages build). Typed against the
 * contract, so a contract change that breaks it fails `npm run typecheck`.
 */

export const TENANT = "tenant_demo";
export const WORKSPACE = "ws_demo";
export const MEMBER = "usr_demo";
export const ADMIN = "usr_admin";

type Task = Schemas["Task"];
type Comment = Schemas["Comment"];
type AgentJob = Schemas["AgentJob"];
type AgentRun = Schemas["AgentRun"];
type Notification = Schemas["InAppNotification"];

export interface DemoData {
  tasks: Map<string, Task>;
  comments: Comment[];
  /** parent task id -> subtask ids */
  children: Map<string, string[]>;
  /** task id -> ids of the tasks it waits for */
  deps: Map<string, string[]>;
  jobs: AgentJob[];
  runs: Map<string, AgentRun[]>;
  notifications: Notification[];
  suggestions: Schemas["LearningSuggestion"][];
  outbox: Schemas["OutboxEntry"][];
  rules: Schemas["Rule"][];
  settings: Schemas["AgentSettings"];
}

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ids = {
  pricing: id(1),
  copy: id(2),
  design: id(3),
  publish: id(4),
  webhooks: id(5),
  planning: id(6),
  postgres: id(7),
  audit: id(8),
  rota: id(9),
  checkout: id(10),
  job: (n: number) => id(100 + n),
};

export function seed(now = Date.now()): DemoData {
  const ago = (minutes: number): string => new Date(now - minutes * 60_000).toISOString();
  const ahead = (hours: number): string => new Date(now + hours * 3_600_000).toISOString();

  const task = (n: string, title: string, o: Partial<Task> = {}): Task => ({
    id: n,
    tenant_id: TENANT,
    workspace_id: WORKSPACE,
    title,
    description: "",
    status: "todo",
    priority: "p3_medium",
    creator_id: MEMBER,
    assignee_id: MEMBER,
    labels: [],
    metadata: {},
    watcher_ids: [],
    due_at: null,
    remind_at: null,
    completed_at: null,
    archived_at: null,
    blocked_reason: null,
    version: 1,
    created_at: ago(600),
    updated_at: ago(60),
    ...o,
  });

  const tasks = new Map<string, Task>(
    [
      task(ids.pricing, "Launch the new pricing page", {
        description: "Ship the redesigned pricing page and announce it to customers.",
        status: "in_progress",
        priority: "p2_high",
        labels: ["growth", "launch"],
        due_at: ahead(72),
        version: 3,
        updated_at: ago(15),
      }),
      task(ids.copy, "Write the pricing copy", { status: "completed", completed_at: ago(200), labels: ["growth"], version: 2, updated_at: ago(200) }),
      task(ids.design, "Design the plan comparison table", { status: "in_progress", labels: ["growth"], version: 2, updated_at: ago(40) }),
      task(ids.publish, "Publish the page and update the sitemap", {
        status: "blocked",
        blocked_reason: "dependency",
        labels: ["growth"],
        version: 2,
        updated_at: ago(40),
      }),
      task(ids.webhooks, "Payment webhook retries are flooding the logs", {
        description: "Every failed charge retries five times and logs a stack trace each time.",
        priority: "p3_medium",
        labels: ["payments", "ops"],
        version: 2,
        updated_at: ago(8),
      }),
      task(ids.planning, "Write the Q1 planning doc", { priority: "p3_medium", due_at: ahead(30), labels: ["planning"], updated_at: ago(300) }),
      task(ids.postgres, "Upgrade the database to Postgres 17", {
        description: "Waiting on the vendor to confirm extension support.",
        status: "blocked",
        blocked_reason: "manual",
        priority: "p3_medium",
        labels: ["ops"],
        version: 2,
        updated_at: ago(500),
      }),
      task(ids.audit, "Review the accessibility audit", { status: "completed", completed_at: ago(1500), priority: "p4_low", labels: ["web"], version: 2, updated_at: ago(1500) }),
      task(ids.rota, "Set up the on-call rota", { priority: "p4_low", assignee_id: ADMIN, labels: ["ops"], updated_at: ago(900) }),
      task(ids.checkout, "Card payments fail for one bank", {
        description: "Customers of one bank see a decline at checkout. Support has three tickets.",
        status: "in_progress",
        priority: "p2_high",
        labels: ["payments"],
        version: 3,
        updated_at: ago(5),
      }),
    ].map((t) => [t.id, t]),
  );

  const comments: Comment[] = [
    { id: id(204), task_id: ids.checkout, author_id: ADMIN, body: "The bank changed its 3-D Secure flow last night.", mentions: [], created_at: ago(12) },
    { id: id(201), task_id: ids.pricing, author_id: ADMIN, body: "Copy is done. Design is next, then we can publish.", mentions: [], created_at: ago(220) },
    { id: id(202), task_id: ids.pricing, author_id: MEMBER, body: "Thanks @usr_admin. I will start on the table now.", mentions: [ADMIN], created_at: ago(180) },
    { id: id(203), task_id: ids.webhooks, author_id: ADMIN, body: "This is filling the log budget. Can we cap the retries?", mentions: [], created_at: ago(30) },
  ];

  const job = (n: number, o: Partial<AgentJob>): AgentJob => ({
    id: ids.job(n),
    task_id: null,
    agent_type: "triage",
    status: "completed",
    base_task_version: null,
    proposed_actions: null,
    execution_result: null,
    error_message: null,
    attempts: 1,
    decided_by: null,
    decided_at: null,
    created_at: ago(60),
    updated_at: ago(59),
    ...o,
  });

  const jobs: AgentJob[] = [
    job(1, {
      task_id: ids.pricing,
      agent_type: "decomposer",
      base_task_version: 1,
      execution_result: { summary: "Split into three subtasks." },
      created_at: ago(500),
      updated_at: ago(499),
    }),
    job(2, {
      task_id: ids.webhooks,
      agent_type: "triage",
      status: "awaiting_approval",
      base_task_version: 2,
      proposed_actions: [
        {
          tool: "UpdateTaskAttributes",
          call_id: "call_1",
          arguments: {
            task_id: ids.webhooks,
            priority: "p2_high",
            reasoning: "Failed charges are being retried five times each, which is flooding the logs and hiding real errors. It affects every customer who hits a card decline.",
          },
        },
      ],
      created_at: ago(7),
      updated_at: ago(7),
    }),
    job(3, {
      task_id: ids.postgres,
      agent_type: "blocker_investigator",
      status: "awaiting_approval",
      base_task_version: 2,
      proposed_actions: [
        {
          tool: "DraftResolutionComment",
          call_id: "call_2",
          arguments: {
            task_id: ids.postgres,
            body: "This has been blocked for over a week. Could you ask the vendor for an ETA, or decide whether to move to Postgres 16.9 meanwhile?",
            reasoning: "The task has had no update for eight days and nothing else depends on the vendor reply.",
          },
        },
      ],
      created_at: ago(120),
      updated_at: ago(120),
    }),
    job(4, {
      task_id: ids.checkout,
      agent_type: "triage",
      status: "awaiting_approval",
      base_task_version: 3,
      proposed_actions: [
        {
          tool: "UpdateTaskAttributes",
          call_id: "call_3",
          arguments: {
            task_id: ids.checkout,
            priority: "p1_critical",
            description: "Customers of one bank see a decline at checkout after its 3-D Secure change. Support has nine tickets.",
            reasoning: "Every card from this bank fails at checkout, and the ticket count tripled in an hour. Payments that fail are lost revenue.",
          },
        },
        {
          tool: "ShiftDueDate",
          call_id: "call_4",
          arguments: { task_id: ids.checkout, due_at: ahead(6), reasoning: "The fix must ship before the evening peak." },
        },
      ],
      created_at: ago(3),
      updated_at: ago(3),
    }),
    job(5, {
      task_id: ids.rota,
      agent_type: "triage",
      status: "awaiting_approval",
      base_task_version: 1,
      proposed_actions: [
        {
          tool: "ShiftDueDate",
          call_id: "call_5",
          arguments: { task_id: ids.rota, due_at: ahead(24 * 9), reasoning: "The rota is needed before the next release, which is in nine days." },
        },
      ],
      created_at: ago(300),
      updated_at: ago(300),
    }),
  ];

  const run = (turn: number, o: Partial<AgentRun>): AgentRun => ({
    turn,
    model: "demo-model",
    tool_name: null,
    tool_args: null,
    tool_result: null,
    outcome: "final",
    prompt_tokens: 900,
    completion_tokens: 120,
    latency_ms: 1400,
    created_at: ago(500),
    ...o,
  });
  const runs = new Map<string, AgentRun[]>([
    [
      ids.job(1),
      [
        run(1, {
          tool_name: "CreateSubtaskDAG",
          tool_args: {
            parent_task_id: ids.pricing,
            reasoning: "The launch has three clear steps, and publishing has to wait for the other two.",
            subtasks: [{ title: "Write the pricing copy" }, { title: "Design the plan comparison table" }, { title: "Publish the page and update the sitemap", depends_on: ["Write the pricing copy", "Design the plan comparison table"] }],
          },
          tool_result: { created: 3 },
          outcome: "tool_call",
        }),
        run(2, { outcome: "final", tool_result: "Split into three subtasks." }),
      ],
    ],
    [
      ids.job(4),
      [
        run(1, {
          tool_name: "multiple",
          tool_args: [
            { name: "UpdateTaskAttributes", arguments: { task_id: ids.checkout, priority: "p1_critical" } },
            { name: "ShiftDueDate", arguments: { task_id: ids.checkout } },
          ],
          outcome: "proposal",
          prompt_tokens: 1240,
          completion_tokens: 180,
          latency_ms: 1900,
          created_at: ago(3),
        }),
      ],
    ],
    [
      ids.job(2),
      [
        run(1, {
          tool_name: "UpdateTaskAttributes",
          tool_args: { task_id: ids.webhooks, priority: "p2_high", reasoning: "Failed charges are being retried five times each, which is flooding the logs." },
          outcome: "proposal",
          created_at: ago(7),
        }),
      ],
    ],
  ]);

  const note = (n: number, o: Partial<Notification>): Notification => ({
    id: `ntf_${n}`,
    event_type: "task.assigned",
    title: "",
    body: "",
    created_at: ago(30),
    task_id: null,
    job_id: null,
    task: null,
    read: false,
    signal: null,
    snoozed_until: null,
    ...o,
  });
  const asNotificationTask = (t: Task): Schemas["NotificationTask"] => ({
    id: t.id,
    title: t.title,
    status: t.status,
    priority: t.priority,
    assignee_id: t.assignee_id,
    labels: t.labels,
  });
  const notifications: Notification[] = [
    note(1, {
      event_type: "agent.approval_requested",
      title: "Triage agent suggests a higher priority",
      body: "It wants to raise \"Payment webhook retries are flooding the logs\" to P2 High. Your decision is needed.",
      created_at: ago(7),
      task_id: ids.webhooks,
      job_id: ids.job(2),
      task: asNotificationTask(tasks.get(ids.webhooks)!),
    }),
    note(2, {
      event_type: "task.escalated",
      title: "Blocked task needs attention",
      body: "\"Upgrade the database to Postgres 17\" has been blocked for 8 days.",
      created_at: ago(120),
      task_id: ids.postgres,
      task: asNotificationTask(tasks.get(ids.postgres)!),
    }),
    note(3, {
      event_type: "task.assigned",
      title: "Review the accessibility audit",
      body: "Assigned to you by usr_admin.",
      created_at: ago(1600),
      task_id: ids.audit,
      read: true,
      signal: "acted",
      task: asNotificationTask(tasks.get(ids.audit)!),
    }),
  ];

  return {
    tasks,
    comments,
    children: new Map([[ids.pricing, [ids.copy, ids.design, ids.publish]]]),
    deps: new Map([[ids.publish, [ids.copy, ids.design]]]),
    jobs,
    runs,
    notifications,
    suggestions: [
      {
        id: "sug_1",
        status: "PENDING_APPROVAL",
        rule_id: "rule_digest_low",
        event_pattern: { event_type: "task.updated", label: "ops" },
        current_adjustment: 0,
        proposed_adjustment: -8,
        signal_count: 14,
        rationale: "People dismissed 11 of 14 ops task updates in the last 30 days without opening them.",
      },
    ],
    outbox: [
      {
        id: id(301),
        aggregate_id: ids.webhooks,
        event_type: "task.updated",
        idempotency_key: "demo-key-1",
        status: "dead_letter",
        attempts: 8,
        max_attempts: 8,
        next_attempt_at: ago(10),
        last_error: "upstream_unavailable: AgentPulse returned 503",
        created_at: ago(240),
        dispatched_at: null,
        payload: { eventType: "task.updated", tenantId: TENANT, userId: MEMBER },
      },
      {
        id: id(302),
        aggregate_id: ids.pricing,
        event_type: "task.updated",
        idempotency_key: "demo-key-2",
        status: "dispatched",
        attempts: 1,
        max_attempts: 8,
        next_attempt_at: ago(20),
        last_error: null,
        created_at: ago(20),
        dispatched_at: ago(19),
        payload: { eventType: "task.updated", tenantId: TENANT, userId: MEMBER },
      },
    ],
    rules: [{ key: "task.escalated", agentpulse_rule_id: "rule_demo_1", created_at: ago(2000) }],
    settings: { agents_enabled: true, disabled_agents: [], require_hitl_for_all: true, max_subtasks_per_decomposition: 8 },
  };
}
