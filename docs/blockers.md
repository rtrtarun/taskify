# Blockers: the AgentPulse contract (O1)

Status, 2026-11-22: **Decided, and agreed with AgentPulse. AgentPulse builds it in its milestone 40, under `/v1/`. The Taskify part is task group AP in [r2-agents.md](archive/r2-agents.md), and it is done. The client and the mock follow the agreed contract below, including the details that AgentPulse confirmed after the agreement (AP-12). Taskify waits for AgentPulse to ship slices 40a to 40d. After that, task M0-07 examines Taskify against it.**

## Background

We designed the Taskify integration from the owner's description of AgentPulse ([architecture.md](architecture.md) section 5.5), and built it against a mock ([tests/mockagentpulse](../tests/mockagentpulse/server.go)). Then we examined the AgentPulse repository (milestone 39d, branch `feature/m39d-real-clients`) against that description. It does not agree with the description:

- AgentPulse has one workspace for each deployment, with no tenants.
- Events have no recipient. The server configuration holds the channels and their targets, and rules select from them.
- Its `POST /notify` is a plain send (`agent`, `title`, `message`, `emailRecipients`, Slack/Teams webhook URLs). It does not use rules, deduplication, budgets, or digests.
- The attention features (rules, dedup, budget, digest, inbox, feedback, learning) work only on `POST /api/events`, with `X-API-Key` authentication.
- Digests and the inbox read state cover the full workspace, not one user.
- Nothing calls back to a client when a person clicks an action. The only webhook targets are Slack and Teams incoming-webhook URLs.
- AgentPulse makes learning suggestions from feedback. An app cannot submit a suggestion.
- `GET /api/analytics` has no dismiss or mute ratios by event type or label.

## Decision (owner, 2026-11-22): option B

**AgentPulse gets the API that Taskify was designed for.** Taskify keeps its design. Its mock AgentPulse becomes the specification of what AgentPulse must add. Taskify work continues against the mock, including M10, M11, and M14-06. The final sign-off of M2, M3, M10, M11, and the M14 notification feed waits until the real endpoints exist and the Taskify client passes against them (task M0-07).

Rejected: option C (Taskify owns recipients, the feed, action links, and per-user digests, and uses AgentPulse only for attention decisions). Also rejected: option A (change all of Taskify to agree with AgentPulse).

## What AgentPulse needs to add

This section is the specification for the AgentPulse repository. JSON fields are camelCase. Today, Taskify sends `Authorization: Bearer <key>`. If AgentPulse keeps `X-API-Key`, Taskify changes one header in `internal/agentpulse/client.go`. Tell us which header to use.

### R1. Multi-tenancy

Each call below has a `tenantId` (a string of 64 characters or fewer). AgentPulse keeps rules, preferences, budgets, digests, feedback, learning, and feeds separately for each tenant. One AgentPulse deployment serves many Taskify tenants.

### R2. `POST /notify`: per-recipient notifications through the attention pipeline

A new or extended endpoint. The plain send of today does not use the pipeline. This endpoint goes through rules, dedup, preferences, budget, and digest, with `(tenantId, userId)` as the key.

| Field | Type | Notes |
| --- | --- | --- |
| `idempotencyKey` | string, required | 320 characters or fewer. Any printable ASCII. A repeat returns the first result. |
| `tenantId` | string, required | |
| `userId` | string, required | The recipient. AgentPulse keeps the budget and preferences for each user. |
| `source` | string | `taskify` |
| `eventType` | string, required | For example `task.assigned`, `task.escalated`, `agent.approval_requested` |
| `title` | string, required | One line |
| `body` | string, required | |
| `channels` | string array | Any of `slack`, `email`, `in_app`, `webhook`, `digest`. `digest` alone means: deliver only in the digest of the user. |
| `priorityHint` | string | `critical`, `high`, `medium`, `low`. An input to rules, not a guarantee. |
| `payload` | object | Free-form. AgentPulse stores it, and rules can match it. The reserved keys are below. |

Reserved `payload` keys:

