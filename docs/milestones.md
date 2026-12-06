# Taskify Milestones

Companion documents: [features.md](features.md) (what and why) and [architecture.md](architecture.md) (how). Feature IDs (C1 to C4) refer to [features.md](features.md).

This file holds the open work only. M0 to M15 are done, and so is the web demo on GitHub Pages; their deliverables and exit criteria are in [archive/milestones-completed.md](archive/milestones-completed.md). Each milestone is broken into tasks in [implementation/README.md](implementation/README.md).

## Status (2026-12-06)

All three releases are built: R1 (M0 to M4), R2 (M5 to M11), and R3 (M12 to M15). No milestone has open code. What is left waits on someone outside this repository.

| Work | State | Waiting on |
| --- | --- | --- |
| M0-07 | Runs the client and webhook tests against a real AgentPulse. M2, M3, M10, M11, and M14-06 are signed off against the mock until then | AgentPulse shipping its slices 40a to 40d (owner action O1, [blockers.md](blockers.md)) |
| O3 | Reserve `taskify-sdk` on the public Python index. Not needed before v1.0 | The owner: a public upload under their account |
| O2 | Choose the identity provider that issues JWTs. Until then `taskctl login` and the web sign-in take a development token | The owner (decision 38) |

## Planned next

What we want to build after R3, in the order we would build it. Each item says what it is, what it changes, when it is done, and what must be decided first. None has a date. An item becomes a milestone, with tasks in [implementation/README.md](implementation/README.md), once its decision is made. The IDs (F1 to F9) are for reference only. The open decisions are settled below (2026-12-06), so F1 to F7 can be promoted.

| ID | Item | Contract change | Needs a decision | Depends on |
| --- | --- | --- | --- | --- |
| F1 | Task inspector drawer | none | no | none |
| F2 | Approvals split-pane with `A` / `R` shortcuts | none | no (`S` dropped) | F1 |
| F3 | Keyboard task actions (`E`, `B`, `S`) | none | no | F1 |
| F4 | Adding and removing a dependency by hand (G23) | yes | no (decided) | none |
| F5 | Quiet hours and per-event mutes | yes (proxy) | no (stored in AgentPulse) | AgentPulse slice 40a-4a, M0-07 |
| F6 | Task deletion | none | no (not built) | none |
| F7 | Live updates, phase 2 (Server-Sent Events) | yes | no (decisions 14, 20) | F4 |
| F8 | Public SDK wheels | none | the owner (O2, O3) | v1.0 |
| F9 | Other client languages | none | which language | none |

### Decisions

| Item | Decision | Why |
| --- | --- | --- |
| F2, `S` snooze in approvals | Dropped. The approvals pane has `A` (approve, which applies the job) and `R` (reject, which dismisses it), on the existing endpoints. `S` is kept for notifications, in F3. | No contract change, and the queue is already where proposals wait. |
| F4, who may link | The caller must be able to edit the waiting task (`{id}`) and only needs to see the task it waits on (`{depends_on}`). | A link moves `{id}` to `blocked` and raises its `version`; it does not change `{depends_on}`. |
| F5, where the settings live | In AgentPulse, through a Taskify proxy. AgentPulse exposes `GET`, `PUT`, and `DELETE` on `/v1/tenants/{tenantId}/users/{userId}/preferences` (its slice 40a-4a). The browser never calls AgentPulse. | One place decides who is notified. |
| F6, deleting a task | No per-task hard delete. Archive and restore (`archived_at`) is the delete. An admin-only purge of one tenant's archived tasks is reserved for a compliance or erasure need, and is not built now. | Agents and the learning loop read the audit trail, and archiving can be undone. |

### Build order

The milestone numbers are reserved in [implementation/README.md](implementation/README.md): **M16** is F1 to F3, **M17** is F4 and F7, and **M18** is F5. F6 is not built, and F8 and F9 wait on the owner and on demand. Their tasks are written when each one starts.

1. **Web only: F1, then F2 and F3.** No contract change, so it can start now while AgentPulse finishes slices 40a to 40d.
2. **Contract and clients: F4, then F7.** The contract changes first, and the Go client, frontend types, and Python SDK are regenerated in the same pull request (the M12 rule below).
3. **AgentPulse: F5 with M0-07.** Promote F5 when AgentPulse's slice 40a-4a merges, and run the M0-07 live check once slices 40a to 40d land.
4. **Owner actions: O2, then O3, then F8.** Choose the identity provider and reserve `taskify-sdk` before publishing v1.0 wheels.

### F1. Task inspector drawer

- **What:** A 420px slide-over on the right of the task list, board, approvals, and notification screens. Selecting a row opens the task there without leaving the list or losing its scroll position. It holds what the detail page holds today: fields, comments, subtasks, the dependency graph, and the agent timeline. The detail page stays as the full-page and shareable view.
- **Web only.** The URL carries the open task (`?task=<id>`), so the back button works and a copied link opens the same task after sign-in. `Esc` closes it and returns focus to the row it opened from; `J` / `K` move the selected row and `Enter` opens it. Below 48rem the drawer is a full-screen sheet. The header has `Archive` or `Restore`, not delete (F6). The list rows get a state icon that opens the five-state picker, and a task blocked by a dependency shows a lock pill that jumps to the blocking task; neither needs a contract change.
- **Done when:** the drawer opens from the list, board, and notification feed; closing it returns focus to the row; there is no focus trap leak (a keyboard-only test covers open, edit, close); it passes the accessibility spec.

