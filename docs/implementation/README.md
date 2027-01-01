# Taskify Implementation Plan

This folder divides the open milestones in [milestones.md](../milestones.md) into tasks. Each task is small enough for one implementer (a person or a coding model) at a time. This folder contains no code.

| Document | Answers |
| --- | --- |
| [features.md](../features.md) | What we are building, and why |
| [architecture.md](../architecture.md) | How it is designed. This is the authority for each task below. |
| [milestones.md](../milestones.md) | The delivery order, the deliverables, and the exit criteria of each milestone |
| This folder | Who builds which part, in what order, and how we know that it is finished |
| [releasing.md](../releasing.md) | How merges to `main` get versions, packages, and releases |

Open work:

- M16, the web workspace (F1 to F3): see section 9 below.
- M0-07, the check against a real AgentPulse: see section 2 below.

The finished task lists, the record of what we built, and the documents that we replaced are in [docs/archive](../archive/README.md).

## 1. How the work is classified

### 1.1 By work stream

| Stream | Milestones | What it contains |
| --- | --- | --- |
| Foundation | M0 | Build, tooling, CI, mock AgentPulse, contract check |
| Data and domain | M1, M5 (schema part) | Migrations, Go types, state machine, events, keys |
| Persistence and delivery | M2 | Repositories, `TaskService`, outbox relay, scheduler, AgentPulse client |
| HTTP surface | M3, M6 (endpoints), M12 (list endpoints) | Router, auth, handlers, webhook, admin proxies |
| Operations | M4 | Health, metrics, tracing, shutdown, benchmarks |
| Agent engine | M5, M6 | Job queue, LLM client, tool registry, runtime, approval flow |
| Agents | M7 to M11 | Triage, decomposer, blocker, digest, learning |
| Contract | M12 | OpenAPI, schemas, fixtures, conformance runner |
| Clients | M13, M14, M15 | CLI, web frontend, Python SDK |

### 1.2 By who should do it

Each task has one of three levels.

| Level | Meaning | Share |
| --- | --- | --- |
| **Routine** | Well specified, low risk. Give it to a smaller model or a junior engineer, and review the diff as usual. | 81 tasks |
| **Careful** | Concurrency, security, or transactional correctness. You can still delegate it. But a stronger model or a senior engineer must review the result before the merge, and its tests must run with `-race`. | 24 tasks |
| **Owner** | Needs access, a decision, or an account that only the project owner has. You cannot delegate it. | Part of 3 of the tasks above (M0-07, M14-03, M15-05), and the confirmations in section 3 |

In the Careful tasks, a wrong implementation can still pass a quick test. These tasks are the outbox claim and relay, the scheduler, the dependency cycle checks, the agent runtime, proposal apply, authentication, the webhook, and permanent delete.

## 2. Owner actions

These actions block specific tasks. All other work can continue without them.

| # | Action | Blocks | Until then |
| --- | --- | --- | --- |
| O1 | Resolved. We read the real AgentPulse on 2026-11-22. Its contract did not agree with section 5.5, and the owner decided to extend AgentPulse to the Taskify design (option B, decision 27). [blockers.md](../blockers.md) holds the agreed contract. Remaining work: task M0-07 runs the client and webhook tests against a real AgentPulse when AgentPulse ships slices 40a to 40d | Final sign-off of M2, M3, M10, M11, and the M14 notification feed | Work continues against the mock AgentPulse (M0-06), which is the specification that AgentPulse must meet. All AgentPulse field names stay in `internal/agentpulse`, so a correction touches one package. |
| O2 | Deferred by the owner (decision 38). Select the identity provider that issues JWTs (default G17) | `taskctl login` (M13-02), frontend sign-in (M14-03) | Until the owner selects one, development uses HS256 tokens from `cmd/devtoken`, made locally. The web session is kept only in memory. A refresh cookie and the provider redirect wait for this decision (D72). |
| O3 | Reserve `taskify-sdk` on the public Python index (decision 26) | Nothing | Not necessary until v1.0. |

The one open task outside R3:

