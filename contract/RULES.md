# Taskify contract rules

This file gives the rules that a schema cannot express. [openapi.yaml](openapi.yaml) is normative for paths, bodies, and status codes. [events/](events/) is normative for outbox payloads. [tools/](tools/) is normative for the requests that a model can make. This file is normative for all other things that a client, a second server, or a reviewer needs (docs/architecture.md section 9.2). The Go server is the reference implementation.

Each rule names the fixtures in [fixtures/](fixtures/) that encode it. The conformance runner (`tests/conformance`) runs them against any server. `TestRulesCiteFixtures` makes sure that each numbered rule cites a fixture, and that each cited fixture exists. No API call can reach some cases on demand: scheduled briefs and learning, and the blocker agent. For these cases, the rule tells which Go tests cover them.

## 1. Formatting

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R1.1 Timestamps | RFC 3339 in UTC with a `Z` suffix, for example `2026-11-22T09:00:00Z`, with a maximum of six fractional digits. A request can send any offset. The server stores and returns UTC. | `tasks/create.json`, `tasks/update-clears-fields.json` |
| R1.2 IDs | Task, comment, and agent job IDs are UUIDs in lower-case hyphenated form (version 7 for new rows). Workspace IDs are names that an admin selects. | `tasks/create.json` |
| R1.3 Field names | snake_case in the Taskify API, including the admin learning suggestions. The webhook callback and the outbox payloads use the AgentPulse format, in camelCase. (The outbox payloads are the bodies that Taskify sends to AgentPulse. The admin outbox list also shows them.) | `webhooks/complete.json`, `events/task-created.json` |
| R1.4 Unknown fields | Clients ignore response fields that they do not know. The server refuses unknown request fields with `400 invalid_request`. The exception is the webhook callback, because AgentPulse can extend it. | `tasks/validation.json` |
| R1.5 Bodies | One JSON object of 1 MiB or less. A larger body gets `413`. | `tasks/validation.json` |

## 2. Identity and tenancy

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R2.1 Credentials | A bearer JWT, signed with the key of the server (HS256 or RS256), with `sub` (the user), `tenant_id`, `exp`, and an optional `role`. A token that is missing, expired, or signed incorrectly gets `401 unauthorized` with `WWW-Authenticate`. | `auth/*.json` |
| R2.2 Development headers | `X-Tenant-ID`, `X-User-ID`, and `X-User-Role` replace a token only with `ENV=development` or from a trusted gateway address. In all other conditions, the server refuses them with `401`. If a request sends a token, the server uses only the token. | `auth/headers-refused.json` |
| R2.3 Roles | `role: admin` is an admin. All other values are members. These items are admin-only: workspaces, bootstrap-rules, learning suggestions, the outbox, and permanent delete. A member gets `403 forbidden`. | `auth/member-forbidden.json`, `delivery/dead-letter.json` |
| R2.4 Tenant | The tenant comes only from the identity, never from a path, query, or body. Tenant IDs match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, but `default` is not permitted. Tenant IDs are case-sensitive, and the server never trims them. User IDs have 1 to 128 characters from space to tilde, after the server trims them. | `auth/bad-tenant.json` |
| R2.5 Isolation | A task, job, workspace, or outbox row of a different tenant gets `404 not_found`, the same as an unknown ID. A malformed ID also gets `404`. | `tasks/tenant-isolation.json` |