### F2. Approvals split-pane

- **What:** The approvals screen becomes two panes: a list on the left grouped by urgency (critical first), each card showing the requesting agent, the task, and how long it has waited; and a decision pane on the right with the proposal as a field-by-field diff. `A` approves and `R` rejects the focused item, and the next item takes focus.
- **Web only** for approve and reject, which use the existing apply and dismiss endpoints.
- **No `S`.** Snoozing an approval is not offered (decided above).
- **Done when:** a keyboard-only run approves one proposal and rejects another; the rejected one shows its reason; the queue count in the left rail updates without a reload.

### F3. Keyboard task actions

- **What:** On the selected task: `E` opens the five-state picker, `B` blocks it (asking for a reason), and `S` on a notification snoozes it 2h. Moving a task out of `blocked` offers the state it had before as the default. Each action matches a `taskctl` verb, works the same from the list, the drawer, and the command palette, and does nothing while a field has focus. A full-page dependency graph view is part of this item.
- **Web only.** The server already enforces the transitions.
- **Done when:** each shortcut works from the list and the drawer, is listed in the palette with its key, and has a unit test that the key does nothing while typing in a field.

### F4. Adding and removing a dependency by hand (G23)

- **What:** A person links one task to another as "waits on", and removes the link. Today only agents and the service can; there is no endpoint ([implementation/README.md](implementation/README.md) section 3, gap G23).
- **Contract first:** `POST /api/v1/tasks/{id}/dependencies` with `{depends_on}` and `DELETE /api/v1/tasks/{id}/dependencies/{depends_on}`. Both need the task's current `version`. Both refuse a cycle (`409`), a task from another tenant (`404`), and a link to itself (`422`). A new link blocks the task through the same system block as an agent's, so it is quiet (architecture section 4.3).
- **Clients:** `taskctl link` and `taskctl unlink`, the Python SDK, and a "+ Link dependency" typeahead and unlink buttons in the drawer's upstream list. A `409` (cycle) and a `422` (self-link) show inline. The conformance suite gets fixtures for the dependency notices it could not reach before (decision D64).
- **Who may link:** edit access to the waiting task and read access to the one it waits on (decided above).
- **Done when:** the contract, server, CLI, SDK, and web all pass the conformance suite, and a cycle attempt is refused in each.

### F5. Quiet hours and per-event mutes

- **What:** A preferences screen with a quiet-hours range (start, end, timezone) and a mute switch for each event type, with a note that `critical` events always get through.
- **Where the data lives:** in AgentPulse, behind a Taskify proxy (decided above). Taskify adds `GET` and `PUT /api/v1/me/preferences` and a reset, and forwards the user's own ID. This waits for AgentPulse's slice 40a-4a and for M0-07.
- **Done when:** a saved range and mute change what AgentPulse delivers (shown by the feed's `decisionStatus`), and the browser never calls AgentPulse.

### F6. Task deletion

- **What:** Today a task is archived (`archived_at`) and can be restored; nothing is ever removed.
- **Decision:** do not build per-task delete. Archive is the delete: it keeps the audit trail that agents and the learning loop read, and it can be undone. If a legal need appears, build an admin-only purge of one tenant's archived tasks, with its own audit record, not a button on each task.
- **Done when:** the decision is in [architecture.md](architecture.md) (decision 41). If the purge is ever built, it has a contract entry and a test that no other tenant's rows are touched.

### F7. Live updates, phase 2

- **What:** Server-Sent Events on `GET /api/v1/events`, replacing the 15 to 30 second polling. Architecture decisions 14 and 20 already settle the shape: no WebSockets, and the stream authenticates with the bearer header through streaming `fetch`, never a token in the URL.
- **Done when:** a change made in one browser shows in another within a second; polling is the fallback when the stream drops; the server holds no more than one stream per session.

### F8. Public SDK wheels

- **What:** Publish `taskify-sdk` to the public Python index at v1.0, once the REST contract is stable (architecture decision 21).
- **Needs the owner** to reserve the name and upload (O3). Until then the SDK installs from this repository.

### F9. Other client languages

- **What:** A generated SDK for one more language from the same contract (architecture section 9.7). Choose the language when someone asks for it; the work is a generator script, a typed error per error code, and the same conformance run the Python SDK has.

## Definition of done for every milestone

- `go test -race ./...` passes.
- New code has tests; coverage for touched packages does not fall.
- Migrations have working down scripts.
- Public endpoints and environment variables are documented in the README.
- No call to AgentPulse or to an LLM is made inside a task write handler. The endpoints that exist to talk to AgentPulse (feedback, admin proxies, the notification feed) call it with a timeout and the circuit breaker.
- From M12 onward: any change to an endpoint, event, or tool is made in `contract/` first; the conformance suite passes; and the generated clients (Go client, frontend types, Python models) are regenerated in the same change.
