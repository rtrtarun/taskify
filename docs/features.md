# Taskify: What We Are Building and Why

Companion documents: [architecture.md](architecture.md) (how we build it) and [milestones.md](milestones.md) (in what order). Source material: [initial.md](archive/initial.md) and [agentic.md](archive/agentic.md).

## The product in one paragraph

Taskify started as a starter Go project: a `main.go` that printed a greeting, and a router that was half written. We are changing it into a multi-tenant task service that does two things that usual task managers do not do. First, it gives each notification decision to **AgentPulse** (the `agentic-notification` platform). Thus, users get one alert for the important thing, not twenty alerts for all things. Second, it runs **background AI agents** that tidy, split, and unblock tasks without help. They ask a person only before changes that are difficult to undo.

People use Taskify through three entry points: the REST API, a **command-line tool**, and a **web frontend**. All three come from one **language-neutral contract**. A **Python client SDK** comes from the same contract. SDKs for other languages can come from it in the same way. There is one server, written in Go.

## Before and after

**Status (2026-12-06):** Layer 1 is built and released. Layer 2 is built. Its parts are the agent engine, human approval, and triage (A1), released in v0.5.0, then blocker chasing (A2), decomposition (A3), digests (A4), and learning (A5). Its AgentPulse parts get sign-off when AgentPulse ships its `/v1/` API. Layer 3 is built. Its parts are the contract and conformance suite (M12), the CLI (M13), the web frontend (M14, with a demo build on GitHub Pages), and the Python SDK (M15). See [milestones.md](milestones.md).

| Area | Before | After Layer 1 (attention-aware) | After Layer 2 (agentic) |
| --- | --- | --- | --- |
| Task data | No data is kept | Tasks in the scope of a tenant, with status, priority, assignee, watchers, comments, due dates | Adds subtasks, dependencies, effort estimates, agent notes |
| Notifications | None | Each task change becomes an event that AgentPulse routes: without duplicates, in a budget, in digests | Agents add priority hints. They delay low-value alerts when a user has too much work |
| Reliability | None | No lost or duplicated notifications, also when AgentPulse is down | Agent work has the same queue, retries, and audit |
| Learning | None | User reactions (`acted`, `dismissed`, `snoozed`, `muted`) tune future scoring, after admin approval | An agent changes dismissal patterns into specific rule proposals |
| Human effort | All work is manual | Manual task entry, smart delivery | Agents triage, decompose, and chase blockers |

Layer 3 (clients and portability) does not change what the service does. It adds a CLI, a web frontend, and a Python client SDK on top.

## Layer 1: Attention-aware task service

These features come from [initial.md](archive/initial.md). Together, they make Taskify a reliable producer of task events. AgentPulse then decides who gets which message, when, and on which channel.

### F1. Rich task model

- **What it is:** Each task has a tenant, workspace, creator, assignee, watchers, status (`todo`, `in_progress`, `blocked`, `completed`, `archived`), priority (`p1_critical` to `p4_low`), labels, due and reminder times, free-form metadata, and a `version` number.
- **Why it helps:** AgentPulse can route correctly only if the events tell who is involved and how urgent the task is. The `version` number prevents a silent overwrite of one person's edit by a different person.

### F2. Task lifecycle events

- **What it is:** Nine named events: `task.created`, `task.assigned`, `task.updated`, `task.priority_escalated`, `task.blocked`, `task.due_soon`, `task.overdue`, `task.completed`, `task.comment_added` (with `@mention` detection).
- **Why it helps:** With one fixed vocabulary, AgentPulse rules, agents, and metrics all use the same names. A new consumer needs no change to the task code.

### F3. Guaranteed, non-blocking notification delivery (transactional outbox)

- **What it is:** When a task changes, one database transaction saves the change and its notification record. Later, a background relay sends the record to AgentPulse. The relay retries with backoff. After 10 failures, it moves the record to a dead-letter state.
- **Why it helps:**
  - The API stays fast (the target is P95 below 15 ms for writes), because it never waits for AgentPulse.
  - An AgentPulse outage delays notifications. It does not lose them, and task saves do not fail.
  - Each event has a deterministic idempotency key. Thus, a retry never makes a second notification.

### F4. Deadline and escalation scheduler

- **What it is:** A background ticker. It finds tasks that are due in 24 hours or 1 hour (`task.due_soon`) and tasks that are past due (`task.overdue`), and writes events for them.
- **Why it helps:** Users get reminders without a manual setup. Many Taskify replicas can run the scheduler at the same time, and they still make exactly one notification for each task in each window.

### F5. Noise suppression through AgentPulse

- **What it is:** AgentPulse applies user preferences, `payloadMatch` rules, an attention score, and an attention budget for each user. Taskify registers three default rules for each workspace. Critical or blocked tasks go out immediately on Slack, email, and in-app. Assignments and mentions go to in-app and email. `p4_low` goes to the daily digest.
- **Why it helps:** When 20 tasks become overdue together, the user gets the one `p1_critical` alert now, and the other 19 in the next digest. This is the main difference from Todoist, Linear, TickTick, and Jira, which have static notification settings.

