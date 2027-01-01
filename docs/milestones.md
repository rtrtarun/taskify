# Taskify Milestones

Companion documents: [features.md](features.md) (what and why) and [architecture.md](architecture.md) (how). The feature IDs (C1 to C4) refer to [features.md](features.md).

This file holds only the open work. M0 to M15 are done, and the web demo on GitHub Pages is done. Their deliverables and exit criteria are in [archive/milestones-completed.md](archive/milestones-completed.md). [implementation/README.md](implementation/README.md) divides each milestone into tasks.

## Status (2026-12-06)

All three releases are built: R1 (M0 to M4), R2 (M5 to M11), and R3 (M12 to M15). No milestone has open code. The remaining work waits on persons outside this repository.

| Work | State | Waiting on |
| --- | --- | --- |
| M0-07 | Runs the client and webhook tests against a real AgentPulse. Until then, M2, M3, M10, M11, and M14-06 have sign-off against the mock only | AgentPulse, which must ship its slices 40a to 40d (owner action O1, [blockers.md](blockers.md)) |
| O3 | Reserve `taskify-sdk` on the public Python index. Not necessary before v1.0 | The owner: a public upload under the owner's account |
| O2 | Select the identity provider that issues JWTs. Until then, `taskctl login` and the web sign-in accept a development token | The owner (decision 38) |

## Planned next

This section gives the items that we want to build after R3, in the order that we would build them. Each item tells what it is, what it changes, when it is done, and what decision it needs first. No item has a date. When its decision is made, an item becomes a milestone, with tasks in [implementation/README.md](implementation/README.md). The IDs (F1 to F9) are only for reference. The open decisions are settled below (2026-12-06), so F1 to F7 can become milestones.

| ID | Item | Contract change | Needs a decision | Depends on |
| --- | --- | --- | --- | --- |
| F1 | Task inspector drawer (M16) | none | no | none |
| F2 | Approvals split-pane with `A` / `R` shortcuts (M16) | none | no (`S` dropped) | F1 |
| F3 | Keyboard task actions (`E`, `B`, `S`) (M16) | none | no | F1 |
| F4 | Add and remove a dependency by hand (G23) (M17) | yes | no (decided) | none |
| F5 | Quiet hours and per-event mutes | yes (proxy) | no (stored in AgentPulse) | AgentPulse slice 40a-4a, M0-07 |
| F6 | Task deletion | none | no (not built) | none |
| F7 | Live updates, phase 2 (Server-Sent Events) (M17) | yes | no (decisions 14, 20) | F4 |
| F8 | Public SDK wheels | none | the owner (O2, O3) | v1.0 |
| F9 | Other client languages | none | which language | none |

### Decisions

| Item | Decision | Why |
| --- | --- | --- |
| F2, `S` snooze in approvals | Dropped. The approvals pane has `A` (approve, which applies the job) and `R` (reject, which dismisses it), on the endpoints that exist. `S` stays for notifications, in F3. | No contract change. Also, proposals already wait in the queue. |
| F4, who can link | The caller must have edit access to the waiting task (`{id}`). The caller needs only read access to the task that it waits on (`{depends_on}`). | A link moves `{id}` to `blocked` and increases its `version`. It does not change `{depends_on}`. |
| F5, where the settings are | In AgentPulse, through a Taskify proxy. AgentPulse gives `GET`, `PUT`, and `DELETE` on `/v1/tenants/{tenantId}/users/{userId}/preferences` (its slice 40a-4a). The browser never calls AgentPulse. | One component decides who gets a notification. |
| F6, task deletion | No hard delete for one task. Archive and restore (`archived_at`) is the delete. An admin-only purge of the archived tasks of one tenant is kept for a compliance or erasure need. It is not built now. | Agents and the learning loop read the audit trail. Also, you can undo an archive. |

### Build order

[implementation/README.md](implementation/README.md) reserves the milestone numbers: **M16** is F1 to F3, **M17** is F4 and F7, and **M18** is F5. F6 is not built. F8 and F9 wait on the owner and on demand. We write the tasks of each milestone when it starts.

1. **Web only: F1, then F2 and F3.** These items have no contract change. Thus, they can start now, while AgentPulse finishes slices 40a to 40d.
2. **Contract and clients: F4, then F7.** The contract changes first. The same pull request generates the Go client, the frontend types, and the Python SDK again (the M12 rule below).
3. **AgentPulse: F5 with M0-07.** Make F5 a milestone when AgentPulse merges its slice 40a-4a. Run the M0-07 live check when slices 40a to 40d are available.
4. **Owner actions: O2, then O3, then F8.** Select the identity provider and reserve `taskify-sdk` before you publish the v1.0 wheels.

### F1. Task inspector drawer

- **What:** A slide-over panel of 420px on the right of the task list, board, approvals, and notification screens. When you select a row, the task opens in the panel. The list stays open and keeps its scroll position. The panel holds the same data as the detail page: fields, comments, subtasks, the dependency graph, and the agent timeline. The detail page stays as the full-page view that you can share.
- **Web only.** The URL holds the open task (`?task=<id>`). Thus, the back button works, and a copied link opens the same task after sign-in. `Esc` closes the drawer and moves focus back to its row. `J` / `K` move the selected row, and `Enter` opens it. Below 48rem, the drawer is a full-screen sheet. The header has `Archive` or `Restore`, but no delete (F6). Each list row gets a state icon that opens the five-state picker. A task that a dependency blocks shows a lock pill, which opens the blocking task. These two items need no contract change.
- **Done when:** The drawer opens from the list, the board, and the notification feed. When it closes, focus goes back to the row. Focus does not stay trapped (a keyboard-only test covers open, edit, and close). The drawer passes the accessibility spec.