## 3. Versions and conflicts

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R3.1 Version | A task starts at version 1. Each change that alters the task adds 1. A change that alters nothing keeps the version. Reminders, priority recommendations, and agent run records do not change the version. | `transitions/*.json` |
| R3.2 ETag | A response with one task sends `ETag: "{version}"`. The exception is `GET /tasks/{id}`. Its `ETag` is `"{version}.{hash}"`, where the hash is of the body and also covers comments and reminders. This endpoint answers `304` to a matching `If-None-Match`. `If-Match` reads the version before the dot. | `tasks/create.json` |
| R3.3 Expected version | `PUT` and `PATCH` need the expected version in `If-Match` (`"3"`, `W/"3"`, or `3`) or in the `version` field of the body. If the request sends the two, they must agree (`400`). If the request sends neither: `428 version_required`. Complete, restore, and archive accept an optional `If-Match`. | `tasks/update-needs-version.json` |
| R3.4 Conflict | A stale version gets `409 version_conflict` with `error.details.current_version`. Clients load the task again. They never retry without a check. | `tasks/stale-version.json` |
| R3.5 Patch semantics | Only the fields in the request change. `null` clears a nullable field and empties a list. The server refuses `null` for `title`, `description`, `status`, and `priority` (`422`). `PUT` operates as `PATCH`. | `tasks/update-clears-fields.json` |

## 4. Task status

R4.1, the transition matrix. A cell with yes is a permitted transition. A cell with no gets `422 invalid_transition`, and nothing changes. A move to the current status is not a transition: the server returns the task unchanged (`200`, same version). There is one fixture for each cell, `transitions/{from}-to-{to}.json`. It sets the task to the first status and sends `PATCH` with the second.

| From \ To | `todo` | `in_progress` | `blocked` | `completed` | `archived` |
| --- | --- | --- | --- | --- | --- |
| `todo` | unchanged | yes | yes (manual) | yes | yes |
| `in_progress` | yes | unchanged | yes (manual) | yes | yes |
| `blocked` | yes | yes | unchanged | no | yes |
| `completed` | no | yes (reopen) | no | unchanged | yes |
| `archived` | yes (restore) | no | no | no | unchanged |

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R4.2 Side effects | When the task goes into `completed`, the server sets `completed_at`. When the task goes from `completed` back to open work, the server clears it. When the task goes into `archived`, the server sets `archived_at` and keeps `completed_at`. A restore clears `archived_at`. `blocked_reason` has a value only while the task is `blocked`. | `transitions/*.json` |
| R4.3 Actions | `POST /complete` moves the task to `completed` (a repeat changes nothing). `DELETE` archives the task (a repeat changes nothing). `POST /restore` moves `archived` to `todo`, and refuses all other statuses with `422`. | `tasks/complete-archive-restore.json` |
| R4.4 Lists | Lists do not include archived tasks, unless the request has `status=archived`. A fetch by ID returns an archived task. | `tasks/complete-archive-restore.json` |
| R4.5 Block reasons | When a person moves a task to `blocked`, the reason is `manual`, and only a person can remove the block. The server applies `dependency` to a `todo` task that has an open dependency. When the last dependency is completed or archived, the server removes the block and returns the task to its previous status. The server never blocks a task that has started. | `transitions/todo-to-blocked.json` |
| R4.6 Permanent delete | `DELETE ?permanent=true` is admin only. It answers `204` and removes the task, its comments, watchers, dependency links, agent jobs, outbox rows in all statuses, and the morning briefs that name it. `permanent` accepts only `true` and `false`. | `tasks/permanent-delete.json` |
| R4.7 Dependency links | `POST /tasks/{id}/dependencies` makes the task wait on `depends_on`, and `DELETE /tasks/{id}/dependencies/{depends_on}` removes the link. The two need the version of the task, as R3.3 tells. A new link has the effect of R4.5: a `todo` task gets the `dependency` block, as a quiet system change (`task.blocked`, no `bypassDigest`), and a task that has started gets `task.dependency_added` and keeps its status. When the server removes the last open link of a task that has the `dependency` block, it removes the block, with `task.unblocked`. A `manual` block stays. A link that exists already, and the removal of a link that does not exist, change nothing (`200`, same version). A link that closes a cycle gets `409 dependency_cycle`. A link from a task to itself gets `422 validation_failed`. A task of a different tenant gets `404`. `GET /tasks/{id}/dependencies` lists the direct links in the two directions. | `dependencies/*.json` |