- `bypassDigest: true` means: deliver now, and never keep the item for a digest.
- `digestSummary` is the text that the digest shows for this item.
- `actionUrls` is a map from action name to URL, for example `{"acknowledge": "...", "snooze_2h": "...", "approve": "...", "reject": "...", "unblock": "...", "view": "..."}`.
- `actionLabels` is an optional map from action name to button text.

Responses:

- `202 {"id": "<notificationId>", "duplicate": false}`
- `200 {"id": "<first id>", "duplicate": true}` for a repeated key
- `400 {"error": "..."}` for a body that is not valid
- `401` for a bad key
- `429` or `503`, with an optional `Retry-After`. Taskify retries these with backoff. It waits the larger of the backoff and `Retry-After`, with a maximum of 60 seconds.

AgentPulse decides how to reach a user on Slack or email (a user directory, or a map from `(tenantId, userId)` to addresses). Taskify sends only user IDs.

### R3. Action callbacks to Taskify

When a person clicks an action in a channel, AgentPulse calls Taskify:

- `POST {taskifyBaseUrl}/api/v1/webhooks/agentpulse`, configured for each deployment or for each tenant.
- Headers: `X-AgentPulse-Timestamp: <unix seconds>`, and `X-AgentPulse-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">`, with a shared secret.
- Body: `{"action": "complete|snooze|unblock|approve|reject", "tenantId", "userId", "taskId", "jobId" (approve and reject), "notificationId", "duration" (snooze, e.g. "2h")}`.
- Taskify answers `200 {"status": "applied|duplicate"}`. Taskify treats a replay that is identical byte for byte as a duplicate. Taskify refuses timestamps that are older than 5 minutes.

### R4. `POST /feedback`

`{"notificationId", "tenantId", "userId", "signal": "acted|dismissed|snoozed|muted", "snoozeDuration"?, "taskId"?}`. The answer is `202 {"status": "recorded"}`. AgentPulse records feedback for each user, and uses it for learning. This is different from the `{eventId, action}` of today.

### R5. Rules API, per tenant

- `POST /rules` with `{"tenantId", "name", "matchAny": [{"eventTypes": [...], "payloadMatch": {...}}], "channels": [...], "bypassDigest"?}`. The answer is `201 {"id"}`.
- `GET /rules?tenantId=` returns `{"rules": [...]}`.
- `matchAny` means that the rule applies when one or more entries match. If AgentPulse keeps only all-of conditions, Taskify can send one rule for each entry. Tell us which form to use.

### R6. Learning suggestions submitted by an app

- `POST /learning/suggestions` with `{"tenantId", "ruleId" or "eventPattern", "currentAdjustment", "proposedAdjustment" (from -20 to 20), "signalCount" (5 or more signals from 2 or more users), "rationale"}`. The answer is `201`. AgentPulse stores the suggestion as `PENDING_APPROVAL`. It changes nothing until an admin decides.
- `GET /learning/suggestions?tenantId=` returns `{"suggestions": [{"id", "status", "suggestion": {...}}]}`.
- `POST /learning/suggestions/{id}/decision` with `{"decision": "approve|reject", "decidedBy"}` returns `200` with the suggestion, or `409` if the suggestion already has a decision.

The suggestions that AgentPulse makes itself can stay next to these.

### R7. Feedback analytics (for M11 of Taskify)

`GET /analytics/feedback?tenantId=&since=<RFC 3339>` returns counts for each `eventType` and each payload label:

```json
{"since": "...", "groups": [
  {"eventType": "task.updated", "label": "docs", "delivered": 40, "acted": 3, "dismissed": 30, "muted": 2, "snoozed": 1, "distinctUsers": 6}
]}
```

`label` is each value of `payload.labels`. A notification with no labels counts under `label: null`.

### R8. Per-user in-app feed (for M14-06 of Taskify)

`GET /internal/v1/tenants/{tenantId}/users/{userId}/in-app-feed?limit=&cursor=` returns `{"notifications": [{"id", "eventType", "title", "body", "createdAt", "payload": {...}}], "nextCursor"}`, newest first. Taskify keeps the read state itself.

### R9. Health

`GET /healthz`. If AgentPulse keeps `/health`, Taskify changes its probe. Tell us which path to use.

## Agreed with AgentPulse (2026-11-22)