| ID | Task | Files | Done when | Level, size | After |
| --- | --- | --- | --- | --- | --- |
| M0-07 | **AgentPulse contract check.** Read the real request and response shapes from the AgentPulse repository or SDK, and write them down. Do the checklist under M0 in [milestones-completed.md](../archive/milestones-completed.md), and also G7 (signature layout, action names) and G16 (feedback analytics endpoint). Correct section 5.5 and the mock where they are different. | `docs/agentpulse-contract.md`, corrections to `architecture.md` and `tests/mockagentpulse/` | Each field in section 5.5 has the mark confirmed or corrected | **Owner** (access, O1), then Careful, M | none |

## 3. Open defaults and gaps

These are points that the architecture does not settle. Each one still needs an owner's confirmation, a run against a real AgentPulse, or a decision. **A default is a proposal by the author of this plan, not an owner decision**, unless its row tells you differently. The defaults that are already settled are in the [implementation record](../archive/implementation-record.md).

| # | Gap | Default used in the tasks | Worth confirming |
| --- | --- | --- | --- |
| G3 | Admin-only endpoints exist, but the architecture does not tell where the role comes from | JWT claim `role` with the values `admin` or `member`. In the development header fallback, `X-User-Role`. | Yes |
| G7 | The architecture does not give the webhook signature layout or the action names | Header `X-AgentPulse-Timestamp`. The signature is the hex HMAC-SHA256 of `{timestamp}.{raw body}`. Actions: `complete`, `snooze`, `unblock`, `approve`, `reject`. Agreed with AgentPulse (2026-11-22), with `callbackId` for retries, and duplicates removed on `(tenantId, callbackId)` (AP-06, D47). | Agreed (decision 32). Run against a real AgentPulse in M0-07 |
| G8 | What "Snooze 2h" changes in Taskify | It sets `remind_at` to now plus the duration, and sends `snoozed` feedback. No task event. | Yes |
| G10 | Who can approve or reject a proposal | The assignee of the task, its creator, or an admin. All other persons get `403`. | Yes |
| G16 | The learning agent "reads AgentPulse feedback analytics", but the architecture names no endpoint | Resolved by [blockers.md](../blockers.md) R7: `GET /v1/analytics/feedback?tenantId=&since=`. The job runs one time each week: one job for each tenant in each ISO week (D55). | Resolved (R7, D54 to D58). Run against a real AgentPulse in M0-07 |
| G17 | No identity provider is named, and Taskify has no login endpoint | Owner action O2, deferred (decision 38). Development uses `cmd/devtoken`. | Deferred by the owner |
| G23 | Architecture section 4.3 tells that a person can add a dependency, but section 5.4 has no endpoint for it | Only the service operation exists until an endpoint is specified (rule 12: do not build it ad hoc). | Decided 2026-12-06: edit access on the waiting task, read access on the other task (architecture decision 43). The endpoint specification is milestones F4 |

## 4. Order of work

All R3 work is done. M0-07 runs when AgentPulse ships slices 40a to 40d. It blocks nothing else.

A milestone is finished only when each exit criterion in [milestones.md](../milestones.md) passes. A list of finished tasks is not sufficient.

## 5. How to hand a task to an implementer

Give the implementer one task ID at a time. Or give a few tasks from the same milestone that touch the same package.

Brief template:

```text
Implement task <ID> from docs/implementation/<file>.md in the taskify repository.

Read first:
- the task row, and the rows it lists under After
- the sections of docs/architecture.md named in the task
- docs/implementation/README.md sections 3 and 6

Stay inside the files the task names. Write the tests the task lists.
Finish by running: go build ./... && go vet ./... && go test -race ./...
Report: what you built, test output, and anything in the architecture that
was unclear or contradictory. Do not resolve a contradiction by guessing.
```

For a Careful task, add: "Explain how the code behaves when two replicas run this at the same time."

## 6. Rules for every task