## 5. Events and notifications

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R5.1 What raises what | A create with an assignee: `task.created`. A new assignee: `task.assigned`. A change to the title, description, or due date: `task.updated`. A higher priority: `task.priority_escalated`. A move into `blocked`: `task.blocked`. A move into `completed`: `task.completed`. A comment: `task.comment_added`. Other status changes raise no event. docs/architecture.md section 5.6 has the full list. | `events/*.json` |
| R5.2 Recipients | `task.created`, `task.assigned`, reminders, and dependency notices go to the assignee. `task.updated`, `task.priority_escalated`, and `task.blocked` go to the assignee and the watchers. `task.completed` goes to the creator and the watchers. `task.comment_added` goes to the assignee, the watchers, and the persons that the comment mentions (`isMentioned`). The person who did the action never gets a notification about it. There is one outbox row for each recipient. | `events/*.json` |
| R5.3 Routing hints | `priorityHint` maps `p1_critical`, `p2_high`, `p3_medium`, `p4_low` to `critical`, `high`, `medium`, `low`. A manual block, an escalation, and a reopened dependency are at least `high`. `bypassDigest: true` (with the channels `slack`, `email`, `in_app`) applies to `p1_critical` tasks, manual blocks, and escalations. | `events/task-blocked-manual.json` |
| R5.4 Actions | `actionUrls` uses only `complete`, `snooze_2h`, `approve`, `reject`, `unblock`, and `view`. `complete` and `snooze_2h` occur only while the task is open. `view` occurs only when the server has `APP_BASE_URL` (D50). | `events/task-created.json` |
| R5.5 Writes, not calls | A request that changes a task writes its outbox rows in the same transaction. It never calls AgentPulse. The relay delivers the rows after the transaction. | `delivery/*.json` |

R5.6, idempotency keys. AgentPulse keeps one notification for each key and tenant. Thus, a retry never sends a second notification.

| Case | Key | Fixtures |
| --- | --- | --- |
| A change with one recipient | `taskify:{tenant_id}:{task_id}:{event_type}:v{version}` | `events/task-created.json` |
| A change with several recipients | the same, then `:{user_id}` | `events/task-updated-watchers.json` |
| Due soon | `taskify:{tenant_id}:{task_id}:due_soon_24h:{due_at as Unix seconds}`, and `due_soon_1h` | `events/due-soon-and-overdue.json` |
| Overdue | `taskify:{tenant_id}:{task_id}:overdue:{YYYY-MM-DD}` | `events/due-soon-and-overdue.json` |
| Comment | `taskify:{tenant_id}:{task_id}:task.comment_added:{comment_id}`, then `:{user_id}` when there are several recipients | `events/comment-mention.json` |
| Dependency notice | `taskify:{tenant_id}:{task_id}:{event_type}:{blocker_id}:v{blocker_version}` for `task.dependency_added`, `task.dependency_resolved`, and `task.dependency_reopened`. `task.unblocked` uses the first format | `dependencies/notices.json`, `dependencies/unlink.json`, `agents/decompose.json` |
| Approval request | `taskify:{tenant_id}:{task_id}:agent.approval_requested:{job_id}` | `hitl/apply.json` |
| Escalation | `taskify:{tenant_id}:{task_id}:task.escalated:{job_id}:{user_id}` | Go tests only (`internal/agent` blocker tests) |
| Morning brief | `taskify:{tenant_id}:{job_id}:digest.morning_brief` | Go tests only (`internal/agent` digest tests), because a brief runs at a fixed hour |
| Contact | `taskify:{tenant_id}:contact.update:{user_id}`, one row for each person, used again | `delivery/contact.json` |
| Learning suggestion | `taskify:{tenant_id}:{job_id}:learning.suggestion:{hash}` | Go tests only (`internal/agent` learning tests), because the job runs one time each week |