AgentPulse builds R1 to R9 in its milestone 40, in four slices. Its plan is in its own repository, at `docs/milestones/tenant-api-plan.md`.

| Slice | Covers |
| --- | --- |
| 40a | R1 tenants, contacts, R2 `/v1/notify`, R5 `/v1/rules` with `matchAny`, R9 `/healthz`, Bearer auth |
| 40b | R3 action callbacks, R4 `/v1/feedback` |
| 40c | R6 learning suggestions, R7 feedback analytics |
| 40d | R8 in-app feed, Slack direct messages |

Changes to the specification above:

- **Paths.** All endpoints are under `/v1/`: `/v1/notify`, `/v1/feedback`, `/v1/rules`, `/v1/learning/...`, `/v1/analytics/feedback`, and `/v1/tenants/{t}/users/{u}/in-app-feed`. `/healthz` stays. AgentPulse accepts `Authorization: Bearer` and also `X-API-Key`.
- **Tenant IDs** must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. The comparison is case-sensitive, AgentPulse never trims them, and it refuses `default`. Taskify enforces the same rule (AP-04).
- **Contacts.** Taskify calls `PUT /v1/tenants/{t}/users/{u}/contact` with `{email, slackUserId, phone}`.
  - It is a full replacement. A field that is `null` or not sent is cleared. AgentPulse deletes a contact that has all three fields empty.
  - If Taskify sends the same body again, nothing changes.
  - A user with no contact gets only in-app and digest delivery.
  - Taskify adds `PUT /api/v1/me/contact`, so users can set their own contact (AP-05).
- **Rules.** AgentPulse supports `matchAny` directly.
  - A rule can set `attentionClass` (`critical`, `standard`, `background`).
  - A critical rule needs a real condition in each entry.
  - The locked critical rules of AgentPulse run first, then the rules of the tenant, then a default of `standard`.
  - The default rule of Taskify makes p1_critical tasks, manual blocks, and `task.escalated` critical (AP-03).
- **Digest and priority.** `bypassDigest` keeps an item out of the digest, but the budget and quiet hours still apply. It never makes an item critical. `priorityHint` is only an input to rules.
- **Idempotency.** AgentPulse stores the key as Taskify sends it: 320 printable ASCII characters or fewer, unique for each tenant.
- **Actions.**
  - AgentPulse makes its own signed links for callback actions. It uses only `view` as Taskify sends it.
  - A click opens a confirmation page. The action runs when the person pushes the button.
  - Each link works one time, and expires after 7 days. Without the `ACTIONS_PUBLIC_BASE_URL` of AgentPulse, messages have only the view link.
  - The keys are fixed:

    | `actionUrls` key | Callback `action` | IDs read from the payload | Default button text |
    | --- | --- | --- | --- |
    | `complete` | `complete` | `taskId` | Mark done |
    | `snooze_2h` | `snooze`, with `duration: "2h"` | `taskId` | Snooze 2h |
    | `approve` | `approve` | `jobId` | Approve |
    | `reject` | `reject` | `jobId` | Reject |
    | `unblock` | `unblock` | `taskId` | Unblock and set In Progress |
    | `view` | none, a plain link | | View |

  - `payload.actionLabels` replaces the button text.
  - From 40b, AgentPulse refuses an unknown key or a missing ID with a 400. Thus, Taskify first replaces `acknowledge` with `complete` (AP-02).
  - A notification that is not about a task, for example `digest.morning_brief`, has a maximum of `view`.
  - Taskify sends `view` only when its `APP_BASE_URL` is set, to a page of its web app. Without it, no notification has `view`, because each Taskify API URL needs a bearer token, and a click cannot send one. In that condition, a morning brief has no `actionUrls`. An escalation about a task that is not blocked also has none (D50).
- **Callbacks** go through the delivery queue of AgentPulse, which retries them.
  - The body has `callbackId`: `cb-` and 32 hex characters. It is the same on each retry of one click. The timestamp and signature are new each time.
  - Taskify removes duplicates on `(tenantId, callbackId)` (AP-06).
  - The Taskify callback URL must be https, and must be on the allow-list of AgentPulse.
