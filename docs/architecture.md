# Taskify Architecture

Companion documents: [features.md](features.md) (what and why), [milestones.md](milestones.md) (delivery order), and [implementation/README.md](implementation/README.md) (the plan at task level). Source material, now in the archive: [initial.md](archive/initial.md) and [agentic.md](archive/agentic.md).

The diagrams use Mermaid. GitHub shows them. VS Code shows them with a Mermaid preview extension.

Contents:

1. [Scope and current state](#1-scope-and-current-state)
2. [High-level design](#2-high-level-design)
3. [Flows](#3-flows)
4. [Data model](#4-data-model)
5. [Low-level design](#5-low-level-design)
6. [Cross-cutting concerns](#6-cross-cutting-concerns)
7. [Where this document departs from the source documents](#7-where-this-document-departs-from-the-source-documents)
8. [Decisions](#8-decisions)
9. [Clients and portability: contract, Python, CLI, web frontend](#9-clients-and-portability)

Sections 2 to 6 describe the Go service. Section 9 describes what we built around it. Section 9 is last, so that the section numbers that exist do not change.

---

## 1. Scope and current state

**Target:** A multi-tenant Go task service. It sends task lifecycle events to AgentPulse through a transactional outbox. It runs background LLM agents that enrich, decompose, and unblock tasks, under human-in-the-loop controls. Around the service are a language-neutral contract, a CLI, a web frontend, and a Python client SDK (section 9). There is one server, in Go.

**Today (2026-12-06):** Release R1 is built and released (v0.1.0 to v0.3.0). R1 is the task service, the transactional outbox, the relay, the scheduler, the REST API, the webhooks, and the observability in sections 2 to 6. R2 is complete. R2 is the agent runtime (M5), the human-in-the-loop bridge (M6), the triage, decomposer, blocker, digest, and learning agents (M7 to M11), and the AgentPulse `/v1/` alignment (AP). The [implementation record](archive/implementation-record.md) lists its departures. In section 9, all four clients are built:

- the OpenAPI contract, the conformance suite, and the list endpoints that the clients need (M12)
- the generated Go client and the `taskctl` CLI (M13)
- the web frontend, which also builds as a demo without a server for GitHub Pages (M14)
- the Python SDK (M15)

[milestones.md](milestones.md) gives the progress of each milestone.

**AgentPulse contract: agreed, but not yet run against AgentPulse.** We read the AgentPulse repository on 2026-11-22. It did not agree with the contract that this document first used. The owner decided to extend AgentPulse to the Taskify design (decision 27). The contract in section 5.5 is the contract agreed with milestone 40 of AgentPulse, recorded in [blockers.md](blockers.md). We examined it against the AgentPulse plan for that milestone, not against AgentPulse code that runs. The Taskify client ran only against the mock in `tests/mockagentpulse`, which enforces the agreed rules. Task M0-07 runs the client and webhook tests against a real AgentPulse when slices 40a to 40d ship.

---

## 2. High-level design

### 2.1 System context

```mermaid
flowchart LR
    user["Users and scripts"]
    admin["Workspace admin"]
    cli["taskctl CLI"]
    web["Web frontend"]
    pysdk["Python SDK"]
    subgraph taskify["Taskify server"]
        api["HTTP API"]
        workers["Background workers"]
    end
    pg[("PostgreSQL")]
    ap["AgentPulse notification-service"]
    llm["LLM endpoint: Ollama, vLLM, or hosted API"]
    channels["Slack, email, in-app, webhook"]

    user --> cli & web & pysdk
    pysdk -->|"REST /api/v1"| api
    user -->|"REST /api/v1"| api
    admin --> web
    cli -->|"REST /api/v1"| api
    web -->|"REST /api/v1"| api
    api --> pg
    workers --> pg
    workers -->|"notify, feedback, rules"| ap
    workers -->|"chat completion with tools"| llm
    ap -->|"deliver"| channels
    channels -->|"user clicks action"| ap
    ap -->|"signed webhook"| api
```

Taskify owns the task data and decides **what happened**. AgentPulse decides **who gets a message, when, and how**. The LLM proposes actions. The Go code of Taskify decides if they run, and how.

### 2.2 Containers and components

One Go binary runs the API and all workers. The workers coordinate through PostgreSQL row locks, so any number of replicas can run.

```mermaid
flowchart TB
    subgraph proc["taskify process"]
        direction TB
        subgraph apiLayer["API layer"]
            router["Router and middleware"]
            taskH["Task handlers"]
            hookH["Webhook handler"]
            adminH["Admin handlers"]
            agentH["Agent job handlers"]
        end
        subgraph svcLayer["Service layer"]
            taskSvc["TaskService"]
            fbSvc["FeedbackService"]
            agentSvc["AgentJobService"]
        end
        subgraph workerLayer["Workers"]
            relay["Outbox relay"]
            sched["Deadline scheduler"]
            agentRt["Agent runtime"]
            cleanup["Outbox cleanup"]
        end
        subgraph agentPkg["Agent package"]
            agents["Triage, Decomposer, Blocker, Digest, Learning"]
            registry["Tool registry"]
            llmClient["LLM client"]
        end
        subgraph adapters["Adapters"]
            repo["Postgres repositories"]
            apClient["AgentPulse client with circuit breaker"]
        end
    end
    pg[("PostgreSQL")]
    ap["AgentPulse"]
    llm["LLM endpoint"]

    router --> taskH & hookH & adminH & agentH
    taskH --> taskSvc
    hookH --> taskSvc & fbSvc & agentSvc
    adminH --> apClient
    agentH --> agentSvc
    taskSvc --> repo
    fbSvc --> apClient
    agentSvc --> repo
    relay --> repo & apClient
    sched --> repo
    cleanup --> repo
    agentRt --> repo & agents
    agents --> registry & llmClient
    registry --> taskSvc
    repo --> pg
    apClient --> ap
    llmClient --> llm
```

### 2.3 Component responsibilities

| Component | Responsibility | Never does |
| --- | --- | --- |
| API layer | Parse, authenticate, validate, and map errors to HTTP status | Call AgentPulse or the LLM for task writes |
| `TaskService` | Apply the business rules. Run the transaction that writes the task, outbox, and agent job rows | Network I/O |
| `FeedbackService` | Send feedback signals to AgentPulse | Change tasks |
| `AgentJobService` | Apply or dismiss Tier 2 proposals | Call the LLM |
| Outbox relay | Claim pending outbox rows, call AgentPulse, record the result | Create events |
| Deadline scheduler | Find due-soon, overdue, and stale tasks. Write reminder events. Queue blocker investigations, the daily morning briefs, and the weekly learning jobs | Call AgentPulse directly |
| Agent runtime | Claim agent jobs, run the reasoning loop, record the history | Change tasks other than through tools |
| Tool registry | Validate typed tool calls, and run them through `TaskService` | Accept the tenant or the scope from model output |
| LLM client | OpenAI-compatible chat completion with tool calling, timeout, retry | Hold business logic |
| AgentPulse client | Typed calls, circuit breaker, trace header injection | Retry by itself (the relay owns retry) |
| Repositories | SQL, transactions, optimistic locking, `SKIP LOCKED` claims | Business rules |

### 2.4 Design principles

1. **No remote calls on the write path.** HTTP handlers write only to PostgreSQL. Thus, the API latency does not depend on the latency of AgentPulse or the LLM.
2. **One transaction for each state change.** The task row, the outbox rows, and the agent job rows commit together, or not at all.
3. **At-least-once delivery, with duplicates removed downstream.** The relay can send an event two times. The deterministic idempotency key makes this harmless.
4. **PostgreSQL is the only coordinator.** `FOR UPDATE SKIP LOCKED` replaces a distributed lock manager or a message broker.
5. **Models propose, Go disposes.** The LLM sends tool calls. Typed Go code validates them, gives them a tier, and runs them.
6. **Persons approve the changes that are difficult to undo.**

---

## 3. Flows

### 3.1 Task write with transactional outbox

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant H as Task handler
    participant S as TaskService
    participant DB as PostgreSQL
    participant W as Wake-up channel

    C->>H: PATCH /api/v1/tasks/ID with If-Match version
    H->>S: UpdateTask(cmd)
    S->>DB: BEGIN
    S->>DB: SELECT task FOR UPDATE
    S->>S: validate transition, diff fields, derive events
    S->>DB: UPDATE tasks SET ..., version = version + 1 WHERE id AND version
    alt zero rows updated
        S->>DB: ROLLBACK
        S-->>H: ErrVersionConflict
        H-->>C: 409 Conflict
    else updated
        S->>DB: INSERT notification_outbox, one row per event and recipient
        S->>DB: INSERT agent_jobs if a human-authored event matches an agent trigger and workspace agent_settings allow it
        S->>DB: COMMIT
        S->>W: non-blocking signal
        S-->>H: updated task
        H-->>C: 200 OK with new version
    end
```

### 3.2 Outbox relay dispatch

```mermaid
sequenceDiagram
    autonumber
    participant R as Relay worker
    participant DB as PostgreSQL
    participant CB as Circuit breaker
    participant AP as AgentPulse

    loop on wake-up signal or every 200 ms
        R->>DB: claim batch: pending and next_attempt_at due, FOR UPDATE SKIP LOCKED, set processing
        DB-->>R: up to 100 rows
        par for each row, bounded by worker count
            R->>CB: allow?
            alt breaker open
                CB-->>R: rejected
                R->>DB: set pending, next_attempt_at after cooldown, attempts unchanged
            else breaker closed
                R->>AP: POST /v1/notify with idempotencyKey and traceparent, or PUT the contact for a contact.update row
                alt 2xx, or duplicate acknowledged
                    R->>DB: set dispatched, dispatched_at = now
                else 4xx other than 429
                    R->>DB: set dead_letter with last_error
                else 5xx, 429, or timeout
                    R->>DB: attempts + 1
                    alt attempts reached max_attempts
                        R->>DB: set dead_letter
                    else
                        R->>DB: set pending, next_attempt_at = now + random(0, min(60s, 500ms * 2^attempts))
                    end
                end
            end
        end
    end
```

A reaper returns rows that stay in `processing` for longer than a lease period (for example 60 seconds) to `pending`. This covers a relay that crashes between the claim and the result.

### 3.3 Deadline scheduler

```mermaid
sequenceDiagram
    autonumber
    participant T as Scheduler tick
    participant DB as PostgreSQL

    T->>DB: BEGIN
    T->>DB: SELECT open tasks with due_at within 24h and not yet notified, FOR UPDATE SKIP LOCKED LIMIT n
    T->>DB: INSERT outbox task.due_soon, ON CONFLICT (idempotency_key) DO NOTHING
    T->>DB: UPDATE tasks SET last_due_soon_notified_at = now
    T->>DB: COMMIT
    T->>DB: BEGIN
    T->>DB: SELECT open tasks with due_at in the past and last_overdue_notified_at before today, FOR UPDATE SKIP LOCKED LIMIT n
    T->>DB: INSERT outbox task.overdue keyed by date, ON CONFLICT DO NOTHING
    T->>DB: UPDATE tasks SET last_overdue_notified_at = now
    T->>DB: COMMIT
    T->>DB: BEGIN
    T->>DB: SELECT in_progress tasks with no edit or comment for 48h and no investigation today, FOR UPDATE SKIP LOCKED LIMIT n
    T->>DB: INSERT agent_jobs blocker_investigator, one per task per UTC day
    T->>DB: COMMIT
    opt from DIGEST_BRIEF_HOUR_UTC until the day's scan completes
        T->>DB: list people with open work or a pending approval and no brief job today
        T->>DB: INSERT agent_jobs digest, one per person per UTC day
    end
    opt from the first tick of each ISO week until the week's scan completes
        T->>DB: list tenants with a workspace that allows the learning agent and no job this week
        T->>DB: INSERT agent_jobs learning, one per tenant per ISO week
    end
```

Two protections make this safe across replicas. `SKIP LOCKED` prevents two schedulers from taking the same task. If two schedulers do take it, the unique `idempotency_key` prevents a second insert. Each scan runs in batches of n (100), until a batch has fewer rows than n.

The same tick queues three kinds of agent job. The query that finds each job also examines the workspace settings. The scheduler queues each job independently of `AGENTS_ENABLED`, the same as the jobs of a task change. The job dedup key keeps each job unique (section 4.4). Thus, if the scans on two replicas overlap, they queue the job one time.

| Job | Who or what | When | Details |
| --- | --- | --- | --- |
| Stale investigation (`blocker_investigator`) | An `in_progress` task with no edit and no comment, from any person, in 48 hours (G12), in a workspace that permits the blocker agent | Each tick, a maximum of one time for each task in each UTC day | D33 |
| Morning brief (`digest`, no task) | Each person who is the assignee of a `todo` or `in_progress` task, or the owner of a task with a job that waits for approval, in a workspace that permits the digest agent | From `DIGEST_BRIEF_HOUR_UTC` (default 08:00 UTC; no time zone for each user), one time for each person in each UTC day, for all the workspaces of that person | D40. The agent then skips a person with nothing to report (D39) |
| Learning (`learning`, no task) | Each tenant with a workspace that permits the learning agent | From the first tick of each ISO week (Monday 00:00 UTC), one time for each tenant in each week | D55 |

Briefs and learning jobs take no row locks. When the brief scan of the day runs to the end, the replica remembers it, and later ticks skip it. The same applies to the learning scan of the week. If a different replica just queued a batch, the scan stops until the next tick.

### 3.4 Notification pipeline inside AgentPulse

This diagram is for orientation only. Taskify does not implement this pipeline.


```mermaid
flowchart LR
    n["/v1/notify request"] --> d{"idempotencyKey seen in Redis?"}
    d -->|yes| drop["Acknowledge, do nothing"]
    d -->|no| p["Apply user preferences"]
    p --> r["Match payloadMatch rules"]
    r --> s["Attention score = heuristic + approved learned adjustment, clamped to plus or minus 20"]
    s --> b{"Score high and budget available?"}
    b -->|yes| now["Deliver now: Slack, email, in-app"]
    b -->|no| dig["Digest queue"]
```

### 3.5 Feedback and inbound action webhook

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant CH as Slack or email
    participant AP as AgentPulse
    participant H as Webhook handler
    participant S as TaskService
    participant F as FeedbackService

    U->>CH: clicks Mark done
    CH->>AP: action callback
    AP->>H: POST /api/v1/webhooks/agentpulse with X-AgentPulse-Signature
    H->>H: verify HMAC-SHA256, reject if timestamp older than 5 min
    alt invalid
        H-->>AP: 401
    else valid
        H->>S: CompleteTask(taskID, actor)
        S-->>H: ok, task.completed queued in outbox
        H->>F: RecordFeedback(acted)
        F->>AP: POST /v1/feedback
        H-->>AP: 200
    end
```

The direct path, `POST /api/v1/tasks/{id}/feedback`, does not use the webhook. It calls `FeedbackService` for signals from a Taskify client.

### 3.6 Agent job loop

```mermaid
sequenceDiagram
    autonumber
    participant RT as Agent runtime
    participant DB as PostgreSQL
    participant A as Agent
    participant L as LLM
    participant TR as Tool registry
    participant S as TaskService

    RT->>DB: claim pending agent_jobs, FOR UPDATE SKIP LOCKED, set running
    RT->>A: Run(job)
    A->>DB: load task, comments, dependencies, similar tasks
    A->>A: build messages and the tool list allowed for this agent
    loop at most MaxTurns
        A->>L: chat completion with tools, 30 s timeout
        alt HTTP 429 or 503
            A->>L: retry with exponential backoff
        end
        L-->>A: tool calls or final message
        A->>DB: INSERT agent_run_history
        alt output is not valid JSON or fails schema
            A->>L: one repair turn carrying the validation error
        else valid tool call
            A->>TR: Dispatch(tenant and task from job, name, args)
            alt Tier 1
                TR->>S: typed mutation with expected version, actor = agent
                S-->>TR: result or ErrVersionConflict
                TR-->>A: tool result
            else Tier 2
                TR-->>A: recorded as proposal, not executed
            end
        end
    end
    alt proposals exist
        RT->>DB: save proposed_actions, set awaiting_approval, INSERT outbox agent.approval_requested
    else no proposals
        RT->>DB: save execution_result, set completed
    end
```

On `ErrVersionConflict`, the runtime returns the job to `pending`, so that the next run sees the edit of the person. On an unrecoverable error, the runtime sets the job to `failed`, with `error_message`. A failed job never leaves partial Tier 1 writes from the same tool call, because each tool call is one transaction.

### 3.7 Human-in-the-loop approval

```mermaid
sequenceDiagram
    autonumber
    participant RT as Agent runtime
    participant DB as PostgreSQL
    participant R as Outbox relay
    participant AP as AgentPulse
    participant U as User
    participant H as Agent job handler
    participant J as AgentJobService

    RT->>DB: job awaiting_approval, outbox agent.approval_requested
    R->>AP: /v1/notify with actionUrls approve and reject
    AP->>U: interactive notification
    U->>AP: clicks Approve
    AP->>H: signed callback, routed to apply
    H->>J: Apply(jobID, decidedBy)
    J->>DB: BEGIN, SELECT job FOR UPDATE
    alt job not awaiting_approval
        J-->>H: no-op, already decided
    else task version differs from base_task_version
        J->>DB: set failed, error_message = stale_version, COMMIT
        J-->>H: 409
    else current
        J->>DB: apply proposed actions, write outbox events
        J->>DB: set completed, decided_by, decided_at, COMMIT
        J-->>H: 200
    end
    H->>AP: POST /feedback acted
```

Reject follows the same path to `dismissed`. It changes no task data, and records `dismissed` feedback.

### 3.8 Task decomposition

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant H as Task handler
    participant DB as PostgreSQL
    participant A as DecomposerAgent
    participant L as LLM
    participant T as CreateSubtaskDAG tool

    C->>H: POST /api/v1/tasks/ID/decompose
    H->>DB: INSERT agent_jobs type decomposer
    H-->>C: 202 Accepted with job id
    A->>L: parent task plus instruction to produce subtasks with depends_on
    L-->>A: CreateSubtaskDAG tool call
    A->>T: Execute
    T->>T: resolve depends_on titles to siblings, reject unknown titles
    T->>T: topological sort, reject cycles
    T->>DB: BEGIN
    T->>DB: INSERT child tasks with parent_id, those with blockers as blocked with reason dependency
    T->>DB: INSERT task_dependencies rows, one per depends_on link
    T->>DB: INSERT outbox task.created only for children with no blockers
    T->>DB: COMMIT
    Note over DB: later, when a blocker completes
    DB->>DB: TaskService finds children whose blockers are all completed or archived and writes task.unblocked to outbox
```

---

## 4. Data model

### 4.1 Entity relationship diagram

```mermaid
erDiagram
    TASKS ||--o{ TASKS : "parent_id"
    TASKS ||--o{ TASK_WATCHERS : "watched by"
    TASKS ||--o{ TASK_COMMENTS : "has"
    TASKS ||--o{ NOTIFICATION_OUTBOX : "aggregate_id"
    TASKS ||--o{ AGENT_JOBS : "subject of"
    AGENT_JOBS ||--o{ AGENT_RUN_HISTORY : "records"
    AGENT_JOBS ||--o{ LEARNING_SUGGESTIONS : "submits"
    TASKS ||--o{ TASK_DEPENDENCIES : "is blocked via task_id"
    TASKS ||--o{ TASK_DEPENDENCIES : "blocks via depends_on_task_id"
    WORKSPACES ||--o{ TASKS : "contains"

    WORKSPACES {
        varchar tenant_id PK
        varchar id PK
        varchar name
        jsonb agent_settings "R2"
        timestamptz created_at
        timestamptz updated_at
    }
    TASK_DEPENDENCIES {
        uuid task_id PK, FK
        uuid depends_on_task_id PK, FK
        varchar tenant_id
        timestamptz created_at
    }

    TASKS {
        uuid id PK
        varchar tenant_id
        varchar workspace_id
        varchar title
        text description
        task_status status
        task_priority priority
        varchar creator_id
        varchar assignee_id "nullable"
        text_array labels
        jsonb metadata
        timestamptz due_at "nullable"
        timestamptz remind_at "nullable"
        timestamptz completed_at "nullable"
        timestamptz last_due_soon_notified_at "nullable"
        timestamptz last_overdue_notified_at "nullable"
        task_status status_before_blocked "nullable"
        varchar blocked_reason "nullable: dependency or manual"
        int version
        uuid parent_id FK "nullable, R2"
        timestamptz archived_at "nullable"
        int estimated_minutes "nullable, R2"
        jsonb agent_metadata "R2"
        timestamptz unblocked_at "nullable, R2"
        timestamptz created_at
        timestamptz updated_at
    }
    TASK_WATCHERS {
        uuid task_id PK, FK
        varchar user_id PK
        timestamptz created_at
    }
    TASK_COMMENTS {
        uuid id PK
        uuid task_id FK
        varchar author_id
        text body
        text_array mentions
        timestamptz created_at
    }
    NOTIFICATION_OUTBOX {
        uuid id PK
        varchar tenant_id
        uuid aggregate_id
        varchar event_type
        varchar idempotency_key UK
        jsonb payload
        jsonb trace_context
        outbox_status status
        int attempts
        int max_attempts
        timestamptz next_attempt_at
        timestamptz claimed_at "nullable"
        text last_error "nullable"
        timestamptz created_at
        timestamptz dispatched_at "nullable"
    }
    AGENT_JOBS {
        uuid id PK
        varchar tenant_id
        uuid task_id FK "nullable for user-scoped agents"
        varchar agent_type
        agent_job_status status
        varchar dedup_key UK
        int base_task_version "nullable"
        jsonb input_context
        jsonb proposed_actions "nullable"
        jsonb execution_result "nullable"
        text error_message "nullable"
        int attempts
        int conflict_count
        timestamptz retry_after "nullable"
        varchar decided_by "nullable"
        timestamptz decided_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    AGENT_RUN_HISTORY {
        uuid id PK
        uuid job_id FK
        int turn
        varchar model
        varchar tool_name "nullable"
        jsonb tool_args "nullable"
        jsonb tool_result "nullable"
        varchar outcome
        int prompt_tokens
        int completion_tokens
        int latency_ms
        timestamptz created_at
    }
    LEARNING_SUGGESTIONS {
        uuid id PK
        varchar tenant_id
        uuid job_id FK
        text event_type
        text label "nullable"
        int current_adjustment
        int proposed_adjustment
        int signal_count
        text rationale
        timestamptz created_at
    }
```

The diagram does not show these tables: `workspace_rules`, which belongs to a workspace, and `webhook_deliveries`, `webhook_callbacks`, and `user_contacts`, which refer to no other table. Section 4.2 describes them.

### 4.2 Table notes

| Table | Migration | Notes |
| --- | --- | --- |
| `tasks` | `000001`, extended by `000004` and `000006` | The full DDL for the base columns is in [initial.md](archive/initial.md) section 4.B. IDs are UUIDv7, generated in Go, so that they sort by creation time. `000006` adds `unblocked_at`: the last time that the task went from `blocked` to `todo` or `in_progress`, by dependency release or by a person. The morning brief lists the tasks unblocked in the 24 hours before it (D37). The task API does not show it. |
| `task_watchers` | `000001` | Composite primary key `(task_id, user_id)`. |
| `task_comments` | `000001` | At insert time, the server extracts `mentions` from the `@username` tokens. |
| `notification_outbox` | `000002` | One row for each event and recipient. `idempotency_key` is unique. `aggregate_id` has no foreign key, so outbox rows stay after a task deletion. |
| `task_dependencies` | `000004` | Replaces the `blocked_by UUID[]` column (decision 4). One row means that `task_id` cannot start until `depends_on_task_id` is complete. The two foreign keys cascade on delete, which occurs only on a permanent delete. A `CHECK (task_id <> depends_on_task_id)` prevents a dependency of a task on itself. The foreign keys do not prove that the two tasks have the same tenant, so the service examines that before the insert. |
| `workspaces` | `000001`; `agent_settings` added in `000004` | Primary key `(tenant_id, id)`, with `name`. `tasks (tenant_id, workspace_id)` has a foreign key to it (decision 19). Migration `000001` makes the table, not `000004`, so the foreign key exists from the first task. If we added it later, we would have to backfill each workspace ID already in use, and task creation would start to fail for unknown workspaces. The default of `agent_settings` is: agents off, approval required for all changes, and a maximum of 5 subtasks. The foreign key is `ON DELETE RESTRICT` (decision 24). Nobody can delete a workspace while a task refers to it. Thus, an accidental delete cannot bypass soft archive, outbox scrubbing, or agent job cleanup. On purpose, there is no workspace purge endpoint. To decommission a workspace, use an administrative script. The script verifies soft archives, drains the outbox, and cleans dependencies before it touches the workspace row. |
| `agent_jobs` | `000004`, extended by `000005` | The base DDL is in [agentic.md](archive/agentic.md) section 4.A, with the changes in section 7 below. `000005` adds `retry_after`: before this time, the runtime does not claim a pending job (a failed run waits 30 s, 2 min, then 10 min; a version conflict waits 10 s). It also adds `conflict_count`: the first 5 conflicts do not use an attempt (D24). While a job runs, its `updated_at` is its lease (D23). A morning brief is a digest job with no task. It names its person in `input_context.user_id` (D40). A learning job also has no task (D55). |
| `notification_acks` | migration `000010` (M14-06; `000001` to `000009` are in use) | `(tenant_id, user_id, notification_id)` primary key, `signal`, `acked_at`. The local read state for the in-app feed (section 9.6). The diagram above does not show it, because it refers to AgentPulse notification IDs, not to Taskify rows. |
| (no table) | migration `000011` (M17) | Trigger functions `taskify_live_*` on `tasks`, `task_comments`, `task_dependencies`, and `agent_jobs`. They send `NOTIFY taskify_live` with IDs only, for the live update stream (section 9.6, D92). |
| `workspace_rules` | `000003` | `(tenant_id, workspace_id, rule_key)` primary key, `agentpulse_rule_id`. Records which default AgentPulse rules a workspace has. Thus, you can repeat `bootstrap-rules`, and it makes no duplicates. |
| `webhook_deliveries` | `000003` | The signature of each accepted AgentPulse callback, kept for one hour. Thus, a replayed callback changes nothing. |
| `webhook_callbacks` | `000007` | `(tenant_id, callback_id)` primary key, `received_at`. The `callbackId` of each applied callback, kept for 7 days. Thus, a retry of one click, signed again, changes nothing (AP-06). |
| `user_contacts` | `000007` | `(tenant_id, user_id)` primary key, nullable `email`, `slack_user_id`, `phone`, `updated_at`. The contact of the person, sent to AgentPulse (AP-05). |
| `agent_run_history` | `000004` | One row for each model turn. The AG-102 backlog item names it, but the source does not define it. This document proposes the definition. |
| `learning_suggestions` | `000008` | The learning suggestions that Taskify submitted to AgentPulse (M11): tenant, learning job (foreign key, cascading), `event_type`, nullable `label`, current and proposed adjustments (each -20 to 20), `signal_count` (5 or more), `rationale`, `created_at`. Unique on job, event type, and label, so a job submits a pattern one time. After a submission, the learning agent does not touch that pattern for 30 days (D57). |

Indexes:

| Index | Purpose |
| --- | --- |
| `idx_tasks_tenant_assignee_status (tenant_id, assignee_id, status)` | List and workload queries |
| `idx_tasks_due_scan (due_at, status)` partial on open tasks with a due date | Deadline scheduler |
| `task_dependencies` primary key `(task_id, depends_on_task_id)` | "What does this task wait on?" |
| `idx_task_deps_reverse (tenant_id, depends_on_task_id)` | "Which tasks wait on this task?" |
| `idx_tasks_parent (parent_id)` partial where not null | Subtask lists |
| `idx_outbox_poll (next_attempt_at, created_at)` partial where `status = 'pending'` | Relay claim |
| `idx_agent_jobs_poll (status, created_at)` partial where `status = 'pending'` | Agent runtime claim |
| `idx_agent_jobs_brief (tenant_id, input_context->>'user_id', created_at DESC)` partial where `agent_type = 'digest'` (`000006`) | The latest brief of a person, `GET /me/brief` |
| `idx_webhook_callbacks_received (received_at)` (`000007`) | Deletion of callback IDs older than 7 days |
| `idx_learning_suggestions_job_pattern` unique on `(job_id, event_type, COALESCE(label, ''))` (`000008`) | A job submits a pattern one time |
| `idx_learning_suggestions_tenant (tenant_id, created_at)` (`000008`) | The patterns that the tenant submitted in the 30-day window |

### 4.3 State machines

**Task status.** The transitions are as decided (decision 9).

```mermaid
stateDiagram-v2
    [*] --> todo
    todo --> in_progress
    todo --> blocked
    todo --> completed
    in_progress --> blocked
    in_progress --> completed
    in_progress --> todo
    blocked --> in_progress
    blocked --> todo
    completed --> in_progress : reopen
    todo --> archived
    in_progress --> archived
    blocked --> archived
    completed --> archived
    archived --> todo : restore
```

| Current | Permitted targets |
| --- | --- |
| `todo` | `in_progress`, `completed`, `blocked`, `archived` |
| `in_progress` | `blocked`, `completed`, `todo`, `archived` |
| `blocked` | `in_progress`, `todo`, `archived` |
| `completed` | `in_progress` (reopen), `archived` |
| `archived` | `todo` (restore) |

All other transitions fail with `ErrInvalidStateTransition`, before a database write or an outbox write.

- A move into `blocked` sends `task.blocked`.
- A move into `completed` sets `completed_at` and sends `task.completed`. A reopen clears `completed_at`.
- A move into `archived` sets `archived_at`. A restore clears it.
- List and scan queries do not include `archived`. A fetch by ID still returns an archived task, so that you can restore it.

- `todo` → `completed` is permitted directly (decision 18), so "Mark done" works on a task that never started. It sends one `task.completed` event and no synthetic `in_progress` step. Thus, the cycle-time metrics stay correct.
- You cannot complete a `blocked` task directly. It must go back to `in_progress` or `todo` first.
- A move into `blocked` records the previous status in `status_before_blocked`, and the reason in `blocked_reason`. A move out of `blocked` clears the two fields. A check constraint keeps them in step with the status: `blocked_reason` has a value only when `status = 'blocked'`.

**Two kinds of block (decision 23).**

| `blocked_reason` | Set when | Removed by |
| --- | --- | --- |
| `manual` | A person moves the task to `blocked` through the API, CLI, frontend, or a notification action | Only a person |
| `dependency` | The system blocks the task because it has a dependency that is not resolved | The system, when the last dependency is resolved; or a person |

The system applies a dependency block in three conditions, and only to tasks in `todo`:

1. The decomposer makes a child that depends on a sibling. The server inserts the child as `blocked`, with `status_before_blocked = 'todo'`.
2. `LinkDependencies`, or a person, adds a dependency that is not resolved to a `todo` task. A person uses `POST /tasks/{id}/dependencies` (section 5.4). The link by a person uses the same service operation and the same quiet system block as the link by an agent.
3. A person restores an archived blocker, and a dependent is still `todo`.

The system never moves a task that is already `in_progress` back to `blocked`. The task keeps its status, and gets a system comment and a `task.dependency_added` or `task.dependency_reopened` notification. Thus, the assignee decides. This follows the same reason as the approved restore behaviour: the system must not override the status of work that a person started.

Dependency blocks from the system are quiet. They have the actor kind `system`, so they do not start the blocker agent. Their `task.blocked` event has `blockedReason: "dependency"`, and has no `bypassDigest`. Only manual blocks get the immediate routing: `bypassDigest`, a `priorityHint` of `high` or more (`critical` when the task is `p1_critical`), and the blocker agent. Without this rule, a decomposition of one task into five would send several urgent alerts at the same time.

**Dependency cycles.** Before the service inserts a `task_dependencies` row, it runs a recursive query from `depends_on_task_id` that follows its dependencies. If the query gets to `task_id`, the service refuses the insert. The service locks the tasks with `SELECT ... FOR UPDATE` in ID order. Thus, two concurrent inserts cannot each pass the check and together make a cycle.

**Dependency resolution (decision 17).** A dependency is resolved when the task that it points to is `completed` or `archived`. An archive is a status change, not a row delete, so the `task_dependencies` row stays.

```sql
-- Does this task still have an open blocker?
SELECT EXISTS (
    SELECT 1
    FROM task_dependencies td
    JOIN tasks t ON td.depends_on_task_id = t.id
    WHERE td.task_id = $1
      AND td.tenant_id = $2
      AND t.status NOT IN ('completed', 'archived')
);
```

```mermaid
sequenceDiagram
    autonumber
    participant S as TaskService
    participant DB as PostgreSQL

    Note over S,DB: inside the transaction that completes or archives task A
    S->>DB: SELECT dependents of A from task_dependencies
    loop each dependent B
        S->>DB: does B still have an open blocker?
        alt no open blockers
            alt B is blocked with reason dependency
                S->>DB: UPDATE B to status_before_blocked, clear both columns
                S->>DB: INSERT outbox task.unblocked for B, naming A and whether it was completed or archived
            else B is blocked with reason manual
                S->>DB: INSERT system comment on B: dependency resolved, task remains blocked manually
                S->>DB: INSERT outbox task.dependency_resolved for B
            else B is not blocked
                S->>DB: INSERT outbox task.dependency_resolved for B
            end
        end
    end
```

- The check and the status change run in the same transaction as the change to A, with the actor kind `system`. Thus, they never queue agent jobs.
- The system never unblocks a task that a person blocked manually. For example, a person can block a task because of a vendor outage. If an unrelated subtask then finishes, the task stays blocked, and gets a comment that tells that the dependency is done.
- A dependent that is `in_progress` (it started although it had the dependency) keeps its status, and gets `task.dependency_resolved`.
- **Unlink (M17).** A person removes a link with `DELETE /tasks/{id}/dependencies/{depends_on}`. If the task has a dependency block and no open dependency stays, the system moves the task back to its earlier status with `task.unblocked`. A manual block stays. An unlink of a link that does not exist changes nothing (D94).
- **Restore.** If a person restores A, its dependency rows are still there, so A counts as an open blocker again. Dependents that are still in `todo` get a dependency block. Dependents that are `in_progress` or `completed` keep their status. They get a system comment and a high-priority `task.dependency_reopened` notification, so that the assignee can decide if the blocker is important.

**Outbox row.**

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> processing : claimed by relay
    processing --> dispatched : 2xx
    processing --> pending : retryable failure, backoff
    processing --> pending : lease expired
    processing --> dead_letter : attempts exhausted or non-retryable 4xx
    dispatched --> [*] : deleted after 7 days
    dead_letter --> pending : manual replay
```

**Agent job.**

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> running : claimed
    running --> completed : only Tier 1 actions, all applied
    running --> awaiting_approval : Tier 2 proposal stored
    running --> pending : version conflict, retry with fresh context
    running --> failed : model or tool error, attempts exhausted
    awaiting_approval --> completed : approved and applied
    awaiting_approval --> dismissed : rejected
    awaiting_approval --> failed : stale_version at apply time
    completed --> [*]
    dismissed --> [*]
    failed --> [*]
```

### 4.4 Idempotency and dedup keys

| Case | Key format |
| --- | --- |
| State change | `taskify:{tenant_id}:{task_id}:{event_type}:v{version}` |
| Change with several recipients | The same, with `:{user_id}` at the end |
| Due soon | `taskify:{tenant_id}:{task_id}:due_soon_24h:{due_at as Unix seconds}` and `...:due_soon_1h:{...}` (G2) |
| Overdue | `taskify:{tenant_id}:{task_id}:overdue:{YYYY-MM-DD}` |
| Comment | `taskify:{tenant_id}:{task_id}:task.comment_added:{comment_id}`, and `:{user_id}` (D2) |
| Dependency notices (`task.dependency_added`, `_resolved`, `_reopened`) | `taskify:{tenant_id}:{task_id}:{event_type}:{blocker_id}:v{blocker_version}` (D17) |
| Approval request | `taskify:{tenant_id}:{task_id}:agent.approval_requested:{job_id}` |
| Escalation | `taskify:{tenant_id}:{task_id}:task.escalated:{job_id}:{user_id}`, always with the recipient (D30) |
| Morning brief | `taskify:{tenant_id}:{job_id}:digest.morning_brief` (D38) |
| Contact forward (one row for each person, used again for each change; D46) | `taskify:{tenant_id}:contact.update:{user_id}` |
| Agent job dedup | `{agent_type}:{task_id}:v{version}` for jobs from events; `decomposer:{task_id}:request:{uuid}` for each requested decomposition (D29); `{agent_type}:{task_id}:stale:{YYYY-MM-DD}` for stale scans; `digest:{tenant_id}:{user_id}:brief:{YYYY-MM-DD}` for morning briefs (D40); `learning:{tenant_id}:week:{YYYY-Www}` for the weekly learning job (D55) |
| Learning suggestion (the key of Taskify; AgentPulse takes no key for suggestions) | `taskify:{tenant_id}:{job_id}:learning.suggestion:{hash of event type and label}` |

A change to `due_at` clears `last_due_soon_notified_at`. The due-soon key includes the due time. Thus, a rescheduled task gets its reminders again (G2). The source documents do not cover this.

---

## 5. Low-level design

### 5.1 Package layout

```text
taskify/
├── contract/                        # R3: language-neutral definition, see 9.2
├── cmd/taskify/main.go              # wiring, graceful shutdown
├── cmd/devtoken/                    # prints a signed development JWT
├── cmd/mock-agentpulse/             # runs the mock AgentPulse for local use
├── cmd/taskctl/                     # R3: CLI, see 9.5
├── pkg/client/                      # R3: Go API client generated from the contract
├── sdk/python/                      # R3: Python client SDK, see 9.4
├── web/                             # R3: frontend, see 9.6; embed.go for optional embedding
├── tests/
│   ├── mockagentpulse/              # the mock AgentPulse: the agreed /v1/ contract, recorded and scriptable
│   ├── e2e/                         # end-to-end tests through the HTTP API
│   ├── bench/                       # benchmarks
│   └── conformance/                 # R3: black-box suite, see 9.3
├── internal/
│   ├── app/                         # wiring shared by the server and end-to-end tests
│   ├── config/config.go             # env parsing and validation
│   ├── domain/
│   │   ├── task.go                  # Task, state machine
│   │   ├── comment.go, dependency.go, subtask.go
│   │   ├── event.go                 # event types, recipients, payload and key builders
│   │   ├── tenant.go, user.go       # tenant and user ID rules (AP-04, AP-11)
│   │   ├── agentjob.go              # AgentJob, statuses, tiers (R2)
│   │   ├── approval.go, escalation.go, brief.go, learning.go   # agent events and reports (R2)
│   │   ├── contact.go               # a person's contact (AP-05)
│   │   └── errors.go
│   ├── repository/
│   │   ├── repository.go            # interfaces
│   │   ├── postgres/                # one file per repository
│   │   ├── memory/                  # in-memory fakes with the same interfaces
│   │   └── repotest/                # one conformance suite run against both
│   ├── service/
│   │   ├── task_service.go
│   │   ├── dependency_service.go, decompose.go, subtasks.go
│   │   ├── feedback_service.go
│   │   ├── workspace_service.go     # workspaces and default rules
│   │   ├── agent_job_service.go     # apply and dismiss (R2)
│   │   ├── contact_service.go       # PUT /me/contact (AP-05)
│   │   └── learning_service.go      # records and queues learning suggestions (M11)
│   ├── worker/
│   │   ├── outbox_relay.go
│   │   ├── deadline_scheduler.go    # reminders, stale scan, briefs, learning jobs
│   │   └── outbox_cleanup.go
│   ├── agentpulse/
│   │   ├── client.go                # typed calls
│   │   └── breaker.go               # circuit breaker
│   ├── agent/                       # R2
│   │   ├── runtime.go               # job claim loop, reasoning loop, optional agent hooks
│   │   ├── agent.go                 # Agent interface
│   │   ├── llm/                     # client.go, mock.go
│   │   ├── tools/                   # registry.go, schema.go, and one file per tool
│   │   ├── triage.go
│   │   ├── decomposer.go
│   │   ├── blocker.go
│   │   ├── digest.go
│   │   └── learning.go
│   ├── api/
│   │   ├── router.go
│   │   ├── middleware.go, auth.go
│   │   ├── task_handler.go
│   │   ├── webhook_handler.go
│   │   ├── admin_handler.go
│   │   ├── agent_job_handler.go     # R2, with GET /me/brief
│   │   └── contact_handler.go       # GET and PUT /me/contact
│   └── observability/               # metrics.go, tracing.go
├── migrations/
│   ├── 000001_init_tasks.{up,down}.sql
│   ├── 000002_outbox.{up,down}.sql
│   ├── 000003_integrations.{up,down}.sql
│   ├── 000004_agent_schema.{up,down}.sql
│   ├── 000005_agent_job_retry.{up,down}.sql
│   ├── 000006_digest.{up,down}.sql
│   ├── 000007_agentpulse_v1.{up,down}.sql
│   └── 000008_learning.{up,down}.sql
├── docker-compose.yml
└── Makefile
```

Dependency direction: `api` → `service` → `domain` and the repository interfaces. `worker` and `agent` → `service`, the repository interfaces, and the adapters. `domain` imports nothing from the project.

### 5.2 Domain and service class diagram

```mermaid
classDiagram
    class Task {
        +UUID ID
        +string TenantID
        +string WorkspaceID
        +string Title
        +string Description
        +Status Status
        +Priority Priority
        +string CreatorID
        +string AssigneeID
        +[]string Labels
        +map Metadata
        +Time DueAt
        +int Version
        +UUID ParentID
        +[]UUID DependsOn
        +Time ArchivedAt
        +int EstimatedMinutes
        +Apply(patch, actor) []Event
        +TransitionTo(status, actor) []Event
        +CanTransition(to) bool
    }
    class Comment {
        +UUID ID
        +UUID TaskID
        +string AuthorID
        +string Body
        +[]string Mentions
        +ExtractMentions(body) []string
    }
    class Event {
        +string Type
        +string TenantID
        +UUID TaskID
        +string ActorID
        +ActorKind ActorKind
        +int Version
        +map Payload
        +IdempotencyKey(recipient) string
        +Recipients(task) []string
    }
    class OutboxEntry {
        +UUID ID
        +UUID AggregateID
        +string EventType
        +string IdempotencyKey
        +json Payload
        +json TraceContext
        +OutboxStatus Status
        +int Attempts
        +Time NextAttemptAt
    }
    class TaskRepository {
        <<interface>>
        +Create(tx, task) error
        +Get(ctx, tenantID, id) Task
        +GetForUpdate(tx, tenantID, id) Task
        +Update(tx, task, expectedVersion) error
        +List(ctx, filter, cursor, limit) []Task
        +ClaimDueSoon(tx, now, limit) []Task
        +ClaimOverdue(tx, now, limit) []Task
    }
    class OutboxRepository {
        <<interface>>
        +Insert(tx, entries) error
        +ClaimBatch(ctx, limit) []OutboxEntry
        +MarkDispatched(ctx, id) error
        +MarkRetry(ctx, id, nextAttempt, err) error
        +MarkDeadLetter(ctx, id, err) error
        +ReleaseExpiredLeases(ctx, olderThan) int
        +DeleteDispatchedBefore(ctx, cutoff, limit) int
    }
    class TxManager {
        <<interface>>
        +WithTx(ctx, fn) error
    }
    class TaskService {
        +CreateTask(ctx, cmd) Task
        +UpdateTask(ctx, cmd) Task
        +CompleteTask(ctx, cmd) Task
        +ArchiveTask(ctx, cmd) error
        +AddComment(ctx, cmd) Comment
        +GetTask(ctx, tenantID, id) Task
        +ListTasks(ctx, filter) Page
    }
    class Notifier {
        <<interface>>
        +Notify(ctx, req) error
        +RecordFeedback(ctx, fb) error
        +CreateRule(ctx, rule) error
        +ListLearningSuggestions(ctx, tenantID) []Suggestion
        +ReviewLearningSuggestion(ctx, id, decision) error
    }
    class OutboxRelay {
        -int workers
        -int batchSize
        -chan wake
        +Run(ctx) error
        +Wake()
    }
    class DeadlineScheduler {
        -Duration interval
        +Run(ctx) error
    }

    Task "1" o-- "*" Comment
    Task ..> Event : emits
    Event ..> OutboxEntry : serialised as
    TaskService --> TxManager
    TaskService --> TaskRepository
    TaskService --> OutboxRepository
    OutboxRelay --> OutboxRepository
    OutboxRelay --> Notifier
    DeadlineScheduler --> TaskRepository
    DeadlineScheduler --> OutboxRepository
```

### 5.3 Agent runtime class diagram

```mermaid
classDiagram
    class Agent {
        <<interface>>
        +Type() string
        +AllowedTools() []string
        +BuildContext(ctx, job) Messages
    }
    class Reporter {
        <<interface>>
        +Gather(ctx, job) Report
    }
    class Finisher {
        <<interface>>
        +FinishEvents(ctx, job, now) []Event
    }
    class TriageAgent
    class DecomposerAgent
    class BlockerRemediationAgent
    class DigestAgent
    class LearningAgent
    class Runtime {
        -map agents
        -int workers
        -int maxTurns
        +Run(ctx) error
        -execute(ctx, job) error
    }
    class LLMClient {
        <<interface>>
        +Complete(ctx, req) Response
    }
    class OpenAICompatClient {
        -string baseURL
        -string model
        -Duration timeout
        +Complete(ctx, req) Response
    }
    class MockLLM {
        +Script []Response
        +Complete(ctx, req) Response
    }
    class Tool {
        <<interface>>
        +Name() string
        +Description() string
        +Parameters() json
        +Tier(args) SafetyTier
        +Execute(ctx, scope, args) any
    }
    class ToolRegistry {
        -map tools
        +Register(tool)
        +Schemas(names) []ToolSchema
        +Dispatch(ctx, scope, call) Result
    }
    class Scope {
        +string TenantID
        +UUID TaskID
        +UUID JobID
        +int BaseVersion
    }
    class AgentJob {
        +UUID ID
        +string TenantID
        +UUID TaskID
        +string AgentType
        +JobStatus Status
        +json InputContext
        +json ProposedActions
        +json ExecutionResult
        +int BaseTaskVersion
    }
    class AgentJobService {
        +Enqueue(tx, job) error
        +Apply(ctx, jobID, decidedBy) error
        +Dismiss(ctx, jobID, decidedBy) error
    }

    Agent <|.. TriageAgent
    Agent <|.. DecomposerAgent
    Agent <|.. BlockerRemediationAgent
    Agent <|.. DigestAgent
    Agent <|.. LearningAgent
    Agent <|-- Reporter
    Reporter <|.. DigestAgent
    Reporter <|.. LearningAgent
    Finisher <|.. BlockerRemediationAgent
    LLMClient <|.. OpenAICompatClient
    LLMClient <|.. MockLLM
    Runtime --> Agent
    Runtime --> LLMClient
    Runtime --> ToolRegistry
    Runtime --> AgentJob
    ToolRegistry o-- Tool
    ToolRegistry ..> Scope
    AgentJobService --> AgentJob
```

A `Reporter` is an agent whose model writes a report from facts that Go code collects (the morning brief, the learning review). The runtime calls `Gather` in place of `BuildContext`. A nil report or a `Skip` error completes the job as skipped, and the runtime does not call the model. The `Deliver` method of the report changes the text of the model into the stored report and its notifications. The runtime writes them in the transaction that completes the job.

A `Finisher` sends its own notifications when a run ends successfully. `FinishEvents` runs in the transaction that saves the job. Thus, its events exist only for a run that completed. The model has no control of what is sent, or to whom. The blocker uses it for `task.escalated`.

The runtime makes `Scope` from the job row, never from model output. If a tool gets a `task_id` argument outside the tenant of the scope, or outside the task of the job and its children, the tool returns an error.

### 5.4 REST API

All routes are under `/api/v1`, except the operations routes. The old `/tasks` routes without the prefix are aliases of the task endpoints. [contract/openapi.yaml](../contract/openapi.yaml) is the authority for each path, parameter, and response. This table is a summary. Rows marked "Later" are planned, and are not in the contract yet.

| Method and path | Purpose | Events or effects | Release |
| --- | --- | --- | --- |
| `POST /tasks` | Create a task | `task.created`, `task.assigned` | R1 |
| `GET /tasks` | List, newest update first, with filters and cursor: `assignee_id`, `status`, `priority`, `id_prefix` (a prefix of the canonical ID, for short IDs), `limit`, `cursor` | none | R1; `id_prefix` M12 |
| `GET /tasks/{id}` | A task with its watchers and recent comments | none | R1 |
| `PUT /tasks/{id}`, `PATCH /tasks/{id}` | Update. Requires `If-Match` or `version` | `task.updated`, `task.assigned`, `task.priority_escalated`, `task.blocked` | R1 |
| `POST /tasks/{id}/complete` | Complete | `task.completed`; `acted` feedback if the request gives a notification ID | R1 |
| `DELETE /tasks/{id}` | Soft archive: sets `status = 'archived'`, `archived_at`, `updated_at` | none | R1 |
| `DELETE /tasks/{id}?permanent=true` | Permanent delete for data-scrubbing requests (admin only). Answers `204` | Removes the task and its dependent rows | R1 |
| `POST /tasks/{id}/comments` | Add a comment, extract mentions, find `/decompose` | `task.comment_added` | R1 |
| `POST /tasks/{id}/feedback` | Send `acted`, `dismissed`, `snoozed`, `muted` | AgentPulse `/feedback` | R1 |
| `POST /webhooks/agentpulse` | Signed callbacks from AgentPulse | Task change and feedback | R1 |
| `POST /workspaces/{id}/bootstrap-rules` | Register the default rules | AgentPulse `/rules` | R1 |
| `GET /admin/learning/suggestions` | List the learning suggestions of AgentPulse (admin), in snake_case as the rest of the API (D59) | proxy | R1 |
| `POST /admin/learning/suggestions/{id}/decision` | Approve or reject (admin) | proxy | R1 |
| `POST /tasks/{id}/decompose` | Queue a decomposition. Returns `202` with the job ID | `agent_jobs` row | R2 |
| `GET /agent-jobs/{id}` | Job status, proposal, result. Visibility by kind: all members of the tenant see a job on a task. Only its person and admins see a morning brief. Only admins see a tenant-wide job (the learning run). All other requests get `404` (D61) | none | R2 |
| `POST /agent-jobs/{id}/apply` | Approve a Tier 2 proposal | Applies the changes, sends events | R2 |
| `POST /agent-jobs/{id}/dismiss` | Reject a Tier 2 proposal | none | R2 |
| `GET /agent-jobs` | List the jobs that the caller can see, newest first. Filters: `status`, `task_id`, `agent_type`, `limit`, `cursor`. The list does not include the jobs that the caller cannot see. The approvals inbox uses it. | none | R3 (M12) |
| `GET /tasks/{id}/subtasks` | The children of a task, with their dependency links | none | R3 (M12) |
| `GET /tasks/{id}/dependencies` | The tasks that this task waits on, and the tasks that wait on it (D97) | none | R3 (M17) |
| `POST /tasks/{id}/dependencies` | Make the task wait on `depends_on`. Requires `If-Match` or `version`. A cycle gets `409` `dependency_cycle`, a self-link gets `422`, a task in another tenant gets `404`. Edit access on the waiting task, read access on the other task (decision 43) | A quiet `task.blocked` for a `todo` task, or `task.dependency_added` (section 4.3) | R3 (M17) |
| `DELETE /tasks/{id}/dependencies/{depends_on}` | Remove the link. Requires `If-Match` | `task.unblocked` when the last dependency block goes | R3 (M17) |
| `POST /tasks/{id}/restore` | Restore an archived task to `todo` | none | R1 |
| `POST /workspaces` | Create a workspace (admin). You can create tasks only in a workspace that exists. | Registers the default AgentPulse rules | R1 |
| `GET /workspaces/{id}/settings`, `PATCH /workspaces/{id}/settings` | Read and change the workspace settings, including `agent_settings` (admin) | none | R1; agent fields from R2 |
| `GET /tasks/{id}/agent-runs` | The agent activity for a task, oldest first, from `agent_jobs` and `agent_run_history` | none | R3 (M12) |
| `GET /admin/agent-jobs/{id}/runs` | One job of the tenant, with its run history and tokens (admin; a job of a different tenant gets `404`) | admin | R3 (M14-11) |
| `GET /admin/outbox` | List the outbox rows of the tenant, newest first (admin). Filters: `status` (for example `dead_letter`), `limit`, `cursor`. Dispatched rows stay for 7 days. | none | R3 (M12) |
| `POST /admin/outbox/{id}/replay` | Return a dead-letter row to `pending` (admin) | The relay tries the row again | R3 (M12) |
| `GET /notifications/in-app` | The in-app feed of the current user, from AgentPulse through a proxy, with task data and read state added. `503` with `Retry-After` when AgentPulse cannot answer | none | R3 (M14-06) |
| `POST /notifications/{id}/ack` | Act on, snooze, or dismiss a notification | A local ack, and a `feedback.forward` outbox row for AgentPulse `/feedback` | R3 (M14-06) |
| `GET /me` | The current user, tenant, and role | none | R3 (M12) |
| `GET /me/brief` | The newest morning brief of the caller. `404` when there is none | none | R2 (M10) |
| `GET /me/contact`, `PUT /me/contact` | The contact of the caller for AgentPulse: `email`, `slack_user_id`, `phone` (section 5.5) | `contact.update` outbox row | R2 (AP-05) |
| `GET /events` | Server-Sent Events stream for the tenant of the caller (section 9.6). The token goes in the `Authorization` header only. One stream for each session (D91) | none | R3 (M17) |
| `GET /healthz`, `GET /readyz`, `GET /metrics` | Operations (not under `/api/v1`) | none | R1 |

Reads and writes of one task return an `ETag`. The task list returns a weak `ETag`, calculated from a count and the latest `updated_at` (and, for a delta, the number of tasks archived since). It answers `304` to a matching `If-None-Match`. It accepts `updated_since`, which also lists the IDs archived since that time (M14-02). The agent job list and the outbox list use a hash of the body as the tag.

The R3 rows exist because the CLI and the frontend must list items that R1 and R2 show only one at a time. M12 built the list endpoints and `GET /me`. The notification feed is M14-06.

**Permanent delete.** One transaction, in this order:

1. Take the brief lock of the tenant exclusively (D48). Then lock the task.
2. Delete the `agent_jobs` rows of the task (their run history cascades).
3. Delete each `notification_outbox` row with that `aggregate_id`, in all statuses. The outbox has no foreign key to `tasks`, and its `payload` holds the task title.
4. Delete the morning briefs that name the task (AP-08, D48). These are the digest jobs whose stored report lists the task in its top items, pending approvals, or unblocked tasks. Delete their run history and all their outbox rows, in all statuses.
5. Delete the task. Foreign keys cascade to `task_dependencies`, `task_watchers`, and `task_comments`.
6. If no task row was deleted, return `ErrNotFound` and roll back.

Notes:

- The removal of `pending` and `processing` rows stops the relay from sending a notification about a task that does not exist. A relay worker that claimed a row a moment before the delete can still send it one time. Its later status update then matches no row. Treat this as success, not as an error.
- The dependents of the deleted task lose that dependency row through the cascade. The unblock check from section 4.3 runs for them after the task row is deleted, in the same transaction, as if the task was resolved (D18).
- The briefs that name the task are deleted with it, including their sent outbox rows. Thus, no copy of the title stays in Taskify. A brief scan later on the same day can write a second brief without the task (D48, D53).
- AgentPulse can still hold delivered notifications that contain the title. After the delete, Taskify can write a `taskify.task_scrubbed` event with only the task ID, so that AgentPulse can mask its copy. This is optional. It needs a way for AgentPulse to act on it, which is not confirmed (M0).

Error mapping:

| Domain error | HTTP status |
| --- | --- |
| `ErrValidation`, `ErrInvalidStateTransition` | 400 or 422 |
| Missing or invalid credentials, bad webhook signature | 401 |
| `ErrNotFound` (including a task in a different tenant) | 404 |
| `ErrVersionConflict` | 409 |
| Rate limit | 429 |

### 5.5 AgentPulse contract used by Taskify

This is the `/v1/` API that AgentPulse builds in its milestone 40 (slices 40a to 40d), as agreed with AgentPulse on 2026-11-22 ([blockers.md](blockers.md), "Agreed with AgentPulse"). The Taskify client is `internal/agentpulse`. The mock in `tests/mockagentpulse` serves the same paths, and enforces the validation of AgentPulse. Each change to the contract changes the mock in the same commit. Task M0-07 runs the client and webhook tests against a real AgentPulse when these endpoints ship.

**Transport.** Each call sends `Authorization: Bearer <AGENTPULSE_API_KEY>` (AgentPulse also accepts `X-API-Key`). JSON fields are camelCase. The health probe is `GET /healthz`.

**Tenant IDs** must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. The comparison is case-sensitive, nothing trims them, and `default` is refused. Taskify applies the same rule to each identity that it accepts (the JWT `tenant_id` claim, the development headers, `cmd/devtoken`) and in domain validation. Thus, Taskify cannot have a tenant that AgentPulse would refuse.

**User IDs** have 1 to 128 printable ASCII characters, from space to tilde, because they are in idempotency keys (AP-11). Taskify applies the rule to these values: the JWT subject and the development headers (after trimming), `cmd/devtoken`, the creator, assignee, and watchers of a task, the author of a comment, the owner of a contact, and the `userId` of a webhook callback.

**Tenant scoping.** Each call that names an object by ID (a rule, a learning suggestion, a notification) has `tenantId`. Without it, AgentPulse answers `400`. For an object of a different tenant, it answers `404`, the same as for an unknown ID (AP-12).

| Taskify call | AgentPulse endpoint | Body or query |
| --- | --- | --- |
| `Notify` (outbox relay) | `POST /v1/notify` | The fields below |
| `PutContact` (outbox relay) | `PUT /v1/tenants/{t}/users/{u}/contact` | `{email, slackUserId, phone}` |
| `RecordFeedback` | `POST /v1/feedback` | `{notificationId?, tenantId, userId, signal, snoozeDuration?, taskId?}`. `signal` is `acted`, `dismissed`, `snoozed`, or `muted`. The request must have one or both of `notificationId` and `taskId`. Taskify always sends the task, and does not send `notificationId` when it has none. Without a notification, AgentPulse counts the signal under the latest notification of the user about the task (AP-12). If AgentPulse does not hold the `notificationId` for the tenant, the answer is `404`. |
| `CreateRule` | `POST /v1/rules` | `{tenantId, name, attentionClass?, matchAny: [{eventTypes?, payloadMatch?}], channels, bypassDigest?}`. The answer is `201 {"id"}` |
| `ListRules` | `GET /v1/rules?tenantId=` | `{"rules": [...]}` |
| `ListLearningSuggestions` | `GET /v1/learning/suggestions?tenantId=` | `{"suggestions": [{id, status, suggestion}]}` |
| `SubmitLearningSuggestion` (M11, outbox relay) | `POST /v1/learning/suggestions` | `tenantId`, `ruleId` or `eventPattern` (`{eventType, label}`, with `label` null for no label), `currentAdjustment`, `proposedAdjustment` (in ±20, the heuristic score shift of AgentPulse for that scope), `signalCount` (5 or more signals from 2 or more users), `rationale`. AgentPulse stores it as `PENDING_APPROVAL`. Nothing changes until an admin decides. Taskify sends it from a `learning.suggestion` outbox row (D57). |
| `LearningSuggestions` (M11) | `GET /v1/learning/suggestions?tenantId=` | The same list, decoded, for the learning agent: the pending suggestions, and the latest approved adjustment for each pattern |
| `ReviewLearningSuggestion` | `POST /v1/learning/suggestions/{id}/decision` | `{tenantId, decision: approve or reject, decidedBy}`. `404` for a suggestion of a different tenant (AP-12). `409` if the suggestion already has a decision |
| `FeedbackAnalytics` (M11) | `GET /v1/analytics/feedback?tenantId=&since=` | `{since, groups: [{eventType, label, delivered, acted, dismissed, muted, snoozed, distinctUsers}]}`. One group for each event type and payload label, with `label` null for notifications without a label (R7, G16) |
| `InAppFeed` (M14-06) | `GET /v1/tenants/{t}/users/{u}/in-app-feed?limit=&cursor=` | `{"notifications": [...], "nextCursor"}`, newest first. Taskify keeps the read state |
| Inbound | `POST /api/v1/webhooks/agentpulse` | See "Callbacks" below |

`/v1/notify` fields:

| Field | Type | Notes |
| --- | --- | --- |
| `idempotencyKey` | string, required | 320 printable ASCII characters or fewer, stored as sent, unique for each tenant. A repeat gets `200 {"id", "duplicate": true}`. |
| `tenantId` | string, required | |
| `userId` | string, required | The recipient. AgentPulse uses `(tenantId, userId)` as the key for the budget and the preferences. |
| `source` | string | `taskify` |
| `eventType` | string, required | |
| `title`, `body` | string, required | |
| `channels` | string array | `slack`, `email`, `in_app`, `webhook`. `digest` alone delivers only in the digest of the user |
| `priorityHint` | string | `critical`, `high`, `medium`, `low`. Only an input to rules. Mapping: `p1_critical` → `critical`, `p2_high` → `high`, `p3_medium` → `medium`, `p4_low` → `low`. |
| `payload` | object | Free-form, and rules can match it. It also holds the reserved keys below |

Reserved `payload` keys:

| Key | Effect |
| --- | --- |
| `bypassDigest: true` | Keeps the item out of the digest. The budget and quiet hours still apply, and it never makes an item critical. Taskify sets it for `p1_critical` tasks, manual blocks, and `task.escalated`. |
| `digestSummary` | The line of the digest for this item. A held assignment shows `Assigned to you: {title}. Deferred to avoid context switching`. A morning brief has its text. |
| `actionUrls` | Action buttons, from the fixed set below |
| `actionLabels` | Optional button text for each action key |

All payload keys are camelCase. `bypass_digest` is an old spelling. The serializer always writes `bypassDigest`. Before a send, the client changes an old `bypass_digest` to the new spelling.

**Actions.** The `actionUrls` keys are fixed. From 40b, AgentPulse refuses an unknown key, or a key without the ID that its callback needs, with `400`. AgentPulse makes its own signed link for each key except `view`, which it uses as sent. A click opens a confirmation page. The action runs when the person pushes the button. Each link works one time, and expires after 7 days. Without the `ACTIONS_PUBLIC_BASE_URL` of AgentPulse, messages have only the view link.

| `actionUrls` key | Callback `action` | ID read from the payload | Default button text | Taskify sends it on |
| --- | --- | --- | --- | --- |
| `complete` | `complete` | `taskId` | Mark done | Task notifications while the task is open (D42) |
| `snooze_2h` | `snooze`, with `duration: "2h"` | `taskId` | Snooze 2h | Task notifications while the task is open |
| `approve` | `approve` | `jobId` | Approve | `agent.approval_requested` |
| `reject` | `reject` | `jobId` | Reject | `agent.approval_requested` |
| `unblock` | `unblock` | `taskId` | Unblock and set In Progress | `task.escalated` while the task is blocked |
| `view` | none, a plain link | | View | With `APP_BASE_URL`: each notification about a task, to `{APP_BASE_URL}/tasks/{id}`, and `digest.morning_brief`, to `{APP_BASE_URL}/brief`. Without it: no notification, because an API URL needs a bearer token, and a click cannot send one (AP-10, D50) |

**Rules.** AgentPulse supports `matchAny` directly: a rule applies when one or more entries match. A rule can set `attentionClass` (`critical`, `standard`, `background`). A critical rule needs a real condition (event types or payload values) in each entry. AgentPulse runs its own locked critical rules first, then the rules of the tenant, then the default of `standard`. Each workspace gets three default rules, in the scope of `payload.workspaceId`:

- `critical-or-blocked`: critical, with `bypassDigest`. It matches `priority: p1_critical`, `status: blocked` with `blockedReason: manual`, or `eventTypes: ["task.escalated"]`.
- `assignments-and-mentions`.
- `low-priority-digest`.

**Contacts.** A person sets their own contact with `PUT /api/v1/me/contact` (`email`, `slack_user_id`, `phone`). A field that is not sent stays the same, and `null` clears it. The person reads the contact with `GET /api/v1/me/contact`. Taskify stores the latest contact for each tenant and user (`user_contacts`). It sends the contact through the outbox to `PUT /v1/tenants/{t}/users/{u}/contact`, always with all three fields.

AgentPulse treats the PUT as a full replacement. A `null` or missing field is cleared. AgentPulse deletes a contact that has all three fields empty. The same body again changes nothing. A user with no contact gets only in-app and digest delivery.

The formats are those of AgentPulse, and Taskify applies them in the same way (AP-12):

- `email`: a plain address of 254 characters or fewer, with no display name.
- `slack_user_id`: `^[UW][A-Z0-9]+$`, 32 characters or fewer.
- `phone`: `^\+[1-9][0-9]{1,14}$`.

If one field is bad, AgentPulse refuses the PUT with a `400` that names the field, and the relay moves the row to dead letter.

AgentPulse applies PUTs in the order that they arrive, and keeps no version. Thus, each person has one outbox row, which Taskify uses again for each change (D46):

- A change writes the payload again.
- The relay never sends two contacts of one person at the same time.
- If a send finishes after a newer change arrived, the relay returns the row to pending, and does not mark it dispatched. Thus, the relay sends the newer contact next.

**Callbacks.** When a person clicks an action, the delivery queue of AgentPulse calls Taskify:

- `POST {taskifyBaseUrl}/api/v1/webhooks/agentpulse`. This URL must be https, and must be on the allow-list of AgentPulse.
- Headers `X-AgentPulse-Timestamp` (Unix seconds) and `X-AgentPulse-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">`, with `AGENTPULSE_WEBHOOK_SECRET` as the key. Taskify refuses timestamps that are more than 5 minutes from now.
- Body `{action, tenantId, userId, taskId (complete, snooze, unblock), jobId (approve, reject), notificationId, duration (snooze), callbackId}`.
- `callbackId` is `cb-` and 32 hex digits. It is the same on each retry of one click, but the timestamp and signature change. A callback is a duplicate when Taskify saw its `(tenantId, callbackId)` before. Without a `callbackId`, Taskify recognises a replay that is identical byte for byte by its signature (D10). Taskify answers `200 {"status": "applied"}` or `{"status": "duplicate"}`, and sends the matching feedback signal one time.

**Slack.** For now, there is one Slack workspace for each AgentPulse deployment. A later AgentPulse milestone adds one workspace for each tenant.

### 5.6 Event taxonomy

| Event | Raised when | Recipients | Agent triggered |
| --- | --- | --- | --- |
| `task.created` | A task is created with an assignee who is not the creator | Assignee | Triage |
| `task.assigned` | `assignee_id` changes | New assignee | Digest gatekeeper |
| `task.updated` | The title, description, or due date changes | Assignee, watchers | Triage, if a person made the change |
| `task.priority_escalated` | The priority goes up | Assignee, watchers | none |
| `task.blocked` | The status becomes `blocked`. The payload has `blockedReason`. | Assignee, watchers | Blocker, for manual blocks only |
| `task.dependency_resolved` (R2, new) | A dependency is resolved, but the system did not unblock the task (it was blocked manually, or it already started) | Assignee | none |
| `task.dependency_added` (R2, new) | A dependency that is not resolved was added to a task that is already `in_progress`, so its status did not change | Assignee | none |
| `task.dependency_reopened` (R2, new) | A resolved dependency became open again (the blocker was restored or reopened), for a task that already started or completed. Sent with `priorityHint: high`. | Assignee | none |
| `task.due_soon` | Scheduler: 24 h and 1 h before `due_at` | Assignee | none |
| `task.overdue` | Scheduler: past `due_at`, and not completed or archived | Assignee | none |
| `task.completed` | The status becomes `completed` | Creator, watchers | Dependency release |
| `task.comment_added` | A comment is added | Assignee, watchers, mentioned users with `isMentioned: true` | Decomposer, on `/decompose` |
| `task.unblocked` (R2, new) | A task blocked by a dependency went back to its earlier status, because all its dependencies are completed or archived | Assignee | none |
| `agent.approval_requested` (R2, new) | An agent job goes into `awaiting_approval` | Assignee, or the creator when there is no assignee | none |
| `task.escalated` (R2, new) | The blocker agent finished its examination of a stale blocked task, and found open blocking tasks. One event for each different owner of those tasks, with the blockers of that owner in `payload.blockingTasks`. With no open blocker, the agent only writes a draft comment, and sends nothing (D30, D31). | The owner (assignee, or creator when there is no assignee) of each open blocking task. Never the persons of the examined task | none |
| `digest.morning_brief` (R2, new) | The digest agent wrote the morning brief of a person (one for each person each day, 08:00 UTC by default) | The person of the brief | none |

The triage agent runs on each created task. This includes tasks where the creator and the assignee are the same person, and no notification is sent. The task change starts the agent, not the outbox row.

The actor is not a recipient: nobody gets a notification about their own action.

**Loop prevention.** Each event has `ActorKind` (`user`, `agent`, `system`). Changes by agents still make notifications, but never queue agent jobs.

### 5.7 Tools and safety tiers

| Tool | Used by | Arguments | Tier |
| --- | --- | --- | --- |
| `UpdateTaskAttributes` | Triage | `task_id`, `labels`, `description`, `estimated_minutes`, `priority`, `reasoning` | Tier 1, but Tier 2 when `priority` is set |
| `LinkDependencies` | Triage, Blocker | `task_id`, `depends_on_task_ids` | Tier 1 |
| `CreateSubtaskDAG` | Decomposer | `parent_task_id`, `subtasks[]` with `title`, `description`, `depends_on` | Tier 1 (a user asked for it explicitly) |
| `DraftResolutionComment` | Blocker | `task_id`, `body`, `reasoning` | Tier 1 |
| `ReassignTask` | Blocker | `task_id`, `assignee_id`, `reasoning` | Tier 2 |
| `ShiftDueDate` | Blocker | `task_id`, `due_at`, `reasoning` | Tier 2 |
| `ArchiveTask` | none by default | `task_id`, `reasoning` | Tier 2 |
| `ProposeNotificationRule` | Learning | `pattern_id`, `proposed_adjustment` (-20 to 20), `rationale`. The scope and the evidence come from Go code | Tier 2, decided by an admin at AgentPulse. The call itself runs at Tier 1, also under `require_hitl_for_all`. It only submits the suggestion. AgentPulse keeps the suggestion as `PENDING_APPROVAL` until an admin decides through `/admin/learning/suggestions` (D54) |

The digest agent gets no tools. Go code collects the facts, and the model only writes the text of the brief (D38). The learning agent gets `ProposeNotificationRule`, and no other tool.

[agentic.md](archive/agentic.md) does not agree with itself about due dates. Its section 1 requires approval only for shifts of more than 24 hours. Its section 4.C requires approval for each postponement. This document uses the stricter rule.

**Workspace agent controls (decision 10).** `workspaces.agent_settings`:

```json
{
  "agents_enabled": true,
  "disabled_agents": ["decomposer"],
  "require_hitl_for_all": true,
  "max_subtasks_per_decomposition": 5
}
```

| Setting | Where the server examines it | Effect |
| --- | --- | --- |
| `agents_enabled` | When the job is queued, in the task transaction | When false, no `agent_jobs` row is written. A skipped-job counter increases. |
| `disabled_agents` | When the job is queued | The server does not write jobs for the listed agent types. An explicit `POST /tasks/{id}/decompose` for a disabled agent returns an error, not `202`. |
| `require_hitl_for_all` | In the tool registry | Each tool call is Tier 2, including calls that a user asked for explicitly. The exception is `ProposeNotificationRule`, because its call only submits a suggestion that already waits for an admin (D54). |
| `max_subtasks_per_decomposition` | In `CreateSubtaskDAG` | The tool refuses a larger proposal, and asks the model one time to make it smaller. |

The defaults for a new workspace (decision 19) are `agents_enabled: false`, `disabled_agents: []`, `require_hitl_for_all: true`, `max_subtasks_per_decomposition: 5`. Agents are opt-in. Thus, no tenant gets model costs or agent notifications unless an admin selects them. Note the second default: after an admin turns agents on, each agent action still waits for approval, including a new label. This continues until the admin also turns `require_hitl_for_all` off. The runtime examines the settings again when it claims a job. Thus, a job queued before agents were turned off does not run.

Each Tier 1 run adds an entry to `tasks.agent_metadata`:

```json
{
  "runs": [
    {
      "job_id": "…",
      "agent": "triage",
      "at": "2026-11-11T09:30:00Z",
      "changes": {"labels": ["bug", "backend"], "estimated_minutes": 90},
      "reasoning": "Title mentions a crash in checkout on staging."
    }
  ],
  "priority_recommendation": {"value": "p1_critical", "job_id": "…"}
}
```

Reasoning loop limits: a timeout of 30 seconds for each model call; retry with exponential backoff on 429 and 503; one repair turn for malformed output; a fixed maximum number of turns for each job; a fixed maximum number of subtasks for each decomposition.

### 5.8 Configuration

`internal/config` reads the configuration one time at start-up. It does not start if a required value is missing or out of range.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listen port |
| `DATABASE_URL` | required | PostgreSQL connection string |
| `PUBLIC_BASE_URL` | required | The base for the API links in `actionUrls` in notifications |
| `APP_BASE_URL` | none | The address of the web app. When it is set, each notification about a task has `actionUrls.view` `{APP_BASE_URL}/tasks/{id}`, and the morning brief has `{APP_BASE_URL}/brief`. When it is not set, no notification has a view link (AP-10, D50) |
| `AGENTPULSE_BASE_URL` | required | AgentPulse API |
| `AGENTPULSE_API_KEY` | required | Outbound authentication |
| `AGENTPULSE_WEBHOOK_SECRET` | required | HMAC key for inbound webhooks |
| `OUTBOX_WORKERS` | `8` | Relay concurrency |
| `OUTBOX_BATCH_SIZE` | `100` | Rows for each claim |
| `OUTBOX_POLL_INTERVAL` | `200ms` | Relay ticker |
| `OUTBOX_MAX_ATTEMPTS` | `10` | Attempts before dead letter |
| `OUTBOX_LEASE` | `60s` | The time that a claimed row can stay in `processing` before the lease reaper returns it to `pending` (D5) |
| `OUTBOX_RETRY_MAX_DELAY` | `60s` | The maximum full-jitter backoff between sends of a row. Lower for a conformance target (M12-06) |
| `SCHEDULER_INTERVAL` | `1m` | Deadline scan period. The scan also queues the morning briefs and the learning jobs. |
| `ENV` | `production` | `development` turns on the header identity fallback |
| `JWT_ALGORITHM` | `HS256` | `HS256` or `RS256` |
| `JWT_SECRET` or `JWT_PUBLIC_KEY` | required in production (`JWT_SECRET` for HS256, `JWT_PUBLIC_KEY` for RS256) | Token verification key |
| `TRUSTED_GATEWAY_CIDRS` | empty | IP ranges that can send `X-Tenant-ID` and `X-User-ID` |
| `RATE_LIMIT_RPS` | `20` | Requests per second for each tenant and user, in memory, for each replica |
| `RATE_LIMIT_BURST` | `40` | Token bucket size |
| `CORS_ALLOWED_ORIGINS` | empty | Frontend origins, when the frontend has a separate deployment (M14-02). Comma-separated `scheme://host[:port]`, with no `*` |
| `SERVE_EMBEDDED_SPA` | `false` | Serve the frontend that is compiled into the binary at `/` (M14-12). Needs a binary built with `-tags webembed` (`make build-embedded`). If not, the server does not start. Client-side routes fall back to `index.html`. Paths under `/api/` never fall back |
| `AGENTS_ENABLED` | `false` | Process-level switch for the agent runtime. The control for each workspace is in `agent_settings`. |
| `AGENT_WORKERS` | `4` | Agent job concurrency |
| `AGENT_MAX_TURNS` | `6` | Model turns for each run |
| `AGENT_MAX_ATTEMPTS` | `3` | Failed runs before a job fails |
| `DIGEST_LOAD_THRESHOLD` | `3` | The number of in-progress critical tasks that makes an assignee overloaded. Then a non-critical assignment to that assignee waits for the digest (D36) |
| `DIGEST_BRIEF_HOUR_UTC` | `8` | The hour of the day, UTC, from which the scheduler queues morning briefs. There is no time zone for each user (D40) |
| `LLM_BASE_URL` | none | OpenAI-compatible endpoint. Required when `AGENTS_ENABLED=true`. |
| `LLM_API_KEY` | none | Empty for a local Ollama |
| `LLM_MODEL` | none | Required when `AGENTS_ENABLED=true`. The model name. Development and CI: `qwen2.5-coder:7b` or `llama3.1:8b` on Ollama. Self-hosted production: a larger Qwen coder model on vLLM or TGI. Managed: any hosted model with tool calling. To change the model, change only the configuration. |
| `LLM_TIMEOUT` | `30s` | Timeout for each call |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | none | Standard OpenTelemetry variables. The tracer reads them, not `internal/config`. The tracer exports spans over OTLP/HTTP only when one of them is set. The other `OTEL_*` settings follow the standard (D13). |

---

## 6. Cross-cutting concerns

### 6.1 Reliability

| Failure | Behaviour |
| --- | --- |
| AgentPulse down | Task writes succeed. Outbox rows accumulate and retry. The breaker opens for 10 seconds after more than 50% 5xx in a rolling window of 20 requests. |
| The relay crashes after AgentPulse accepted a row, before it marks the row `dispatched` | The relay tries the row again with the same idempotency key. AgentPulse removes the duplicate. |
| The relay crashes after a claim | The lease reaper returns the row to `pending`. |
| Two replicas scan deadlines at the same time | `SKIP LOCKED` and the unique `idempotency_key`. |
| Concurrent edits to one task | The second writer gets `409`. |
| LLM down or slow | Agent jobs retry, then fail. Task CRUD and notifications do not change. |
| The LLM returns malformed output | One repair turn, then `failed`. No data changes. |
| A person edits a task while an agent works on it | The tool write fails on the version. The job runs again with new context. |
| A person edits a task while a proposal waits for approval | Apply fails with `stale_version`. |
| Process shutdown | Stop accepting HTTP, cancel the worker contexts, finish the current rows, close the pool. |

Backoff: `next_attempt_at = now + random(0, min(60s, 500ms × 2^attempts))`. Retention: each day, the cleanup deletes `dispatched` rows older than 7 days, in batches of 5,000.

### 6.2 Performance targets

| Path | Target | How |
| --- | --- | --- |
| Task write | P95 below 15 ms, P99 below 30 ms | One local transaction, no remote calls |
| Task read | P95 below 8 ms | Composite index, keyset pagination on `(updated_at, id)` |
| Outbox dispatch | P95 below 150 ms, P99 below 400 ms | In-process wake-up and a 200 ms ticker. HTTP transport with `MaxIdleConnsPerHost: 64`, `IdleConnTimeout: 90s` |

These targets come from [initial.md](archive/initial.md). [benchmarks.md](benchmarks.md) gives the measured results.

The in-process wake-up gets only to the relay in the same replica. Other replicas take the row on their next 200 ms tick. If cross-replica latency becomes important, Postgres `LISTEN/NOTIFY` is the option.

### 6.3 Observability

Metrics:

| Metric | Type | Labels |
| --- | --- | --- |
| `taskify_http_request_duration_seconds` | histogram | route, method, status |
| `taskify_outbox_pending_rows` | gauge | none |
| `taskify_outbox_dispatch_duration_seconds` | histogram | event_type, outcome |
| `taskify_outbox_dlq_total` | counter | event_type |
| `taskify_feedback_forwarded_total` | counter | signal |
| `taskify_agent_job_duration_seconds` | histogram | agent_type, outcome |
| `taskify_agent_llm_tokens_total` | counter | agent_type, direction |
| `taskify_agent_proposals_total` | counter | agent_type, decision |
| `taskify_agent_jobs_skipped_total` | counter | agent_type, reason |

All metrics are built, in `internal/observability`. `taskify_agent_jobs_skipped_total` counts the jobs that a task change asked for, but that the server did not queue. For example, agents are off for the workspace, or the agent is disabled (D19).

Tracing: the handler stores the W3C `traceparent` in `notification_outbox.trace_context`. The relay uses it again before it calls AgentPulse. Thus, one trace covers the client, the API, the outbox, the relay, and AgentPulse. Agent jobs have the original trace in `input_context`.

Logging: structured, with `request_id`, `tenant_id`, `task_id`, `job_id`, `trace_id`.

### 6.4 Security

- **Caller authentication (decision 2).**
  - Production: `Authorization: Bearer <token>`. Middleware verifies the JWT signature (HS256 or RS256). It reads `tenant_id` and `sub` (the user ID) into the request context, under typed keys.
  - Development or gateway: when `ENV=development`, or when the request comes from an address in `TRUSTED_GATEWAY_CIDRS`, the server accepts `X-Tenant-ID` and `X-User-ID` without a token. With `ENV=production` and a source address that is not trusted, the server refuses these headers.
  - The source address check must use the peer address of the connection. The caller controls `X-Forwarded-For`, so do not trust it for this check.
  - The webhook endpoint is the one exception. It authenticates by HMAC signature, not by JWT.
- **Approval ingress (decision 3).** Clicks in Slack or email get to Taskify only through the signed AgentPulse webhook. `POST /agent-jobs/{id}/apply` and `/dismiss` require a user JWT, and are for the frontend and the CLI.
- **Tenant isolation.** Repositories take `tenant_id` from the request context, never from the request body. Each query filters on it. A task in a different tenant returns `404`. At each entry point, a tenant ID must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` exactly as sent (never trimmed, case-sensitive), and must not be `default`. The entry points are the JWT claim, the development headers, `cmd/devtoken`, and the `tenantId` of a webhook (AP-04, D44).
- **Webhook authenticity.** `X-AgentPulse-Signature` is HMAC-SHA256 over the timestamp and the body. The server compares it in constant time, with a replay window of 5 minutes. The server recognises a retried click by its `(tenantId, callbackId)`, kept for 7 days. It recognises a callback without a `callbackId` by its signature (AP-06, D47).
- **Prompt injection.** Task titles, descriptions, and comments are text that users control, and the model reads it. The controls are structural, not in the prompt:
  - Each agent sees only the tools that it can use.
  - The tenant and the task scope come from the job row, not from model arguments.
  - The server validates arguments against JSON Schema.
  - High-impact actions require human approval.
  - The numbers of turns and subtasks have limits.
- **Secrets.** API keys and the webhook secret come from the environment, and the server never logs them. Git already ignores `.env`.
- **Data sent to the LLM.** When a hosted model is configured, task content goes out of Taskify. A local model (Ollama or vLLM) keeps it in-house. This is a deployment decision for each tenant.
- **Auditability.** `agent_run_history` records each model turn and tool call. `agent_jobs` records who approved or rejected each proposal.

### 6.5 Concurrency model

| Goroutine group | Count | Coordination |
| --- | --- | --- |
| HTTP server | one for each request | none |
| Outbox relay | `OUTBOX_WORKERS` | `SKIP LOCKED` on `notification_outbox` |
| Deadline scheduler | 1 for each replica | `SKIP LOCKED` on `tasks` |
| Agent runtime | `AGENT_WORKERS` | `SKIP LOCKED` on `agent_jobs` |
| Outbox cleanup and lease reaper | 1 for each replica | idempotent statements |

All workers take a `context.Context` that shutdown cancels. `main` joins them with an `errgroup`.

---

## 7. Where this document departs from the source documents

| Topic | Source | This document | Reason |
| --- | --- | --- | --- |
| Parent column | `parent_task_id` in prose, `parent_id` in SQL | `parent_id` | The SQL is the more specific definition |
| Dependencies | `blocked_by UUID[]` with a GIN index | `task_dependencies` join table | Decision 4: referential integrity, cheap reverse lookups, cycle checks in SQL |
| `archived_at` | not present | New column on `tasks` | Decision 8 |
| `workspaces` table | `workspace_id` is only a string on `tasks` | New table with a foreign key from `tasks`, which holds `agent_settings` | Decisions 10 and 19 |
| `status_before_blocked` | not present | New nullable column on `tasks` | Decision 17 returns an unblocked task to "`in_progress` if previously started". This needs a record of the earlier status |
| `blocked_reason` | not present | New nullable column on `tasks`: `dependency` or `manual` | Decision 23 |
| More new events | not present | `task.dependency_resolved`, `task.dependency_added`, `task.dependency_reopened` | Decisions 17 and 23 |
| `todo` → `completed` | not specified | Permitted | Decision 18 |
| Restore | The source does not tell that `archived` is reversible | `archived` → `todo`, with `POST /tasks/{id}/restore` | Decision 9 |
| Overdue column | `last_notified_overdue_at` and `last_overdue_notified_at` both occur | `last_overdue_notified_at` | Agrees with the DDL |
| Admin routes | `/admin/notification-suggestions` and `/admin/learning/suggestions` both occur | `/admin/learning/suggestions` | Agrees with the implementation prompt |
| `agent_jobs.status` | `pending` means both "queued" and "waiting for approval" | Adds `awaiting_approval` and `dismissed` | One status cannot serve the worker poll index and the approval gate. A worker would claim jobs again while they wait for a person |
| `agent_jobs.task_id` | `NOT NULL` | Nullable | The digest and learning agents have the scope of a user or tenant, not a task |
| `agent_jobs` extra columns | not present | `dedup_key`, `base_task_version`, `attempts`, `decided_by`, `decided_at` | Duplicate suppression, stale-proposal detection, retry accounting, audit |
| `agent_run_history` | Named in AG-102, no definition | Defined in section 4.1 | Necessary for audit |
| `project_id` | In the domain model, not in the DDL | Not included | Follows the DDL. Add it when projects exist |
| Task IDs | UUIDv7 in prose, `gen_random_uuid()` (v4) in DDL | UUIDv7 generated in Go. The DDL default stays as a fallback | Time-ordered keys give better indexes |
| New events | not present | `task.unblocked`, `agent.approval_requested` | The decomposer and HITL flows need them |
| Agent triggering | "via the Outbox or an internal event bus" | `agent_jobs` rows written in the task transaction | The same durability guarantee as the outbox, with no extra infrastructure |
| HITL order | AG-106 is P1, after triage | Before triage | Triage proposes priority changes, which need approval |
| Due-date shifts | Approval for shifts of more than 24 h in one place, for each postponement in a different place | Each shift needs approval | The stricter rule |

---

## 8. Decisions

### 8.1 Decided

The project owner made decisions 1 to 26 on 2026-11-11, and decisions 27 to 40 on 2026-11-22 and 2026-11-23. The section named in each row applies the decision. The departures (D) are in the [implementation record](archive/implementation-record.md), and later departures are in [implementation/README.md](implementation/README.md) section 8. The numbers are from the time when we first asked the questions.

| # | Question | Decision | Applied in |
| --- | --- | --- | --- |
| 1 | Does the AgentPulse contract agree? | The field names agree, and are camelCase. The `priorityHint` values are `critical`, `high`, `medium`, `low`. The recipient field is `userId`. | 5.5 |
| 2 | How do callers authenticate? | JWT bearer in production, with `tenant_id` and `sub` claims. `X-Tenant-ID` and `X-User-ID` headers only in development, or from a trusted gateway address range. | 6.4, 5.8 |
| 3 | Where do approvals arrive? | Clicks in Slack and other channels come through the signed AgentPulse webhook. The direct `apply` and `dismiss` endpoints require a user JWT, for the frontend and the CLI. | 6.4, 3.7 |
| 4 | Array or join table for dependencies? | `task_dependencies` join table, from the start. | 4.1, 4.2, 4.3 |
| 5 | Can Taskify force digest routing and give the digest text? | Yes. `channels: ["digest"]` forces the digest, `payload.bypassDigest` (camelCase) forces immediate delivery, and `payload.digestSummary` gives the text. | 5.5 |
| 6 | Does AgentPulse accept external learning suggestions? | Yes, through `POST /learning/suggestions`. They stay `PENDING_APPROVAL` until an admin decides. | 5.5 |
| 7 | Which model and hosting? | Ollama locally for development and CI. In production, the OpenAI-compatible client, pointed at self-hosted vLLM or TGI where the data must stay in-house, or at a managed model in other conditions. | 5.8 |
| 8 | Soft or hard delete? | Soft archive by default, which sets `archived_at`. Permanent delete only through `?permanent=true`, for admins only. | 5.4 |
| 9 | Status transitions? | The matrix in section 4.3. The domain layer enforces it with `ErrInvalidStateTransition`. Decision 18 changes it. | 4.3 |
| 10 | Agent control for each workspace? | `agent_settings` JSON on the workspace: a master switch, a list of disabled agents, approval for all changes, a subtask limit. | 5.7, 4.2 |
| 11 | Python server or Python SDK? | SDK only. One Go server. The Python SDK is generated from `openapi.yaml`, with a thin client on top. No second backend. | 9.1, 9.4 |
| 12 | How do we keep parity across servers? | Not necessary now. If a second server is built: Go is the reference, a black-box suite that uses fixtures runs against both, and CI blocks merges unless both pass. | 9.3 |
| 13 | Where does the frontend read in-app notifications? | Through a Taskify proxy, `GET /api/v1/notifications/in-app`, with `POST /api/v1/notifications/{id}/ack`. The browser never calls AgentPulse. | 9.6 |
| 14 | How do live updates arrive? | Phase 1: polling with `ETag` and `304`. Phase 2: Server-Sent Events on `GET /api/v1/events`. No WebSockets. | 9.6 |
| 15 | How is the frontend deployed? | In production, separately on a CDN or static host. Optionally embedded in the Go binary with `go:embed`, turned on by `SERVE_EMBEDDED_SPA=true`, for local and self-hosted use. | 9.6 |
| 16 | CLI language? | Go, with `spf13/cobra` and `spf13/viper`. | 9.5 |
| 17 | Is a task still blocked when its blocker is archived? | No. A dependency is resolved when its target is `completed` or `archived`. The dependency row stays. The server examines the dependents again, moves them out of `blocked`, and sends them `task.unblocked`. On restore, the dependency becomes live again. | 4.3 |
| 18 | "Mark done" on a task that never started? | Permitted: the matrix gets `todo` → `completed`. No synthetic step through `in_progress`. | 4.3 |
| 19 | Workspace entity and agent defaults? | A `workspaces` table with a foreign key from `tasks`. By default, agents are off, and approval for all changes is on. Endpoints `GET` and `PATCH /workspaces/{id}/settings`. | 4.2, 5.4, 5.7 |
| 20 | How does the event stream authenticate? | Streaming `fetch` with the usual bearer header. Never a JWT in the URL. If a client needs native `EventSource`, the fallback is an exchange for a single-use ticket of 30 seconds. | 9.6 |
| 21 | Where is the Python SDK published? | For M15, you install it from a Git tag and subdirectory (`sdk/python`). No public wheels until v1.0. We reserve the public package name now. | 9.4 |
| 22 | CLI binary name? | `taskctl` for the CLI, `taskify` for the server. | 9.5 |
| 23 | Can auto-unblock override a manual block? | No. A `blocked_reason` column (`dependency` or `manual`) is added. The system removes only dependency blocks automatically. | 4.3 |
| 24 | `CASCADE` or `RESTRICT` on the workspace foreign key? | `ON DELETE RESTRICT`. | 4.2 |
| 26 | Python SDK package name? | Distribution name `taskify-sdk`, imported as `taskify`. The reservation of the name on the public index is an owner action. | 9.4 |
| 25 | Permanent delete and the outbox? | One transaction deletes the agent jobs, all outbox rows for the task, and then the task. An optional `taskify.task_scrubbed` event for AgentPulse. | 5.4 |
| 27 | How does AgentPulse meet the Taskify contract? | Option B: AgentPulse is extended to the Taskify design, as its milestone 40. Option C was rejected. | 5.5; O1 |
| 28 | Paths, authentication, and identifiers | `/v1/` paths, Bearer authentication, `/healthz` for the health probe. Tenant IDs match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, and `default` is refused. User IDs have 1 to 128 printable ASCII characters. | 5.5; D44, D51 |
| 29 | How does AgentPulse get the contact of a person? | Self-service `PUT /api/v1/me/contact`, sent through the outbox, in the formats of AgentPulse. | 5.4, 5.5; D45, D46, D52 |
| 30 | Which events are critical by default? | The default rules make `p1_critical`, manual blocks, and `task.escalated` `attentionClass: critical`. | 5.5; D49 |
| 31 | Slack workspaces | For now, one Slack workspace for each AgentPulse deployment. | 5.5 |
| 32 | Action buttons and callbacks | Fixed action keys: `complete`, `snooze_2h`, `approve`, `reject`, `unblock`, `view`. `acknowledge` becomes `complete`. Duplicate callbacks are removed on `(tenantId, callbackId)`. | 5.5; D42, D47 |
| 33 | The view link | `{APP_BASE_URL}/tasks/{id}`. While `APP_BASE_URL` is not set, there are no links, including brief items. | 5.5, 5.8; D50 |
| 34 | Blocker escalation | A new event, `task.escalated`, to the owner of each open blocking task. With no open blocker, the agent writes only a short comment. | 5.6; D30, D31 |
| 35 | Digest gatekeeper and morning brief | G14 and G15 confirmed. The digest line of a held assignment names the task. | 5.5, 5.8; D36 to D41 |
| 36 | Permanent delete and briefs | A permanent delete also deletes the briefs that name the task, including their sent outbox rows. A second brief on the same day is accepted. | 5.4; D48, D53 |
| 37 | Learning suggestions | They do not use `require_hitl_for_all`: the admin decides one time, at AgentPulse. A pattern needs 50% or more of its notifications dismissed or muted, and 5 signals from 2 users in 30 days. | 5.7; D54, D56 |
| 38 | Identity provider (O2) | Deferred. Development tokens are used until the owner selects one. | 9.5, 9.6; O2 |
| 39 | Who sees an agent job | By kind: a job on a task, all members of the tenant; a brief, only its person and admins; a tenant-wide job, only admins; all other requests, `404`. | 5.4; D61 |
| 40 | Casing of the admin learning endpoints | `snake_case`, as the rest of the API. | 5.4; D58, D59 |
| 41 | Task deletion | No hard delete for one task. Archive and restore (`archived_at`) is the delete for users. An admin-only purge of the archived tasks of one tenant is kept for a compliance or erasure need, and is not built. | 4.3; milestones F6 |
| 42 | Where notification preferences are | In AgentPulse (`/v1/tenants/{tenantId}/users/{userId}/preferences`), through a Taskify proxy. The browser never calls AgentPulse. | 5.5; milestones F5 |
| 43 | Who can add a dependency by hand | The caller must have edit access to the waiting task, and read access to the task that it waits on. | 4.3; milestones F4, G23 |

### 8.2 Open

No architecture question is open. The remaining items wait on other persons:

| Item | State |
| --- | --- |
| AgentPulse contract | Read against the real AgentPulse on 2026-11-22, and agreed (decision 27). Task M0-07 runs the client and webhook tests against a real AgentPulse when AgentPulse ships slices 40a to 40d (O1). |
| Identity provider (O2) | Deferred (decision 38). Blocks only `taskctl login` (M13-02) and the frontend sign-in (M14-03). |
| Public Python package name (O3) | Not necessary until v1.0. |

---

## 9. Clients and portability

This section covers release R3: the contract, the Python client SDK, the CLI, and the web frontend. It follows decisions 11 to 16 and 20 to 22 in section 8.1.

### 9.1 Overview

There is one server, written in Go. All other components are clients of its REST API (decision 11).

```mermaid
flowchart TB
    subgraph contractDir["contract folder"]
        oas["openapi.yaml"]
        ev["Event and tool schemas"]
        fx["Fixtures"]
    end
    subgraph clients["Clients"]
        cli["taskctl CLI, Go"]
        web["Web frontend, TypeScript"]
        pysdk["Python SDK"]
        other["Future SDKs in other languages"]
    end
    goSrv["Taskify Go server: API, outbox, scheduler, agents"]
    conf["Conformance suite"]
    pg[("PostgreSQL")]

    oas -->|"generate client"| cli
    oas -->|"generate types"| web
    oas -->|"generate models"| pysdk
    oas -.->|"generate"| other
    fx --> conf
    conf -->|"verifies over HTTP"| goSrv
    cli -->|"REST /api/v1"| goSrv
    web -->|"REST /api/v1"| goSrv
    pysdk -->|"REST /api/v1"| goSrv
    goSrv --> pg
```

Thus, "other languages in the future" means more generated SDKs, each a few days of work. It does not mean more servers.

### 9.2 Language-neutral contract

```text
contract/
├── openapi.yaml             # every endpoint, schema, and error body
├── events/                  # one JSON Schema per event payload
├── tools/                   # agent tool parameter schemas
├── fixtures/                # declarative request and expectation files
└── RULES.md                 # rules a schema cannot express
tests/
└── conformance/             # runner that executes the fixtures against TARGET_URL
```

| Artifact | Normative for | Used by |
| --- | --- | --- |
| `openapi.yaml` | Paths, methods, request and response bodies, status codes | Go response validation in CI, `pkg/client`, frontend types, Python SDK models |
| `events/*.schema.json` | Outbox payload shape | Server tests |
| `tools/*.schema.json` | What the LLM can request | The tool registry loads them at start-up |
| `fixtures/*.json` | Request, expected status, headers, body schema, and expected outbox events with idempotency keys | Conformance runner |
| `migrations/*.sql` | Database schema | The server |
| `RULES.md` | All other rules: key formats, transitions, tiers, timestamp and UUID formatting | People, and the fixtures that encode it |

The Go service is the reference implementation. `openapi.yaml` and the migrations are only in this repository.

Rules that each client must obey:

- **Timestamps** are RFC 3339 in UTC with a `Z` suffix.
- **Field names** are snake_case in the Taskify API. (AgentPulse payloads are camelCase, but clients never see them.)
- **Updates have a version.** Clients send `If-Match`, and handle `409`.
- **Unknown fields** in a response are ignored. They are not errors. Thus, an older client continues to work with a newer server.

### 9.3 Conformance suite

A black-box runner that knows only a URL:

```bash
TARGET_URL=http://localhost:8080 go test -v ./tests/conformance/...
```

```mermaid
flowchart LR
    fx["contract/fixtures"]
    suite["Conformance runner"]
    mockAP["Mock AgentPulse"]
    mockLLM["Mock LLM with scripted responses"]
    sut["Server at TARGET_URL"]
    pg[("PostgreSQL, fresh schema")]

    fx --> suite
    suite -->|"HTTP requests and signed webhooks"| sut
    sut --> pg
    sut -->|"notify and feedback"| mockAP
    sut -->|"chat completions"| mockLLM
    suite -->|"assert received calls"| mockAP
    suite -->|"load script"| mockLLM
```

Each fixture gives the request, the expected status, headers, and response schema, and the outbox events that the request must make. The runner examines the outbox through `GET /admin/outbox` and through the data that the mock AgentPulse received. Thus, the runner needs no database access.

| Group | Examples |
| --- | --- |
| Task API | CRUD, pagination, validation errors, `409` on a stale version, tenant isolation, archive and restore |
| Transitions | Each cell of the matrix in section 4.3 |
| Events | Each change makes the expected events, with the expected keys and recipients |
| Delivery | The mock AgentPulse returns 503, then 200: exactly one accepted notification. Ten failures: dead letter |
| Webhooks | A valid signature is accepted. A bad signature and a stale timestamp are refused |
| Auth | Missing, expired, and incorrectly signed tokens. The header fallback is refused in production |
| Agents | A scripted Tier 1 call changes the task. A Tier 2 call waits for approval. Malformed output changes nothing |
| HITL | Apply, dismiss, double apply, stale version |

With one server, the suite keeps the server in agreement with the contract from which the CLI, the frontend, and the SDK are generated.

**If a second server is built (decision 12).** Go stays the reference. The same suite runs against the two targets. CI blocks each merge that changes business logic, transitions, or the API, unless the suite passes on the two containers. We record this rule now, so that it exists before it is necessary. No second server is planned.

### 9.4 Python client SDK

A typed Python package for scripts, data pipelines, notebooks, and external agent workflows. It contains no business logic. The server stays the only place for transactions, locking, the outbox, and agents.

```text
sdk/python/
├── pyproject.toml
├── src/taskify/
│   ├── __init__.py
│   ├── _generated/          # Pydantic models generated from openapi.yaml, never hand-edited
│   ├── client.py            # TaskifyClient (sync) and AsyncTaskifyClient
│   ├── resources/           # tasks.py, comments.py, agent_jobs.py, admin.py, notifications.py
│   ├── errors.py            # typed exceptions
│   ├── pagination.py        # iterators over cursor pages
│   └── auth.py              # token providers
└── tests/
```

| Topic | Design |
| --- | --- |
| Generation | Models from `openapi.yaml` with `datamodel-code-generator`, and a thin client on `httpx`, written by hand, on top. CI generates the models again, and fails if the committed models are different. |
| Python version | 3.10 or later |
| Sync and async | Both, with the same resource definitions |
| Authentication | A bearer token that the caller gives, or that the SDK reads from `TASKIFY_TOKEN`. A callable can give refreshed tokens |
| Errors | One exception for each error code in section 5.4: `NotFoundError`, `VersionConflictError` (holds the current version), `ValidationError`, `AuthError`, `RateLimitError` |
| Versions | `update()` takes the task object, and sends its `version` as `If-Match`. No silent retry on a conflict. |
| Pagination | `client.tasks.list(...)` returns an iterator that follows cursors |
| Retries | Idempotent requests (`GET`) retry on connection errors, 429, and 503, with backoff. Writes do not retry automatically. |
| Async jobs | `client.tasks.decompose(id)` returns a job. `job.wait(timeout=...)` polls until the job leaves `pending` and `running` |
| Compatibility | Sends its version in `User-Agent`. Ignores unknown response fields |
| Distribution (decision 21) | For M15, you install it from a Git tag and subdirectory. No public wheels until v1.0, when the REST contract is stable. Until then, releases are only GitHub Releases or internal wheels. The distribution name is `taskify-sdk`, and the import name is `taskify` (decision 26). The project owner reserves `taskify-sdk` on the public index. |

Install during M15:

```bash
pip install "git+https://github.com/rtrtarun/taskify.git@v0.1.0#subdirectory=sdk/python"
```

The SDK uses the same repository tags as the Go module. Thus, an SDK release and a server release have the same version number.

Usage:

```python
from taskify import TaskifyClient, VersionConflictError

client = TaskifyClient(base_url="https://taskify.example", token=token)

task = client.tasks.create(title="Fix checkout crash on staging", priority="p2_high")

for t in client.tasks.list(status="blocked"):
    print(t.id, t.title)

try:
    client.tasks.update(task, priority="p1_critical")
except VersionConflictError as e:
    task = client.tasks.get(task.id)   # someone else changed it; decide what to do
```

A Python agent from a different team uses this SDK as any other caller does. It acts with the permissions of its user, through the public API. It does not get the internal tool registry, and it cannot bypass the approval rules.

### 9.5 CLI: `taskctl`

Written in Go, with `spf13/cobra` for commands and `spf13/viper` for configuration (decision 16), on top of `pkg/client`. It talks only to the REST API. It is in the same module, so it can import validation constants and error codes from `internal/domain`. Thus, the priority names and status values have no duplicates.

**Command tree.**

```text
taskctl
├── login                         # store credentials for a profile (O2: until an identity provider is chosen, it stores a token pasted from `cmd/devtoken`)
├── config
│   ├── view
│   ├── set <key> <value>
│   └── use-profile <name>
├── task
│   ├── add <title> [--desc --priority --assignee --due --label ...]
│   ├── list [--status --priority --assignee --mine --limit]
│   ├── show <id> [--comments --subtasks --agent-runs]
│   ├── update <id> [--title --desc --priority --assignee --due --status]
│   ├── done <id>
│   ├── block <id> [--reason]
│   ├── unblock <id>
│   ├── archive <id>
│   ├── comment <id> <text>
│   ├── link <id> <depends-on>     # M17: make a task wait on another task
│   ├── unlink <id> <depends-on>   # M17: stop the wait
│   └── decompose <id> [--wait]
├── job
│   ├── list [--status awaiting_approval --task]
│   ├── show <id> [--watch]
│   ├── approve <id>
│   └── reject <id>
├── workspace
│   └── list [--limit]
├── admin
│   ├── suggestions list
│   ├── suggestions decide <id> --approve | --reject
│   ├── rules bootstrap <workspace>
│   ├── outbox list [--status dead_letter]
│   └── outbox replay <id>
├── completion <shell>
└── version
```

**Behaviour.**

| Topic | Design |
| --- | --- |
| Output | An aligned table for people. `--json` prints the API response body unchanged, for scripts. `--quiet` prints only IDs |
| Config | `config.yaml` in the user config directory, with named profiles: `server`, `tenant`, `workspace`, credential reference |
| Precedence | Flag, then environment variable (`TASKIFY_SERVER`, `TASKIFY_TOKEN`, `TASKIFY_PROFILE`), then profile |
| Credentials | Stored in the keychain of the operating system where it is available. If not, in a file that only the user can read. Never shown. |
| Versions | `update` reads the task, applies the change, and sends `If-Match`. On `409`, it reports the conflict, and does not retry without a check. |
| IDs | Accepts a full UUID or a unique prefix |
| Async commands | `decompose` returns the job ID immediately. `--wait` polls until the job leaves `pending` and `running` |
| Compatibility | Sends its version in `User-Agent`. Each response has `X-Taskify-API-Version`, the `info.version` of the contract (see below). When the version of the server is newer than the version from which `pkg/client` was generated, `taskctl` prints one note on stderr for each run, and continues. This is not an error. The exit code and the standard output do not change. |

**Exit codes.**

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected error |
| 2 | Usage error. This includes a dependency cycle (`409` `dependency_cycle`), because the person must change the input (D93) |
| 3 | Authentication or permission failure |
| 4 | Not found |
| 5 | Version conflict |
| 6 | Server unreachable |

**Example flow.**

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant C as taskctl
    participant A as Taskify API

    U->>C: taskctl task update 0192f4 --priority p1_critical
    C->>C: load profile, resolve credentials
    C->>A: GET /api/v1/tasks filtered by id prefix 0192f4
    A-->>C: task at version 4
    C->>A: PATCH /api/v1/tasks/ID with If-Match 4
    alt 200
        A-->>C: task at version 5
        C-->>U: updated, exit 0
    else 409
        A-->>C: conflict, current version 5
        C-->>U: task changed, re-run to apply, exit 5
    end
```

The ID-prefix lookup needs an `id_prefix` filter on the list endpoint. It is part of the M12 contract additions. `workspace list` reads `GET /api/v1/workspaces`, which is open to all members.

**API version.** The `info.version` of the contract in `contract/openapi.yaml` is the only place where the version is written. It is `major.minor.patch`:

- A change that only adds (an endpoint, a field, an optional parameter) increases the minor number.
- A fix to the document increases the patch number.
- A change that breaks a client increases the major number.

The server reads the version from the embedded contract (`contract.APIVersion()`). It sends it as `X-Taskify-API-Version` on each response, including errors, `304`, and CORS preflights. Browsers can read it, because it is in `Access-Control-Expose-Headers`.

"Newer" is semantic-version precedence (semver.org, section 11). `pkg/client` implements it one time (`CompareVersions`, `ServerIsNewer`):

- The three numbers compare as numbers (`1.10.0` is newer than `1.9.0`).
- A pre-release (`1.2.0-rc.1`) is older than its release.
- Build metadata and a leading `v` are ignored.
- A version that cannot be read, or a response without the header, is never "newer". Thus, a proxy that removes the header causes no warning.

`pkg/client` was generated from `contract.APIVersion()` as compiled in, because CI generates the client again in the same change as each contract change. A client of the same major version works with a newer server, because a change that only adds is a minor change. A different major version possibly does not work, and the note tells only that the server is newer.

### 9.6 Web frontend

**Stack.** React with TypeScript, built with Vite. Server state through TanStack Query. Routing with React Router. The API types are generated from `openapi.yaml`, so a contract change that breaks the UI fails the type check. These are suggested choices. Nothing in the backend depends on them.

**Structure.**

```mermaid
flowchart TB
    subgraph browser["Browser"]
        subgraph pagesG["Pages"]
            tasksP["Task list and board"]
            detailP["Task detail"]
            inboxP["Approvals inbox"]
            briefP["Morning brief"]
            adminP["Admin"]
        end
        subgraph sharedG["Shared"]
            comps["UI components"]
            depGraph["Dependency graph view"]
            timeline["Agent activity timeline"]
        end
        subgraph dataG["Data layer"]
            queryC["Query cache"]
            apiC["Typed API client, generated"]
            authC["Auth and session"]
        end
    end
    api["Taskify API"]

    pagesG --> sharedG
    pagesG --> queryC
    queryC --> apiC
    apiC --> authC
    apiC -->|"REST /api/v1"| api
```

```text
web/
├── package.json
├── src/
│   ├── api/            # generated types and client
│   ├── auth/
│   ├── pages/          # tasks, task-detail, approvals, brief, admin
│   ├── components/
│   ├── hooks/
│   └── main.tsx
└── e2e/                # browser tests
```

**Screens.**

| Screen | Shows | Endpoints | Needs |
| --- | --- | --- | --- |
| Task list | A list with filters and pages. Quick add with a workspace picker | `GET /tasks`, `POST /tasks`, `GET /workspaces` | R1 |
| Board | Columns by status. Drag a card to change its status | `GET /tasks`, `PATCH /tasks/{id}` | R1 |
| Task detail | Fields, comments, watchers, feedback actions | `GET /tasks/{id}`, `PATCH`, `POST .../comments`, `POST .../complete` | R1 |
| Subtasks and dependencies | Children, and a graph of dependency links. Decompose button | `GET /tasks/{id}/subtasks`, `POST .../decompose` | M8 |
| Agent activity | A timeline for each task: which agent, what changed, the reasoning, the proposal status | `GET /tasks/{id}/agent-runs` | M5 |
| Approvals inbox | The proposals that wait for the user, with the values before and after | `GET /agent-jobs?status=awaiting_approval`, `POST .../apply`, `POST .../dismiss` | M6 |
| Morning brief | The three most important items, pending approvals, newly unblocked tasks | Digest content | M10 |
| Notifications | In-app notification feed, with act, snooze, dismiss | `GET /notifications/in-app`, `POST /notifications/{id}/ack` | M14 |
| Admin: learning | Suggestions with evidence. Approve or reject | `GET /admin/learning/suggestions`, `POST .../decision` | R1 |
| Admin: delivery | Dead-letter rows with their last error. Replay | `GET /admin/outbox`, `POST .../replay` | M12 |
| Admin: agents | Job list, run history, token use | `GET /agent-jobs`, `GET /tasks/{id}/agent-runs` | M5 |

**Edit with conflict handling.**

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant P as Task detail page
    participant Q as Query cache
    participant A as Taskify API

    U->>P: change priority
    P->>Q: optimistic update, keep previous value
    Q->>A: PATCH /api/v1/tasks/ID with If-Match version
    alt 200
        A-->>Q: task with new version
        Q-->>P: confirm
    else 409
        A-->>Q: conflict
        Q->>Q: roll back to previous value
        Q->>A: GET /api/v1/tasks/ID
        A-->>Q: latest task
        Q-->>P: show latest, tell the user their change was not saved
    end
```

**Design points.**

| Topic | Design |
| --- | --- |
| Authentication | JWT, as decision 2 tells. Sign-in goes to the identity provider. The app keeps the token in memory, with an `HttpOnly` refresh cookie, not in local storage. The identity provider is not selected (O2, decision 38). Until the owner selects it, the app accepts a development token from `cmd/devtoken`. We build the redirect flow when O2 is resolved. |
| Tenant and role | Read from the token. The app does not show admin pages to persons who are not admins, and the server still enforces access. |
| Live updates | Server-Sent Events (M17), with polling every 15 to 30 seconds as the fallback. No WebSockets. The details are below. |
| Agent changes | Always labelled with the agent name and the reasoning from `agent_metadata`. A proposal shows the current and the proposed values next to each other. |
| Untrusted text | The app always shows task and comment text as text, never as HTML. If we add Markdown, it goes through a sanitiser. The app treats text that agents write in the same way. |
| Errors | Each API error code in section 5.4 has a specific message. A `409` starts the reload flow above. |
| API version | The app is built from one contract version (`info.version`, read at build time). When the `X-Taskify-API-Version` of a response is newer by the rule in section 9.5, a small note asks the user to reload for the latest app. The note never blocks the screen. If the header is missing or cannot be read, the app shows nothing. |
| Accessibility | You can get to all controls with the keyboard. Focus is visible, and controls have labels. Board drag-and-drop has an alternative without drag. |
| Layout | The list, the detail, and the approvals work at phone width. Admin pages can expect a wider screen. |

**Backend changes that the frontend requires.**

- CORS: the permitted origins come from a `CORS_ALLOWED_ORIGINS` variable. This is not necessary if the same origin serves the frontend.
- The list endpoints added in section 5.4 (R3 rows).
- A `GET /api/v1/me` endpoint that returns the current user, tenant, and role.
- Consistent error bodies: `{"error": {"code": "...", "message": "...", "details": {...}}}`, defined one time in `openapi.yaml`.
- Rate limits that permit polling.
- The notification feed proxy, the conditional requests, and the optional embedded serving below.

**In-app notification feed (decision 13).** The browser never talks to AgentPulse. It holds only a Taskify JWT.

```mermaid
sequenceDiagram
    autonumber
    participant W as Web frontend
    participant T as Taskify API
    participant AP as AgentPulse
    participant DB as PostgreSQL

    W->>T: GET /api/v1/notifications/in-app with user JWT
    T->>T: verify JWT, take tenant and user from the token
    T->>AP: GET in-app feed for tenant and user, with service credentials
    alt AgentPulse answers
        AP-->>T: raw notifications
        T->>DB: load referenced tasks and local ack state
        T-->>W: notifications with task link, assignee, labels, read flag
    else timeout or breaker open
        T-->>W: 503 with a retry hint, the rest of the page keeps working
    end
    W->>T: POST /api/v1/notifications/ID/ack with signal acted or dismissed
    T->>DB: record ack
    T->>AP: POST /feedback
    T-->>W: 200
```

- The AgentPulse feed endpoint is `GET /v1/tenants/{tenantId}/users/{userId}/in-app-feed?limit=&cursor=`. Taskify calls it with the same bearer key as the rest of the `/v1/` API (section 5.5; AgentPulse slice 40d). M0-07 verifies it against a real AgentPulse.
- The tenant and the user in that call come from the verified token, never from the request. Thus, one user cannot read the feed of a different user.
- A small table holds the ack state: `notification_acks (tenant_id, user_id, notification_id, signal, acked_at)`, added in migration `000010` (M14-06). The server saves the ack locally first. If the feedback cannot go to AgentPulse, the outbox tries it again, and the click does not fail.
- This is a synchronous call to AgentPulse on a read path. It has a short timeout, and uses the circuit breaker. Task reads and writes do not depend on it.

**Live updates (decision 14).**

| Phase | Mechanism | Latency | When |
| --- | --- | --- | --- |
| 1 | Polling every 15 to 30 seconds with `ETag` and `If-None-Match`, and `GET /tasks?updated_since=<timestamp>` for deltas | 15 to 30 s | M14 |
| 2 | Server-Sent Events on `GET /api/v1/events` | Less than one second | M17. The poll stays as the fallback |
| not used | WebSockets | | One-way updates do not need two-way framing and reconnection logic |

- Task detail: `GET /tasks/{id}` has an `ETag` made of the version, a dot, and a hash of the body (`"3.9f2c4a1b7d03"`). This is because a comment or a snoozed reminder changes the detail, but does not change the version. The detail page polls with `If-None-Match`, and keeps its data on `304`. `If-Match` still reads the version before the dot.
- Phase 1: the `ETag` of a list comes from a cheap query (the row count and the latest `updated_at` for the filter). Thus, an unchanged list returns `304` without loading or serialising rows. It still costs one small query.
- Phase 2: the server sends Postgres `LISTEN/NOTIFY` messages to the connected clients, filtered by tenant and user. Taskify has no Redis of its own, so Postgres is the default source. Triggers from migration `000011` send the notices on the channel `taskify_live`, and one listener on each replica gives them to the open streams (D92).
- Phase 2 stream (M17): the stream starts with `retry: 3000` and a `ready` event. Then it sends `task.changed` and `agent_job.changed` events, which carry IDs only, and a `: ping` comment every 15 s. A `closed` event gives the reason when the server ends the stream: `replaced` (a newer stream for the same session, D91), `expired` (after 30 min), `lagging` (the client reads too slowly), or `shutdown`. An event is only a signal to read again (client rule 6).
- Phase 2 client (M17): the web reads the stream with `fetch` and a `ReadableStream`, with no new dependency. An event makes the matching TanStack Query keys stale. While the stream is healthy, the poll stops. When the stream stops or no heartbeat comes, the client polls again and connects again after 1 s to 30 s, with jitter. After `replaced` or `401`, it does not connect again.
- Phase 2 authentication (decision 20): the frontend reads the stream with streaming `fetch` and the usual `Authorization: Bearer` header, (M17 uses its own small reader in `web/src/api/live.ts`, with reconnection and backoff, in place of a library). The app does not use the built-in `EventSource` of the browser, because it cannot send that header. A JWT is never in the URL.
- If a third-party client needs native `EventSource`, the fallback is a ticket exchange. `POST /api/v1/auth/sse-ticket` with bearer auth returns a random single-use ticket, valid for 30 seconds. The client uses it as `/api/v1/events?ticket=...`. We do not build this until a person needs it. Postgres stores the tickets, not Redis, so Taskify gets no new infrastructure:

  ```sql
  CREATE UNLOGGED TABLE sse_tickets (
      ticket_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 seconds')
  );
  CREATE INDEX idx_sse_tickets_expiry ON sse_tickets (expires_at);

  -- Consume: single use, rejected if no row comes back
  DELETE FROM sse_tickets
  WHERE ticket_id = $1 AND expires_at > NOW()
  RETURNING tenant_id, user_id;
  ```

  A background ticker deletes rows that are more than 5 minutes past expiry. After a database crash, an unlogged table is empty, and read replicas do not get a copy of it. These two limits are acceptable for tickets of 30 seconds, but the consume query must run on the primary.
- A normal list never shows archived tasks. Thus, a delta poll alone does not tell the client that a task was archived. The `updated_since` response includes the IDs of the tasks archived since that time.

**Deployment (decision 15).**

| Mode | How | Used for |
| --- | --- | --- |
| Separate | Vite `dist/` on an object store and CDN, or Nginx. It calls the API on its own origin, so `CORS_ALLOWED_ORIGINS` must list the frontend origin. | Production. A UI fix ships without a rebuild or a restart of the Go service. |
| Embedded | The build is compiled into the Go binary with `go:embed`, and served at `/` when `SERVE_EMBEDDED_SPA=true`. The origin is the same, so there is no CORS. | Local development, on-premises and self-hosted installations. |

Embedding notes:

- `go:embed` can refer only to files in or below the directory of the Go file that declares it. Thus, the embed declaration is in `web/embed.go`, next to `web/dist/`, and `cmd/taskify` imports that package.
- A plain `go build` must not fail when the frontend is not built. The embed is behind a build tag (for example `-tags embedspa`). Without the tag, the build uses a stub.
- The file server falls back to `index.html` for unknown paths, so that client-side routes work. It never falls back for paths under `/api/`.


### 9.7 Adding another language later

A new language means a new client SDK, not a new server.

1. Generate the request and response types from `contract/openapi.yaml`.
2. Add a thin client: authentication, typed errors, cursor pagination, `If-Match` on updates.
3. Follow the client rules in section 9.2.
4. Test it against a server that runs, with the same scenarios as the Python SDK tests.
5. Add a CI job that generates the types again, and fails when they are different from the contract.

The Python SDK is the template. If a person proposes a second server, section 9.3 and decision 12 give the conditions.