## 6. Delivery

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R6.1 Retries | If a send fails (a `5xx`, `429`, or timeout), the relay tries again with backoff. The wait is the larger of the backoff and the `Retry-After` header of the answer, and `Retry-After` alone never makes it longer than 60 seconds. The row stays `pending`, and `attempts` counts the tries. A `4xx` that is not retryable moves the row to `dead_letter` immediately. | `delivery/retry-then-deliver.json`, `delivery/rate-limited-then-deliver.json` |
| R6.2 Dead letter | After `max_attempts` failed sends (10 by default), the row is `dead_letter`, with `last_error`. | `delivery/dead-letter.json` |
| R6.3 Replay | `POST /admin/outbox/{id}/replay`, from an admin, returns a dead-letter row to `pending` with zero attempts. For a row in a different status, the answer is `409 not_dead_letter`. | `delivery/dead-letter.json` |

## 7. Agents and approval

R7.1, safety tiers. A Tier 1 call runs immediately, and the server records it in the agent metadata of the task. The server stores a Tier 2 call as a proposal, and runs it only when a person approves it. When the workspace has `require_hitl_for_all` (on by default), all calls are Tier 2. The exception is `ProposeNotificationRule`, because its suggestion already waits for an admin at AgentPulse (D54).

| Tool | Tier | Fixtures |
| --- | --- | --- |
| `UpdateTaskAttributes` | 1; 2 when it sets `priority` | `agents/tier1-labels.json`, `agents/tier2-priority.json` |
| `LinkDependencies` | 1 | Go tests only (`internal/agent/tools`) |
| `CreateSubtaskDAG` | 1 (a person asked for it) | `agents/decompose.json` |
| `DraftResolutionComment` | 1 | Go tests only (`internal/agent/tools`) |
| `ReassignTask`, `ShiftDueDate`, `ArchiveTask` | 2 | Go tests only (`internal/agent/tools`) |
| `ProposeNotificationRule` | 1, and an admin decides at AgentPulse | Go tests only (`internal/agent/tools`) |

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R7.2 Scope | A call can change only the task of the job and its direct children, in the tenant of the job. It can name other tasks of the tenant as dependencies. The server refuses arguments that fail the schema of the tool, before anything runs. The model gets one repair turn. A second bad answer fails the job, and nothing changes. | `agents/malformed.json` |
| R7.3 Loop prevention | Agent changes and system changes send notifications to persons, but never queue agent jobs. | `agents/tier1-labels.json` |
| R7.4 Who decides | The assignee of the task, its creator, or an admin. For a job with no task, only an admin. All other persons get `403`. | `hitl/forbidden.json` |
| R7.7 Who sees a job | A job on a task: all members of the tenant. A morning brief: the person that it is for, and admins. A job about the full tenant, for example a learning run: admins only. If the caller cannot see a job, the answer is `404`, the same as for an unknown job. Lists do not include the job, and their paging shows no sign of it (owner, 2026-11-23). | `agents/job-visibility.json`. The brief and tenant-wide kinds are in Go tests (`internal/api` `TestAgentJobVisibility`, the repository suites), because no API call makes them on demand |
| R7.5 Decisions | A repeat of a decision changes nothing (`changed: false`). The opposite decision on a decided job gets `409 already_decided`. A decision before the job waits for one gets `409 not_awaiting_approval`. If the task moved past the base version of the job, an approval gets `409 stale_version`, and the job fails. | `hitl/*.json` |
| R7.6 Decomposition | `POST /tasks/{id}/decompose` answers `202` with the job. While a job is open, the server returns that job again. If agents or the decomposer are off: `409 agent_disabled`. | `agents/decompose.json`, `agents/decompose-disabled.json` |

## 8. Webhooks

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R8.1 Signature | `X-AgentPulse-Signature` is `sha256=` (optional), then the lower-case hex HMAC-SHA256 of `{X-AgentPulse-Timestamp}.{raw body}` with the shared secret. A bad or missing signature gets `401`. | `webhooks/bad-signature.json` |
| R8.2 Freshness | The timestamp must be within 5 minutes of the server clock. If not, the answer is `401`. | `webhooks/stale-timestamp.json` |
| R8.3 Duplicates | If a callback has a `callbackId` that the tenant sent before, or a body and signature that are identical byte for byte, the answer is `200 {"status": "duplicate"}`, and nothing changes. | `webhooks/complete.json` |
| R8.4 Actions | `complete`, `snooze` (`duration`), and `unblock` need `taskId`. `approve` and `reject` need `jobId`. The server sends the matching feedback signal (`acted`, `snoozed`) to AgentPulse one time. | `webhooks/complete.json` |