- **Learning.** `proposedAdjustment` is the heuristic score shift of AgentPulse for that scope. It uses the same unit as the learned adjustments of AgentPulse.
- **Slack.** For now, there is one Slack workspace for each AgentPulse deployment. A later AgentPulse milestone adds one workspace for each tenant.

AgentPulse confirmed these items later on 2026-11-22 (AP-12 of Taskify):

- **Feedback without a notification.** In R4, `notificationId` is optional. An empty string means the same as no value. The request must have one or both of `notificationId` and `taskId`.
  - With no notification, AgentPulse links the feedback to the latest notification of that user whose `payload.taskId` matches. It counts the feedback in learning and analytics under the event type and labels of that notification. If there is no such notification, AgentPulse stores the feedback but does not count it.
  - When Taskify has no `notificationId`, it does not send the field. It does not send `""`. It always sends `taskId`.
- **Tenant scoping.** Each `/v1/` call that names an object by ID (rules, learning suggestions, notifications) requires `tenantId`. Without it, the answer is `400`. An object of a different tenant gets `404`, the same as an unknown ID.
  - The R6 decision body is `{"tenantId", "decision", "decidedBy"}`. Thus, the admin proxy of Taskify can decide only the suggestions of the caller's tenant.
  - A feedback `notificationId` that is not in the tenant gets `404`.
- **Contact formats.** AgentPulse validates them as follows, and Taskify validates them in the same way:
  - `email`: a plain address of 254 characters or fewer, with no display name.
  - `slackUserId`: `^[UW][A-Z0-9]+$`, 32 characters or fewer.
  - `phone`: `^\+[1-9][0-9]{1,14}$`.
  - If one field is bad, AgentPulse refuses the full PUT with a `400` that names the field. The Taskify relay treats that as permanent: the row goes to dead letter with the reason, without a retry.

## Learning and analytics as Taskify's mock serves them (M11, for 40c)

R6 and R7 do not specify some details. M11 of Taskify set them in the mock as follows. AgentPulse must confirm them, or tell us the differences, before it ships 40c.

- **`eventPattern`** is `{"eventType", "label"}`. This is the same scope as an R7 group: one event type and one value of `payload.labels`, with `"label": null` for notifications that have no label.
- **R6 validation.** A submitted suggestion needs these fields: a valid `tenantId`; `ruleId` or `eventPattern`; `currentAdjustment` and `proposedAdjustment`, which are numbers from -20 to 20; a `signalCount` of 5 or more; and a `rationale`. All other inputs get a `400` that names the field. The `201` body is the stored suggestion, `{"id", "status": "PENDING_APPROVAL", "suggestion"}`.
- **R7 counting.** `since` is RFC 3339, and the response returns it. `delivered` counts the notifications of the tenant that AgentPulse accepted at or after `since`. It counts each notification one time under each of its labels. A feedback signal received at or after `since` counts under the notification that it names. Without a named notification, it counts under the latest notification of the user about its task (AP-12). It counts one time under each label of that notification. `distinctUsers` is the number of users who sent the counted signals of the group. The response includes a group that has deliveries and no signals.

Requests to AgentPulse:

- **An idempotency key for R6.** `POST /v1/learning/suggestions` has no idempotency key. Taskify submits through its outbox, which retries after a timeout. Thus, if a response is lost, AgentPulse stores the suggestion two times. Taskify asks for an `idempotencyKey`, unique for each tenant, as on `/v1/notify`. Until then, a duplicate pending suggestion is possible, and an admin rejects one of the two.
- **The current adjustment.** Taskify cannot read the adjustment that applies to a scope now. As `currentAdjustment`, it sends the `proposedAdjustment` of the latest approved suggestion for the same `eventPattern` in `GET /v1/learning/suggestions`, or 0. AgentPulse must do one of these two things. It can show the current adjustment for each scope, for example in the R7 groups. Or it can confirm that it ignores `currentAdjustment`, and applies `proposedAdjustment` as the new value.

## What happens in Taskify meanwhile

- Work continues against the mock. Task group AP changed the mock to agree with the agreed contract. Each later change to the contract changes the mock in the same commit.
- When AgentPulse ships these endpoints, task M0-07 runs the Taskify client and webhook tests against a real AgentPulse. M2, M3, M10, M11, and M14-06 get their sign-off then.
