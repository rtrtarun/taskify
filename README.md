# Taskify

[![CI](https://github.com/rtrtarun/taskify/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rtrtarun/taskify/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/rtrtarun/taskify?sort=semver)](https://github.com/rtrtarun/taskify/releases/latest)
![Go](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
[![Container](https://img.shields.io/badge/container-ghcr.io-2496ED?logo=docker&logoColor=white)](https://github.com/rtrtarun/taskify/pkgs/container/taskify)
![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-traces-425CC7?logo=opentelemetry&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-metrics-E6522C?logo=prometheus&logoColor=white)
![Ollama](https://img.shields.io/badge/LLM-Ollama%20or%20OpenAI--compatible-000000?logo=ollama&logoColor=white)
![Coverage gate](https://img.shields.io/badge/coverage%20gate-90%25-brightgreen)
[![License](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)

> **Tasks change all day. People should hear about the ones that matter.** Taskify is a multi-tenant task service. It gives each notification decision to **AgentPulse**. It also runs optional AI agents that tidy tasks, while a person stays in control.

Status (2026-12-06): releases R1, R2, and R3 are complete, and all five agents are built. R1 is the attention-aware task service (M0 to M4). R2 is the agentic plane (M5 to M11, and the AgentPulse alignment). R3 is the clients (M12 to M15: the contract and conformance suite, the CLI, the web frontend, and the Python SDK). The AgentPulse contract is agreed with AgentPulse, but so far it ran only against a mock. This README tells you [what is verified and what is not](#roadmap-and-known-issues).

---

## Table of contents

1. [About the project](#about-the-project)
2. [Key features](#key-features)
3. [Tech stack](#tech-stack)
4. [Project structure](#project-structure)
5. [Getting started](#getting-started)
6. [Usage examples](#usage-examples)
7. [Agents and local models](#agents-and-local-models)
8. [API](#api)
9. [Operations](#operations)
10. [Testing](#testing)
11. [Documentation map](#documentation-map)
12. [Roadmap and known issues](#roadmap-and-known-issues)
13. [Contributing](#contributing)
14. [License](#license)
15. [Acknowledgements and support](#acknowledgements-and-support)

---

## About the project

### What it does

Taskify records what happens to a task. AgentPulse decides who gets a message, when, and on which channel. Thus, people get one alert for the important thing, not twenty alerts for all things. One PostgreSQL transaction writes each task change together with its notifications (a transactional outbox). A background relay then delivers the notifications. The API never waits for AgentPulse. If AgentPulse is down, the notifications are late, but none are lost.

Optional AI agents work on tasks in the background. There are five agents:

- The triage agent adds labels, a description, an estimate, and links to new tasks.
- The decomposer divides a task into subtasks.
- The blocker agent chases work that stopped.
- The digest agent writes the morning brief of each person.
- The learning agent proposes changes to notification scores.

Each important change waits until a person approves it.

```mermaid
flowchart LR
    client["Client: CLI, web, scripts"] -->|"REST /api/v1"| api["HTTP API"]
    api -->|"one transaction"| pg[("PostgreSQL: tasks, outbox, agent jobs")]
    sched["Deadline scheduler"] --> pg
    relay["Outbox relay"] -->|"claim rows"| pg
    relay -->|"/v1/notify"| ap["AgentPulse"]
    ap -->|"Slack, email, in-app"| user["People"]
    user -->|"Mark done, Snooze, Approve"| ap
    ap -->|"signed webhook"| api
    runtime["Agent runtime"] -->|"claim jobs"| pg
    runtime -->|"tool calls"| llm["Model: Ollama or hosted"]
```

- **Write path:** A request changes a task. In the same transaction, it adds one outbox row for each notification.
- **Relay:** The relay claims rows with `FOR UPDATE SKIP LOCKED`, sends them, and retries with backoff. After 10 failures, it moves a row to dead letter. Each notification has a deterministic idempotency key, so AgentPulse never delivers a resend two times.
- **Scheduler:** The scheduler writes `task.due_soon` and `task.overdue` reminders. Any number of replicas can run it.
- **Webhook:** When a person acts on a notification, AgentPulse calls Taskify, and Taskify applies the action.
- **Agents:** A change by a person adds agent jobs in the same transaction. The agent runtime runs each job with a model. A tool registry examines each action that the model asks for. Changes that need approval wait as proposals. A person decides them through the API or a notification.

**The rule that never changes:** The model never touches the database. It can only ask for a registered tool. Typed Go code decides if the request runs, and how. The tenant and the task scope come from the job row, never from the model output. A change by an agent never starts more agent work.

### Why it is useful

Most task managers send all notifications to all persons, and people learn to ignore them. Taskify sends one clear event for each change. AgentPulse then applies budgets, digests, and learned preferences. Thus, an urgent blocker still interrupts a person, but a label change waits for the digest. The agents do the clerical work (labels, estimates, dependencies) for people. But each important change, for example a priority change, waits until a person approves it.

---

## Key features

**Tasks**
- Tasks in the scope of a tenant, with status, priority, assignee, watchers, labels, comments with `@mentions`, due and reminder times, and optimistic concurrency through `version` and `ETag`
- Dependencies between tasks, with cycle checks. When the last blocker of a task is completed or archived, the server releases the task
- Subtasks, listed with their dependency links
- Soft archive and restore. A permanent delete also removes the pending notifications and the morning briefs that name the task

**Notify**
- A transactional outbox: no lost or duplicated notifications, also after crashes and AgentPulse outages
- Deadline reminders (24 hours and 1 hour before, then overdue) from a scheduler that is safe to run on each replica
- Default AgentPulse routing rules for each workspace, feedback forwarding (`acted`, `dismissed`, `snoozed`, `muted`), and signed webhooks without duplicates for "Mark done", "Snooze", "Unblock", "Approve", and "Reject"
- A load gatekeeper: when the assignee has too much work, it keeps a non-critical assignment for the digest of the assignee. Also, a self-service contact (`PUT /me/contact`) that Taskify sends to AgentPulse

**Agents**
- A job queue that the task transaction writes, without duplicates for each task version, with leases, retry backoff, and crash recovery
- An OpenAI-compatible model client (Ollama, vLLM, hosted models) with tool calling, timeouts, and backoff
- A tool registry that refuses unknown tools, arguments that are not valid, and tasks outside the scope of the job. It uses a JSON Schema validator from the standard library only
- Human-in-the-loop approval: proposals wait for the assignee, the creator, or an admin. That person can approve or reject from the API or from the notification
- The **triage agent**: labels from the vocabulary of the workspace, descriptions, estimates, dependency links, and priority recommendations
- The **decomposer**: divides a task into subtasks with dependencies, on request through `POST /tasks/{id}/decompose` or a `/decompose` comment
- The **blocker agent**: examines a task that is manually blocked or stale, and writes a draft comment. It can propose a reassignment or a new due date. It tells the owners of the open blocking tasks with a `task.escalated` event
- The **digest agent**: writes the morning brief of each person. You read it through `GET /me/brief`, and it also goes out as a `digest.morning_brief` notification
- The **learning agent**: reads the feedback analytics of AgentPulse each week. It proposes a score change for a pattern of dismissed or muted notifications. An admin decides at AgentPulse
- Off by default at two levels: for each process (`AGENTS_ENABLED`) and for each workspace. Each action needs approval until an admin changes that setting

**Operate**
- Health and readiness endpoints, Prometheus metrics, JSON logs with request and trace IDs, and OpenTelemetry traces. A trace goes from the request through the outbox to AgentPulse, and through each agent run
- Graceful shutdown. Any number of replicas, which coordinate only through PostgreSQL
- Automatic releases with semantic versions: binaries for Linux, macOS, and Windows, and a multi-arch container image

---

## Tech stack

| Area | Technology |
| --- | --- |
| Service | Go 1.26, `chi` router, `pgx` v5 |
| Database | PostgreSQL 16, plain SQL migrations (`golang-migrate`) |
| Notifications | AgentPulse (`agentic-notification`) over HTTP, with a mock for tests |
| Agents | OpenAI-compatible chat completions with tool calling; Ollama (`qwen2.5-coder:7b`, `llama3.1:8b`) locally |
| Auth | JWT (HS256 or RS256), HMAC-signed webhooks |
| Observability | Prometheus `client_golang`, OpenTelemetry tracing (OTLP/HTTP), `log/slog` JSON logs |
| Tests | `go test -race` against PostgreSQL, a 90% coverage gate, `golangci-lint` |
| Ops | Docker, Docker Compose, GitHub Actions, GoReleaser, GitHub Container Registry |

We keep the dependencies few, on purpose. Tool argument validation uses only the standard library.

---

## Project structure

```text
.
├── cmd/
│   ├── taskify/              The server
│   ├── mock-agentpulse/      A recording AgentPulse stand-in for local runs and tests
│   ├── mock-llm/             A scripted model endpoint for the conformance suite and local runs
│   └── devtoken/             Prints a signed development JWT
├── internal/
│   ├── domain/               Tasks, events, dependencies, agent jobs: rules with no I/O
│   ├── service/              Use cases; one transaction per state change
│   ├── repository/           Interfaces, PostgreSQL and in-memory stores, shared conformance tests
│   ├── api/                  HTTP handlers, auth, webhook, error mapping
│   ├── worker/               Outbox relay, deadline scheduler, cleanup
│   ├── agent/                Agent runtime and the five agents
│   │   ├── llm/              Model client and scripted mock
│   │   └── tools/            Tool registry, schema validator, and the agents' tools
│   ├── agentpulse/           AgentPulse client and circuit breaker
│   ├── observability/        Metrics and tracing
│   ├── config/               Environment configuration
│   └── app/                  Wiring shared by the server and end-to-end tests
├── contract/                 The OpenAPI document, event and tool schemas, rules, and conformance fixtures
├── migrations/               SQL migrations, shipped with every release
├── tests/
│   ├── conformance/          Black-box runner that plays the fixtures against a server
│   ├── e2e/                  End-to-end tests
│   ├── bench/                Benchmarks
│   └── mockagentpulse/       The mock AgentPulse
├── tools/nextversion/        Picks the next version from commit messages
└── docs/                     Features, architecture, milestones, plans, releasing
```

---

## Getting started

### Prerequisites

| Tool | Version | Needed for |
| --- | --- | --- |
| Go | 1.26 | Build and test |
| Docker with Compose | a recent version | PostgreSQL, the mock AgentPulse, and optionally Ollama |
| `make` | optional | Shortcuts. Without it, run the commands in the [Makefile](Makefile) directly |

### Install

```bash
git clone https://github.com/rtrtarun/taskify.git
cd taskify
```

You can also run a release without a build:

```bash
docker pull ghcr.io/rtrtarun/taskify:latest
```

Each [GitHub release](https://github.com/rtrtarun/taskify/releases) has binaries for Linux, macOS, and Windows.

### Run locally

```bash
docker compose up -d --build                  # PostgreSQL, a mock AgentPulse, Taskify
make migrate-up                               # apply migrations to the compose database
curl localhost:8080/healthz                   # {"status":"ok","version":"dev"}
```

The compose database is on host port **5433**, so it does not conflict with a local PostgreSQL on 5432. The mock AgentPulse on port 9090 records each call. `GET localhost:9090/_mock/requests` shows the calls.

### Configure

All settings are environment variables. In development, Taskify also reads a `.env` file. If a setting is missing or not valid, start-up stops with a message that names each problem.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL connection string |
| `PUBLIC_BASE_URL` | required | The external address of Taskify, used in notification action links |
| `APP_BASE_URL` | none | The address of the web app. When it is set, each notification about a task has a "View" link to `{APP_BASE_URL}/tasks/{id}`, and the morning brief has a link to `{APP_BASE_URL}/brief`. When it is not set, no notification has a view link |
| `AGENTPULSE_BASE_URL` | required | AgentPulse API |
| `AGENTPULSE_API_KEY` | required | Sent to AgentPulse as a bearer token |
| `AGENTPULSE_WEBHOOK_SECRET` | required | HMAC key for AgentPulse callbacks |
| `ENV` | `production` | `development` accepts identity headers and makes the JWT key optional |
| `PORT` | `8080` | HTTP port |
| `JWT_ALGORITHM` | `HS256` | `HS256` or `RS256` |
| `JWT_SECRET` / `JWT_PUBLIC_KEY` | required in production | Token verification key (PEM for RS256) |
| `TRUSTED_GATEWAY_CIDRS` | empty | Address ranges that can send identity headers in place of a token. Taskify uses the TCP peer address to decide |
| `CORS_ALLOWED_ORIGINS` | empty | Browser origins that can call the API when a different origin serves the web frontend, for example `https://app.example.com`. A comma-separated list, with no `*` |
| `OUTBOX_WORKERS` | `8` | Concurrent sends for each replica |
| `OUTBOX_BATCH_SIZE` | `100` | Rows claimed at one time |
| `OUTBOX_POLL_INTERVAL` | `200ms` | Relay poll period |
| `OUTBOX_MAX_ATTEMPTS` | `10` | Attempts before a dead letter |
| `OUTBOX_LEASE` | `60s` | If a claimed row is not settled in this time, the relay tries it again |
| `OUTBOX_RETRY_MAX_DELAY` | `60s` | The maximum random backoff between attempts to send a row. The conformance target makes it lower |
| `SCHEDULER_INTERVAL` | `1m` | Deadline scan period |
| `RATE_LIMIT_RPS`, `RATE_LIMIT_BURST` | `20`, `40` | Request rate for each user, for each replica |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | empty | Exports traces over OTLP/HTTP. Other `OTEL_*` variables apply |
| `AGENTS_ENABLED` | `false` | Runs the agent runtime in this process. Each workspace must also turn on agents in its agent settings. |
| `AGENT_WORKERS` | `4` | Concurrent agent jobs for each replica |
| `AGENT_MAX_TURNS` | `6` | Model turns for each job run |
| `AGENT_MAX_ATTEMPTS` | `3` | Failed runs before a job fails |
| `DIGEST_BRIEF_HOUR_UTC` | `8` | The hour (UTC, 0 to 23) from which Taskify queues the morning brief of each person, in workspaces that have the digest agent on. There is no time zone for each user |
| `DIGEST_LOAD_THRESHOLD` | `3` | The number of in-progress `p1_critical` tasks at which a non-critical assignment goes to the digest of the assignee, and does not interrupt them (in workspaces that have the digest agent on) |
| `LLM_BASE_URL` | required with agents | OpenAI-compatible API root, for example `http://localhost:11434/v1` |
| `LLM_MODEL` | required with agents | Model name, for example `qwen2.5-coder:7b` |
| `LLM_API_KEY` | empty | Bearer token. Keep it empty for a local Ollama |
| `LLM_TIMEOUT` | `30s` | Limit for each model call |

---

## Usage examples

Compose runs Taskify with `ENV=development`, which accepts identity headers in place of a token:

```bash
H='-H X-Tenant-ID:tenant_dev -H X-User-ID:usr_admin -H X-User-Role:admin -H Content-Type:application/json'

# A workspace, then a task in it.
curl -X POST localhost:8080/api/v1/workspaces $H -d '{"id":"ws_core","name":"Core"}'
curl -X POST localhost:8080/api/v1/tasks $H \
  -d '{"workspace_id":"ws_core","title":"Fix checkout crash","priority":"p1_critical","assignee_id":"usr_bob"}'
curl localhost:8080/api/v1/tasks $H

# Turn agents on for the workspace, with approval still required for every action.
curl -X PATCH localhost:8080/api/v1/workspaces/ws_core/settings $H \
  -d '{"agent_settings":{"agents_enabled":true}}'

# Read a proposal and approve it.
curl localhost:8080/api/v1/agent-jobs/<job-id> $H
curl -X POST localhost:8080/api/v1/agent-jobs/<job-id>/apply $H
```

To use a token, run `make dev-token ARGS="-tenant tenant_dev -user usr_bob -role member"`. It prints a signed development JWT for `Authorization: Bearer <token>`.

---

## Agents and local models

By default, agents are off at two levels. The process needs `AGENTS_ENABLED=true`, and each workspace needs `agents_enabled` in its agent settings (`PATCH /api/v1/workspaces/{id}/settings`). Then each agent action still waits for approval, until the workspace also turns `require_hitl_for_all` off.

Agents talk to any OpenAI-compatible endpoint with tool calling. Locally, that is [Ollama](https://ollama.com) with `qwen2.5-coder:7b` or `llama3.1:8b`. There are two ways to run it:

```bash
# 1. Ollama in Docker. The first start downloads the model (about 5 GB) into a volume.
AGENTS_ENABLED=true docker compose --profile ollama up -d --build

# 2. An Ollama already running on your machine, reused from the container.
ollama pull qwen2.5-coder:7b
AGENTS_ENABLED=true LLM_BASE_URL=http://host.docker.internal:11434/v1 docker compose up -d --build
```

Outside Docker, set `LLM_BASE_URL` to `http://localhost:11434/v1`. A hosted model works in the same way, with its own base URL, model name, and `LLM_API_KEY`. To change the model, change only the configuration.

| Agent | Runs when | Can do immediately | Needs approval |
| --- | --- | --- | --- |
| Triage | A person creates or edits a task | Labels, description, estimate, dependency links | Priority changes |
| Decomposer | `POST /tasks/{id}/decompose`, or `/decompose` in a comment | Subtasks and their dependencies, because a person asked for them | All changes, while the workspace requires approval for all |
| Blocker | A person blocks a task, or a task is `in_progress` with no change for 48 hours | A comment with a suggested next step, dependency links, and a `task.escalated` event to the owners of open blockers | A reassignment of the task, or a change to its due date |
| Digest | Each morning from `DIGEST_BRIEF_HOUR_UTC`, for each person with work to report | The brief. It gives the model no tools | Nothing |
| Learning | One time each week, for each tenant | Submits a suggestion to AgentPulse | An admin decides at AgentPulse, one time |

---

## API

All routes are under `/api/v1`, and all routes except the webhook need authentication. [contract/openapi.yaml](contract/openapi.yaml) describes each path, parameter, and response. Field names are snake_case, and timestamps are RFC 3339 in UTC.

| Method and path | Purpose |
| --- | --- |
| `POST /tasks` | Create a task in a workspace that exists |
| `GET /tasks` | List: `assignee_id`, `status`, `priority`, `id_prefix`, `limit` (1 to 200), `cursor`. Archived tasks show only with `status=archived` |
| `GET /tasks/{id}` | A task with its recent comments |
| `PATCH /tasks/{id}`, `PUT /tasks/{id}` | Update. Needs the version in `If-Match` or in the body |
| `POST /tasks/{id}/complete` | Mark done. Taskify reports an optional `{"notification_id": …}` to AgentPulse as acted |
| `DELETE /tasks/{id}` | Archive |
| `POST /tasks/{id}/restore` | Restore an archived task |
| `DELETE /tasks/{id}?permanent=true` | Delete permanently, with the notifications of the task and the morning briefs that name it (admin) |
| `POST /tasks/{id}/comments` | Add a comment. The persons in `@username` mentions get a notification |
| `POST /tasks/{id}/decompose` | Ask the decomposer to divide a task. The answer is `202` with the agent job, or `409 agent_disabled` when the agent is off |
| `GET /tasks/{id}/subtasks` | The children of the task, with their dependency links |
| `GET /tasks/{id}/dependencies` | The tasks that the task waits on, and the tasks that wait on it |
| `POST /tasks/{id}/dependencies` | Make the task wait on `{"depends_on": "<task id>"}`. Needs the version in `If-Match` or in the body. A `todo` task becomes `blocked` (reason `dependency`) until the other task is completed or archived. A link that would close a loop gets `409 dependency_cycle`, and a link to the task itself gets `422` |
| `DELETE /tasks/{id}/dependencies/{depends_on}` | Remove a link. Needs the version in `If-Match`. When no open link is left, the dependency block goes |
| `GET /tasks/{id}/agent-runs` | The agent jobs about the task, each with its model turns |
| `POST /tasks/{id}/feedback` | Send `acted`, `dismissed`, `snoozed` (with `duration`), or `muted` to AgentPulse |
| `POST /workspaces` | Create a workspace and register its default AgentPulse rules (admin) |
| `GET`, `PATCH /workspaces/{id}/settings` | Read or change the name and `agent_settings` of a workspace (admin) |
| `POST /workspaces/{id}/bootstrap-rules` | Register the missing default rules. It is safe to repeat (admin) |
| `GET /admin/learning/suggestions` | AgentPulse scoring suggestions, in snake_case (admin) |
| `POST /admin/learning/suggestions/{id}/decision` | `{"decision": "approve" \| "reject"}` (admin) |
| `GET /agent-jobs` | The agent jobs that you can see, newest first: `status`, `task_id`, `agent_type`, `limit`, `cursor`. `status=awaiting_approval` is the approvals inbox |
| `GET /agent-jobs/{id}` | An agent job: status, proposed actions, result. All members can see a job on a task. Only its person and admins can see a morning brief. Only admins can see a tenant-wide job. All other requests get `404` |
| `POST /agent-jobs/{id}/apply` | Approve the proposals of a job (the assignee of the task, its creator, or an admin). The answer is `409` if the task changed after the proposal (`stale_version`), or if the job has the opposite decision |
| `POST /agent-jobs/{id}/dismiss` | Reject the proposals of a job. Nothing changes |
| `GET /me` | The user, tenant, and role of the caller |
| `GET /me/brief` | The most recent morning brief of the caller, or `404` when there is none |
| `GET`, `PUT /me/contact` | The contact of the caller for AgentPulse: `email`, `slack_user_id`, `phone`. A field that is not sent stays the same, and `null` clears it. Taskify sends each change to AgentPulse |
| `GET /admin/outbox` | The outbox rows of the tenant, newest first. `status=dead_letter` lists the rows that the relay will not try again (admin) |
| `POST /admin/outbox/{id}/replay` | Return a dead-letter row to `pending` (admin) |
| `GET /events` | Live updates as Server-Sent Events: `task.changed` and `agent_job.changed` notices for the tenant of the caller. Send the token in the `Authorization` header, never in the URL. One stream for each `session` value: a new stream closes the old one. See below |
| `POST /webhooks/agentpulse` | AgentPulse callbacks, authenticated by signature |

The original `/tasks/` routes still work, and use the same handlers.

**Concurrency.** Each task response has `ETag: "<version>"`. An update without a version gets `428`. An update with a stale version gets `409`, with the current version in `error.details.current_version`.

**Errors** all have one shape: `{"error": {"code": "…", "message": "…", "details": {…}}}`. Input that Taskify cannot parse gets `400`. A rule violation gets `422`. A missing task (also a task of a different tenant) gets `404`.

**Webhook signing.** AgentPulse sends `X-AgentPulse-Timestamp` (Unix seconds) and `X-AgentPulse-Signature`. The signature is the hex HMAC-SHA256 of `<timestamp>.<raw body>`, with `AGENTPULSE_WEBHOOK_SECRET` as the key. Taskify refuses timestamps that are more than 5 minutes from now. The body names the `action` (`complete`, `snooze`, `unblock`, `approve`, or `reject`), `tenantId`, `userId`, and the `taskId` (complete, snooze, unblock) or `jobId` (approve, reject). It can also have `notificationId`, `duration`, and `callbackId`. A retry of one click has the same `callbackId`, and changes nothing. If a callback without a `callbackId` comes again, Taskify recognises it by its signature.

**Live updates.** `GET /api/v1/events` starts with `retry: 3000` and a `ready` event, and sends a `: ping` comment line every 15 seconds. An event tells what changed (a task ID and version, or an agent job ID and status), never its content: the client reads the data again through the API. PostgreSQL triggers send the notices with `NOTIFY` when each transaction commits (migration `000011`), and each replica listens on one database connection of its own, in addition to the pool. The server ends a stream after 30 minutes (`closed` with `expired`), so that the client connects again with a current token. A proxy in front of Taskify must not buffer `text/event-stream` responses (Taskify sends `X-Accel-Buffering: no` for nginx), and its idle timeout must be longer than 15 seconds. There are no new environment variables. The web app keeps polling as a fallback when the stream stops.

**Tenant IDs** must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` exactly as sent (never trimmed, case-sensitive). Taskify refuses `default`, as AgentPulse requires.

---

## Operations

| Endpoint | Purpose |
| --- | --- |
| `GET /healthz` | The process is up. Reports its version |
| `GET /readyz` | `503` while Taskify cannot connect to PostgreSQL |
| `GET /metrics` | Prometheus metrics. It has no authentication, so limit access to it at the network edge |

| Metric | Labels |
| --- | --- |
| `taskify_http_request_duration_seconds` | `route`, `method`, `status` |
| `taskify_outbox_pending_rows` | none; queried at scrape time |
| `taskify_outbox_dispatch_duration_seconds` | `event_type`, `outcome` |
| `taskify_outbox_dlq_total` | `event_type` |
| `taskify_feedback_forwarded_total` | `signal` |
| `taskify_agent_jobs_skipped_total` | `agent_type`, `reason` |
| `taskify_agent_job_duration_seconds` | `agent_type`, `outcome` |
| `taskify_agent_llm_tokens_total` | `agent_type`, `direction` |
| `taskify_agent_proposals_total` | `agent_type`, `decision` |

**Tracing.** Taskify continues an incoming W3C `traceparent`, or starts a trace. It stores the trace with each outbox row and agent job. It uses the trace again when it calls AgentPulse or runs the job. Thus, one trace goes from the request of the client to the notification, and through the model calls of the agent. Logs are JSON, and have `request_id` and `trace_id`. Taskify exports spans when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.

**Shutdown.** On `SIGTERM` or interrupt, Taskify stops accepting requests. It lets the current requests and sends finish, returns the running agent jobs to the queue, and exits. If the process is killed, other replicas take the claimed outbox rows and agent jobs again when their lease expires. AgentPulse removes the duplicates of each resend.

**Migrations.** The server does not apply migrations. Apply them before you start a new version: run `make migrate-up`, or use the SQL files in `migrations/`. These files are also in each release archive, and at `/migrations` in the container image.

**Releases** are automatic. CI gives each merge to `main` that passes a version from its Conventional Commit messages, a tag, and a publication. See [docs/releasing.md](docs/releasing.md).

---

## Testing

```bash
go test ./...                       # unit tests; PostgreSQL tests are skipped
DATABASE_URL=postgres://taskify:taskify@localhost:5433/taskify?sslmode=disable \
  go test -race ./...               # everything, including PostgreSQL and end-to-end

# Optional: the agent stack against a real model.
LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=qwen2.5-coder:7b go test ./tests/e2e -run TestLLMSmoke -v
```

- Tests that need PostgreSQL make and drop their own database. Thus, they run in parallel and leave nothing. The role in `DATABASE_URL` must have permission to make databases.
- One conformance suite runs each repository behaviour against the in-memory store and against PostgreSQL.
- The race detector needs cgo. If there is no C compiler, run the tests in a container: `docker run --rm --network taskify_default -e DATABASE_URL=postgres://taskify:taskify@postgres:5432/taskify?sslmode=disable -v "$PWD:/src" -w /src golang:1.26 go test -race ./...`
- CI runs vet, `golangci-lint`, the race tests, and a gate that requires 90% coverage in `domain`, `service`, `worker`, and `api`. No test in CI needs a model: a scripted mock tests the agents.

---

## Documentation map

| Document | Covers |
| --- | --- |
| [docs/features.md](docs/features.md) | What Taskify does, and why |
| [docs/architecture.md](docs/architecture.md) | How it is built: flows, data model, state machines, decisions |
| [docs/milestones.md](docs/milestones.md) | The remaining work (nothing in the code) and the planned work |
| [docs/implementation/](docs/implementation/README.md) | Open tasks, open decisions, and the rules for contributors |
| [docs/releasing.md](docs/releasing.md) | Versions and releases |
| [docs/benchmarks.md](docs/benchmarks.md) | Measured latency |
| [docs/archive/](docs/archive/README.md) | Finished milestones and tasks, departures from the architecture, and the original proposals |

All documentation is in [ASD-STE100](https://www.asd-ste100.org/) Simplified Technical English (rule 14 in [docs/implementation/README.md](docs/implementation/README.md)).

---

## Roadmap and known issues

**Done:** R1 (M0 to M4), R2 (M5 to M11 and the AgentPulse alignment), and R3. R3 has M12 (an OpenAPI document, event and tool schemas, and a black-box conformance suite), M13 (the `taskctl` CLI), M14 (the web frontend, with a demo build that runs on GitHub Pages without a server), and M15 (the Python SDK in `sdk/python`).

**Next** (details in [milestones.md](docs/milestones.md)):

1. **Real AgentPulse check** (M0-07), when AgentPulse ships its `/v1/` API.
2. **Select an identity provider** (owner action O2). Until then, `taskctl login` and the web sign-in accept a development token.

Planned next (not scheduled): an inspector drawer, an approvals split-pane, keyboard task actions, an endpoint for a person to add a dependency, quiet hours and mutes, live updates over Server-Sent Events, public SDK wheels at v1.0, and SDKs for other languages. See [docs/milestones.md](docs/milestones.md).

**Known issues**

- **The AgentPulse contract is agreed, but it did not run against AgentPulse yet.** Taskify follows the `/v1/` API that AgentPulse builds in its milestone 40 ([docs/blockers.md](docs/blockers.md)). Until slices 40a to 40d ship, the client ran only against the mock AgentPulse in this repository. The mock enforces the agreed rules. Task M0-07 runs the client against the real AgentPulse.
- **The agents did not run against a real model in CI.** `TestLLMSmoke` tests one model. Run it locally before you depend on a specific model.
- There is no endpoint for a person to add a dependency. Agents and the service can add one. The API contract (M12) did not add an endpoint.
- An approval from a notification has the permissions of a usual member, because AgentPulse does not send a role. Thus, an admin who is not the assignee or the creator must use the API.
- No identity provider is selected (the owner deferred this decision). Development uses tokens from `cmd/devtoken`, signed locally.

---

## Contributing

Contributions are welcome. This is the short version. The full rules are in [docs/implementation/README.md](docs/implementation/README.md).

1. Make a branch from `main` (`feature/<topic>` or `fix/<topic>`).
2. [docs/architecture.md](docs/architecture.md) is the authority. Record each departure from it in section 8 of the implementation README.
3. Use one transaction for each state change. The tenant always comes from the request context. Dependencies go api → service → domain.
4. Add tests, and run `go test -race ./...` against PostgreSQL. Keep the coverage gate green.
5. Open a pull request. Tell what changed, what you ran, and what you could not verify.
6. Write the documentation in [ASD-STE100](https://www.asd-ste100.org/) Simplified Technical English.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), because they decide the next version. They do not have a `Co-Authored-By` trailer.

---

## License

Copyright 2026 Rongali Tulasi Ram Tarun.

Taskify has the [Apache License, Version 2.0](LICENSE). The licence is in each release archive.

Unless you tell us differently, each contribution that you submit for Taskify has the Apache 2.0 licence, as section 5 of the licence states, without additional terms or conditions.

---

## Acknowledgements and support

**Built on** Go, `chi`, `pgx`, `golang-jwt`, the Prometheus and OpenTelemetry Go libraries, GoReleaser, and Ollama. **Works with** [AgentPulse](https://github.com/rtrtarun/agentic-notification), which decides how and when people get notifications.

**Help**

- Questions and bugs: [open an issue](https://github.com/rtrtarun/taskify/issues).
- If something in the docs is not clear, start at the [documentation map](#documentation-map).
- Security problems: open a private security advisory on the repository, not a public issue.

Developed by Rongali Tulasi Ram Tarun.