## 9. Lists and pagination

| Rule | Detail | Fixtures |
| --- | --- | --- |
| R9.1 Cursors | Lists return `next_cursor`. It is opaque, and null on the last page. `limit` is 1 to 200, with a default of 50. Tasks come in order of the most recent update first. Agent jobs and outbox rows come newest first. | `tasks/pagination.json` |
| R9.2 Prefix | `GET /tasks?id_prefix=` matches the tasks whose ID starts with the given lower-case hex prefix. The hyphens are as in the canonical form. | `tasks/id-prefix.json` |

## 10. Errors

R10.1, the status of each error code:

| Status | Codes |
| --- | --- |
| 400 | `invalid_request`: a body that the server cannot parse, an unknown field, a bad query or header |
| 401 | `unauthorized` |
| 403 | `forbidden` |
| 404 | `not_found`, also for an object of a different tenant and for an unknown route |
| 405 | `invalid_request`: a method that the route does not have |
| 409 | `version_conflict`, `already_exists`, `agent_disabled`, `stale_version`, `already_decided`, `not_awaiting_approval`, `not_dead_letter`, `dependency_cycle` |
| 413 | `invalid_request`: a body larger than 1 MiB |
| 422 | `validation_failed`, `invalid_transition` |
| 428 | `version_required` |
| 429 | `rate_limited`, with `Retry-After` |
| 500 | `internal_error`, with no detail |
| 502 | `upstream_error`: AgentPulse failed the call |
| 503 | `upstream_unavailable`: the circuit for AgentPulse is open |

Fixtures: `tasks/validation.json`, `tasks/update-needs-version.json`, `tasks/stale-version.json`, `auth/tokens.json`, `auth/member-forbidden.json`, `agents/decompose-disabled.json`, `hitl/*.json`, `delivery/dead-letter.json`, `dependencies/refusals.json`.

A client makes its decisions from `error.code`. For a code that it does not know, the client uses the status.

## 11. Client rules

These rules apply to each generated client (CLI, frontend, SDK):

1. Clients contain no business rules: no transition checks, no key building, no tier logic.
2. Clients send and read timestamps as RFC 3339. They change a time to local time only to show it.
3. Updates always send the version (`If-Match`). The client shows a `409` to the person, and never retries it silently.
4. Clients accept unknown response fields and unknown error codes.
5. Generate the generated code again from [openapi.yaml](openapi.yaml). Do not edit it by hand.
6. A client uses a live event only as a signal to read the data again through the REST API. It keeps a poll as a fallback for when the stream stops.

## 12. Live updates

R12.1, the event stream. `GET /api/v1/events` sends Server-Sent Events for the tenant of the caller (decisions 14 and 20). The rules are:

- The caller authenticates with the `Authorization` header. The server never accepts a token in the URL.
- The stream starts with `retry: 3000` and the `ready` event (`LiveReady`). A comment line (`: ping`) follows each `heartbeat_seconds`.
- `task.changed` (`LiveTaskChanged`) tells that a task, its comments, or its dependency links changed. `agent_job.changed` (`LiveAgentJobChanged`) tells that an agent job started or changed its status. An event names what changed, never its content. The job events follow the visibility rule of R7.7.
- The server keeps one stream for each session: the `session` query value, or the credential when there is no `session`. A new stream closes the older one with `closed` and the reason `replaced`. The server also ends a stream after 30 minutes (`expired`), when the client cannot read fast enough (`lagging`), and when the server stops (`shutdown`).
- A notice comes only after its transaction commits. The server can drop notices (for example, at `lagging`). Thus, after each `ready`, the client reads again the data that it shows.

No fixture can hold a stream, because the runner sends one request and reads one complete response. The Go tests in `internal/api` (`TestEventStream`) and `tests/e2e` (`TestLiveEvents`) cover these rules.