1. **The architecture wins.** If a task row and [architecture.md](../architecture.md) do not agree, follow the architecture, and report the difference.
2. **No remote calls on a task write path.** Handlers that change tasks write only to PostgreSQL. The few endpoints that exist to talk to AgentPulse use a timeout and the circuit breaker.
3. **One transaction for each state change.** The task row, the outbox rows, and the agent job rows commit together.
4. **The tenant comes from the request context**, never from a request body or from model output. Each query filters on the tenant. A row of a different tenant gets `404`.
5. **Dependency direction:** `api` → `service` → `domain`. `domain` imports nothing from the project.
6. **Tests come with the code.** Use table-driven tests where there is a matrix. `go test -race ./...` must pass before you report a task as done. Tests that need PostgreSQL do not run when `DATABASE_URL` is not set, and they show a clear message.
7. **Migrations have a down script that works.**
8. **Never log secrets**, also in tests and in error messages.
9. **AgentPulse payloads are camelCase. The Taskify API is snake_case.**
10. **Commit messages follow Conventional Commits** (`feat:`, `fix:`, `docs:`, ...), because they decide the next release version. See [releasing.md](../releasing.md). Commit messages have no `Co-Authored-By` trailer.
11. **From M12 onward**, make each change to an endpoint, event, or tool in `contract/` first. Generate the clients again in the same change.
12. **Do not make the scope larger.** Report a missing prerequisite. Do not build it ad hoc.
13. **Clients contain no business rules**: no transition checks, no key building, no tier logic. These stay in the server. Never edit generated code by hand. CI generates it again, and fails if there is a difference.
14. **Write the documentation in [ASD-STE100](https://www.asd-ste100.org/) Simplified Technical English.** This rule applies to each document that you write or change in this repository. Use one word for one meaning. Use the active voice. Write one instruction in each sentence, and use the imperative for instructions. Keep a procedure sentence to 20 words or fewer, and a descriptive sentence to 25 words or fewer. Keep a paragraph to six sentences or fewer. Do not change code, commands, identifiers, file names, or quoted text. Do not rewrite the skills copied from other repositories (see [.claude/skills/README.md](../../.claude/skills/README.md)).

## 7. Progress

Update this table when milestones close. M1 to M13 are done. See the [implementation record](../archive/implementation-record.md).

| Milestone | Tasks | Status |
| --- | --- | --- |
| M0 Foundation | 7 | Done, except M0-07. M0-07 runs against a real AgentPulse when AgentPulse ships slices 40a to 40d (O1) |
| M14 Web frontend (R3) | 13 | Done. M14-01 to M14-13 are done. The keyboard, labelled-control, and phone-width browser tests are in `web/e2e/a11y.spec.ts` and `mobile.spec.ts` |
| M15 Python SDK | 5 | Done: `sdk/python`, with a CI job. Owner action O3 is to reserve `taskify-sdk` on the public index |
| M16 Web workspace (F1 to F3) | 9 | In review: M16-01 to M16-09, web only. See section 9 |
| M17 Dependencies and live updates (F4, F7) | to be written | Planned: contract first, then server, CLI, SDK, web. F7 comes after F4 |
| M18 Notification preferences (F5) | to be written | Planned: waits for AgentPulse slice 40a-4a and M0-07 |

## 8. Departures found during implementation

Record each departure when you find it, so that we can correct the architecture or change the code. D1 to D87 are in the [implementation record](../archive/implementation-record.md#departures-found-during-implementation). Give new departures numbers from D88.

| # | Where | What the code does | Why |
| --- | --- | --- | --- |
| D88 | M16-04 | The web keeps the state that a task had before it was blocked in the browser (`localStorage`, key `taskify.before-blocked.<id>`). The picker uses it as its default when the task leaves `blocked`, and falls back to `in_progress`. | The server keeps `status_before_blocked`, but the API does not return it. A contract change is out of scope for M16 (no contract change in F1 to F3). Expose the field in M17 to remove the local copy. |
| D89 | M16-06 | The web builds the dependency links (the lock pill, the route, the full-page graph) from the completed decomposer jobs and the subtasks of their parents: at most 50 jobs and 25 parents. A link that a person adds by hand (F4) does not show yet. | The API has no endpoint for the dependencies of one task. F4 adds one in M17. |
| D90 | M16-04, M16-07 | The reason for a block, and the reason for a rejected proposal, go on the task as a comment (`Blocked: <reason>`, `Rejected the <agent>'s proposal (<tools>). Reason: <reason>`). The rejected proposal shows the reason in its outcome line. | The block transition and the dismiss endpoint take no reason. A comment keeps the reason in the audit trail without a contract change. |

## 9. M16 Web workspace (F1 to F3)

The web app only. There is no contract change and no new runtime dependency. [milestones.md](../milestones.md) gives the scope (F1, F2, F3) and the decisions. The accessibility spec in [architecture.md](../architecture.md) applies to each task.

| ID | Task | Files | Done when | Level, size | After |
| --- | --- | --- | --- | --- | --- |
| M16-01 | **Shared keys.** One hook for the one-letter shortcuts. A key does nothing while a field has focus, a modifier is held, a popover or a modal dialog has the key, or the `g` chord waits for its second key. Screens add their commands to the palette, with the key of each command. | `web/src/hooks/useHotkeys.ts`, `web/src/components/PageCommands.tsx`, `CommandPalette.tsx` | A unit test shows that each key does nothing in an input, a text area, a select, and an editable region | Routine, S | none |
| M16-02 | **Task drawer.** A 420px panel beside the list, board, approvals, and notification screens, with the same view of a task as the detail page (one shared `TaskView`). `?task=<id>` holds the open task. `Esc` closes it (in a field, the first `Esc` leaves the field), and focus goes back to the row. Focus is not trapped. Below 48rem it covers the screen. The header has the state, `Archive` or `Restore`, the graph, and the full page. | `web/src/components/TaskDrawer.tsx`, `TaskLink.tsx`, `Layout.tsx`, `web/src/pages/task-detail/TaskView.tsx` | A keyboard-only browser test opens a task, changes it, and closes the drawer with focus back on the row. A copied link opens the task after sign-in | Routine, M | M16-01 |
| M16-03 | **Row selection.** `J` and `K` move the selection on the list, the board, and the notification feed, and `Enter` opens the task. While the drawer is open, `J` and `K` move it to the next task. | `web/src/pages/tasks/`, `web/src/pages/notifications/NotificationsPage.tsx` | Unit tests for `J`, `K`, and `Enter` | Routine, S | M16-02 |
| M16-04 | **State picker and block.** A state button on each row and in the drawer opens the five-state picker (keys `1` to `5`). `E` opens it for the selected task, and `B` asks for a reason and blocks the task. The change uses the endpoint that matches the `taskctl` verb. A toast gives the result. Leaving `blocked` defaults to the state before (D88). | `web/src/components/TaskActions.tsx`, `web/src/hooks/useTaskActions.ts` | Unit tests: `E` then a number changes the state with the version the person saw; `B` posts the reason as a comment (D90) | Routine, M | M16-01 |
| M16-05 | **Snooze key.** On a notification, `S` snoozes it for 2h. | `web/src/pages/notifications/NotificationsPage.tsx` | A unit test and a browser test send one snooze feedback call | Routine, S | M16-03 |
| M16-06 | **Dependencies and the graph page.** A lock pill on a task that a dependency blocks opens the blocking task. The drawer and the detail page show the route ("Waits on", this task, "Waiting for this"). `/tasks/:id/graph` shows the graph on a full page, and the same links in words (D89). | `web/src/hooks/useDependencies.ts`, `web/src/pages/task-detail/DependencyRoute.tsx`, `web/src/pages/graph/`, `DependencyGraph.tsx` | The demo test opens the blocking task from the lock pill. The visual check shoots the graph page | Routine, M | M16-02 |
| M16-07 | **Approvals split view.** The queue on the left, in groups by urgency (critical first), with the agent, the task, and the wait time. The decision on the right: a diff for each field (the description word by word), what the agent looked at, the run facts, and a sticky bar with `Approve` (`A`) and `Reject` (`R`). `R` asks for a reason (D90). After a decision, the next proposal gets focus. | `web/src/pages/approvals/`, `web/src/components/wordDiff.ts` | A keyboard-only browser test approves one proposal and rejects another. The rejected one shows its reason, and the rail count changes without a reload | Routine, M | M16-01 |
| M16-08 | **Shell on a phone.** The rail becomes a panel that the menu button opens. The rail footer shows the user, and the tenant and role on a second line. | `web/src/components/Layout.tsx`, `web/src/styles.css` | The phone browser test opens the navigation from the menu button, with no sideways scroll | Routine, S | none |
| M16-09 | **Styles, motion, and checks.** Drawer 180ms slide, toasts 160ms, none when the person asks for less motion. The contrast check passes. The demo data gets a second and a third triage proposal. The visual check shoots the drawer, the approvals split view, and the graph page. | `web/src/styles.css`, `web/src/demo/seed.ts`, `web/e2e-visual/screens.spec.ts` | CI and the visual check pass | Routine, S | M16-02 to M16-08 |