### F6. Two-way feedback and action bridge

- **What it is:** Taskify sends user reactions to AgentPulse (`POST /api/v1/tasks/{id}/feedback`). It accepts signed callbacks from AgentPulse (`POST /api/v1/webhooks/agentpulse`) when a user clicks "Mark done" or "Snooze 2h" in a notification.
- **Why it helps:** Users act on a task from Slack or email, and do not have to open Taskify. Each reaction becomes training data for the scoring.

### F7. Admin review of learned tuning

- **What it is:** Taskify endpoints that are proxies for the AgentPulse rules, preferences, digests, and M38 learning suggestions. With them, a workspace admin can approve or reject score adjustments.
- **Why it helps:** The system adapts to how a team works, but only in a score limit of ±20, and only after a person approves. Nothing changes silently.

### F8. Operability

- **What it is:** `/healthz`, `/readyz`, Prometheus `/metrics`, OpenTelemetry traces that follow a request from the API through the outbox to AgentPulse, and a circuit breaker on the AgentPulse client.
- **Why it helps:** When a notification is late, one trace shows where it stopped. Dashboards show the outbox backlog and the dead-letter counts before users see a problem.

## Layer 2: Agentic task plane

These features come from [agentic.md](archive/agentic.md). Agents react to task events and ask a language model what to do. They act only through a fixed list of typed Go tools.

### How agents are kept safe

| Tier | Examples | What happens |
| --- | --- | --- |
| Tier 1: autonomous | Add labels, improve a description, set an effort estimate, write a draft comment, link a dependency | The server applies the change immediately, and records it in the `agent_metadata` of the task |
| Tier 2: approval required | Change priority, change assignee, move a due date, archive | The server stores the change as a proposal. The user gets an AgentPulse notification with Approve and Reject actions. Nothing changes until the user approves. |

The model never touches the database. It can only request one of the registered tools. The server validates each request against a schema before it runs.

### A1. Triage agent

- **Trigger:** A person creates or updates a task.
- **What it does:** It takes a short task, for example "fix checkout crash on staging", and writes a structured description. It adds labels (`bug`, `backend`) and estimates the effort in minutes. If a matching active blocker exists, it links the task to it. It also recommends a priority.
- **Why it helps:** People can write a task in five words, and still get a task that is complete, easy to find, and routed correctly. The priority recommendation goes into the AgentPulse `priorityHint`. Thus, people see urgent work, also when the author did not mark it as urgent.

### A2. Blocker and stale-task investigator

- **Trigger:** A task moves to `blocked`, or stays `in_progress` for 48 hours with no comments.
- **What it does:** It reads the comments and dependencies to find what the task waits for. It writes a short "Blocker Resolution Brief". It sends the owner of the blocker an escalated notification with a one-click "Unblock and set In Progress" action.
- **Why it helps:** Usually, blocked work stops because the person who can repair it does not know about it. This agent closes that gap without a stand-up meeting.

### A3. Task decomposer

- **Trigger:** A `/decompose` comment, or `POST /api/v1/tasks/{id}/decompose`.
- **What it does:** It divides a high-level requirement into small child tasks. It records which child tasks depend on which, and makes a dependency graph with no cycles. A downstream assignee gets a notification only when the upstream tasks are complete.
- **Why it helps:** Planning takes less time, and nobody gets a message about work that they cannot start yet.

### A4. Cognitive load gatekeeper and digest writer

- **Trigger:** A new assignment, and a morning schedule.
- **What it does:** It examines the current load of the assignee. For example, the assignee can already have three `p1_critical` tasks in progress, while the new task is not critical. Then the agent moves the notification to the digest of the assignee, with the note "Deferred to avoid context switching". Each morning, it writes a brief: the three most important items, the approvals that wait, and the tasks that became unblocked.
- **Why it helps:** It protects the focus of the busiest people. It replaces a disorganized inbox with one summary in order of priority.

### A5. Notification pruning agent

- **Trigger:** A scheduled analysis of the AgentPulse feedback data.
- **What it does:** It looks for patterns, for example "people dismiss comment alerts on `docs` tasks again and again". It then proposes a score change for one event type and label, for example "lower the score of comment alerts on `docs` tasks by 10". It makes a proposal only if these conditions are true: people dismissed or muted half or more of the notifications in the pattern, and there are 5 or more signals from 2 or more users in 30 days. The proposal is a learning suggestion that an admin approves or rejects at AgentPulse. Nothing changes before that decision.
- **Why it helps:** Notification settings improve from real behaviour. Admins review a proposal that is ready, and do not write rules by hand.

## Layer 3: Clients and portability

We added these features after the two source documents. With them, people can use Taskify directly (not only API callers), and more than one programming language can call it.

### C1. Language-neutral contract