### F2. Approvals split-pane

- **What:** The approvals screen becomes two panes. The left pane is a list in groups by urgency, with critical first. Each card shows the agent that made the request, the task, and the wait time. The right pane is a decision pane, which shows the proposal as a diff for each field. `A` approves and `R` rejects the item that has focus. Then the next item gets focus.
- **Web only** for approve and reject. They use the apply and dismiss endpoints that exist.
- **No `S`.** The screen does not let you snooze an approval (decided above).
- **Done when:** A keyboard-only run approves one proposal and rejects a different proposal. The rejected proposal shows its reason. The queue count in the left rail changes without a reload.

### F3. Keyboard task actions

- **What:** These keys act on the selected task. `E` opens the five-state picker. `B` blocks the task, and asks for a reason. On a notification, `S` snoozes it for 2h. When a task moves out of `blocked`, the default is the state that it had before. Each action matches a `taskctl` verb. Each action works the same from the list, the drawer, and the command palette, and does nothing while a field has focus. This item also includes a full-page view of the dependency graph.
- **Web only.** The server already enforces the transitions.
- **Done when:** Each shortcut works from the list and the drawer. The palette shows each shortcut with its key. A unit test shows that each key does nothing while you type in a field.

### F4. Add and remove a dependency by hand (G23)

- **What:** A person links one task to another as "waits on", and removes the link. Today, only agents and the service can do this. There is no endpoint ([implementation/README.md](implementation/README.md) section 3, gap G23).
- **Contract first:** `POST /api/v1/tasks/{id}/dependencies` with `{depends_on}`, and `DELETE /api/v1/tasks/{id}/dependencies/{depends_on}`. The two endpoints need the current `version` of the task. The two endpoints refuse a cycle (`409`), a task from a different tenant (`404`), and a link from a task to itself (`422`). A new link blocks the task through the same system block that an agent uses, so it makes no notification (architecture section 4.3).
- **Clients:** `taskctl link` and `taskctl unlink`, the Python SDK, and in the drawer, a "+ Link dependency" typeahead and unlink buttons in the upstream list. The client shows a `409` (cycle) and a `422` (self-link) inline. The conformance suite gets fixtures for the dependency notices that it could not reach before (decision D64).
- **Who can link:** a person with edit access to the waiting task and read access to the task that it waits on (decided above).
- **Done when:** The contract, server, CLI, SDK, and web all pass the conformance suite. Each of them refuses a cycle.
- **Status:** M17 builds it ([implementation/README.md](implementation/README.md) section 10). The CLI commands are `taskctl task link` and `taskctl task unlink` (D93). The contract also adds `GET /api/v1/tasks/{id}/dependencies` (D97).

### F5. Quiet hours and per-event mutes

- **What:** A preferences screen with a quiet-hours range (start, end, timezone) and a mute switch for each event type. A note tells the user that `critical` events always go through.
- **Where the data is:** in AgentPulse, behind a Taskify proxy (decided above). Taskify adds `GET` and `PUT /api/v1/me/preferences` and a reset. It sends the ID of the user who makes the request. This item waits for slice 40a-4a of AgentPulse and for M0-07.
- **Done when:** A saved range and a saved mute change what AgentPulse delivers (the `decisionStatus` of the feed shows this). The browser never calls AgentPulse.

### F6. Task deletion

- **What:** Today, you can archive a task (`archived_at`) and restore it. Nothing is ever removed.
- **Decision:** Do not build a delete for one task. Archive is the delete. It keeps the audit trail that agents and the learning loop read, and you can undo it. If a legal need occurs, build an admin-only purge of the archived tasks of one tenant, with its own audit record. Do not add a button on each task.
- **Done when:** [architecture.md](architecture.md) holds the decision (decision 41). If the purge is built, it has a contract entry. It also has a test that shows that it does not touch the rows of other tenants.

### F7. Live updates, phase 2

- **What:** Server-Sent Events on `GET /api/v1/events`, in place of the polling every 15 to 30 seconds. Architecture decisions 14 and 20 already set the shape. There are no WebSockets. The stream authenticates with the bearer header through streaming `fetch`, and never with a token in the URL.
- **Done when:** A change in one browser shows in a different browser in less than one second. If the stream stops, polling is the fallback. The server holds a maximum of one stream for each session.
- **Status:** M17 builds it ([implementation/README.md](implementation/README.md) section 10). The session is defined in D91, and the notices come from Postgres triggers (D92).

### F8. Public SDK wheels

- **What:** Publish `taskify-sdk` to the public Python index at v1.0, when the REST contract is stable (architecture decision 21).
- **Needs the owner** to reserve the name and upload it (O3). Until then, you install the SDK from this repository.

### F9. Other client languages

- **What:** A generated SDK for one more language from the same contract (architecture section 9.7). Select the language when a person asks for it. The work is a generator script, a typed error for each error code, and the same conformance run that the Python SDK has.

## Definition of done for every milestone

- `go test -race ./...` passes.
- New code has tests. The coverage of the changed packages does not decrease.
- Each migration has a down script that works.
- The README documents the public endpoints and environment variables.
- A task write handler makes no call to AgentPulse or to an LLM. The endpoints that exist to talk to AgentPulse (feedback, admin proxies, the notification feed) call it with a timeout and the circuit breaker.
- From M12 onward: make each change to an endpoint, event, or tool in `contract/` first. The conformance suite must pass. The same change must generate the clients again (Go client, frontend types, Python models).