- **What it is:** A `contract/` folder that is the only definition of the Taskify API. It holds an OpenAPI file for the REST endpoints, JSON Schemas for the event payloads and the agent tools, and a written list of rules (status transitions, safety tiers, formats). A conformance test suite runs against the server over HTTP, and examines it against the contract.
- **Why it helps:** The CLI, the frontend, and each SDK come from one file, so they do not become different over time. To support a different language, generate a different client. This takes days, and the service does not change.

### C2. Python client SDK

- **What it is:** A typed Python package that calls Taskify. With it, you can create and update tasks, page through lists, add comments, request a decomposition and wait for it, and approve proposals. Its data models come from the contract.
- **Why it helps:**
  - Scripts, data pipelines, notebooks, and Python-based agent workflows can use Taskify without HTTP calls written by hand.
  - Errors are typed. For example, a version conflict comes as a specific exception that holds the current version.
  - It costs approximately two days to build. It costs almost nothing to keep in step, because we generate it again when the contract changes.
- **What it is not:** a second server. We examined a full Python implementation and decided not to build it. We would have had to build and synchronize each transaction, locking rule, worker, and migration two times.

### C3. Command-line tool (`taskctl`)

- **What it is:** One binary to work with Taskify from a terminal. With it, you can create, list, update, and complete tasks, and add comments. You can request a decomposition, and approve or reject agent proposals. Admins can also review learning suggestions and replay failed notifications. The default output is a table that is easy to read. With `--json`, the output is JSON.
- **Why it helps:** Developers manage tasks and stay in the terminal. Scripts and CI jobs can create and close tasks. Operators can quickly examine the dead-letter queue and the agent jobs, without `curl` commands.

### C4. Web frontend

- **What it is:** A browser application. It has a task list and board, and a task detail page (comments, subtasks, dependency graph, and a timeline of what agents did and why). It also has an in-app notification feed, an approvals inbox for agent proposals, the morning brief, and admin pages. The admin pages show learning suggestions, rules, agent run history, and failed notifications. The app is dark by default, with a light theme. Its layout has a left rail and a top bar. You can operate it from the keyboard: a command palette (`Ctrl/Cmd+K`), `C` to add a task, and `G` chords to go between screens. On a phone, it changes to one column.
- **Why it helps:** Most users will never call an API. The frontend also makes the agent layer trustworthy. People can see each agent change with its reasoning. They can approve or reject proposals in one place, and not only from a notification.

## Who benefits

| Person | What changes for them |
| --- | --- |
| Everyday user | A web app for tasks, approvals, and the morning brief. |
| Developer | A terminal tool and a JSON interface for scripts. |
| Python user | A typed SDK for scripts, pipelines, and agent workflows. |
| Future maintainers | A contract from which to generate the SDK for the next language, and a suite that keeps the server in agreement with it. |
| Assignee | Fewer alerts, at better times. Tasks come with a description and labels. A morning brief in place of an inbox. |
| Task creator | Can write a task in one line and let triage add the rest. Gets a message when it is done. |
| Team lead | The system escalates blocked and stale work automatically. It divides large tasks into smaller tasks, with dependencies. |
| Workspace admin | Reviews tuning suggestions, and does not have to maintain notification schemes. The system records each agent action. |
| On-call engineer | Metrics, traces, and a dead-letter queue for each item that the system could not deliver. |

## Out of scope

- A native mobile app. The web frontend is responsive, but there is no iOS or Android client.
- A second server implementation in Python or in a different language. Other languages get a client SDK.
- SDKs for languages other than Python. With the contract, they are cheap to add. None is planned yet.
- Changes to AgentPulse. Taskify integrates with the AgentPulse contract that exists.
- Agents that run arbitrary code or call external systems. They can call only the registered Taskify tools.
- High-impact changes without a person. Tier 2 actions always wait for a person.

## Glossary

| Term | Meaning |
| --- | --- |
| AgentPulse | The `agentic-notification` platform that scores, routes, deduplicates, and batches notifications |
| Outbox | A database table of events that wait to be sent. The same transaction as the change that caused them writes them |
| Idempotency key | A stable identifier for an event. If you send the event two times, the effect is the same as one time |
| Attention budget | A limit for each user in AgentPulse on the number of immediate notifications in a period |
| Digest | A scheduled batch of lower-priority notifications |
| `payloadMatch` rule | An AgentPulse rule that routes a notification from the fields in its payload |
| M38 learning suggestion | An AgentPulse proposal to adjust the scoring. AgentPulse makes it from user feedback, and applies it only after admin approval |
| HITL | Human in the loop: a person approves the proposal of an agent before it has an effect |
| DAG | Directed acyclic graph: tasks linked by "blocked by" relationships, with no circular dependencies |
| Contract | The language-neutral definition of the Taskify API, events, tools, schema, and rules, kept in `contract/` |
| OpenAPI | A standard file format that describes a REST API. You can generate clients and documentation from it |
| Conformance suite | Tests that run against the Taskify server over HTTP, and examine it against the contract |
| SDK | A library that wraps the API for one programming language. Callers use functions and typed objects, not raw HTTP |
| Tool | A typed Go function that an agent can request, for example `UpdateTaskAttributes` |
