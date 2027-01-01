# Conformance fixtures

The fixtures are declarative checks of the contract. The black-box runner in `tests/conformance` runs them against any server at `TARGET_URL` (docs/architecture.md section 9.3). Each fixture gives the requests and the expected status, headers, and body. It also gives the outbox rows that the requests must write, and the data that AgentPulse must receive. [../RULES.md](../RULES.md) gives the rules that the fixtures encode.

## Running

The runner starts its own mock AgentPulse (`tests/mockagentpulse`) and mock LLM (`tests/mockllm`). Thus, you must start the target with its settings pointed at these mocks. The runner authenticates with development tokens: HS256 JWTs signed with the `JWT_SECRET` of the target, the same as `cmd/devtoken` makes them. The runner needs no database access and imports no server package. It reads the outbox effects through `GET /api/v1/admin/outbox`.

Start the target from the repository root, in Git Bash or another POSIX shell, against an empty database with the migrations applied:

```bash
ENV=production PORT=8091 \
DATABASE_URL='postgres://taskify:taskify@localhost:5433/taskify_conformance?sslmode=disable' \
PUBLIC_BASE_URL=http://127.0.0.1:8091 \
AGENTPULSE_BASE_URL=http://127.0.0.1:9190 AGENTPULSE_API_KEY=conformance-key \
AGENTPULSE_WEBHOOK_SECRET=conformance-webhook-secret JWT_SECRET=conformance-jwt-secret \
AGENTS_ENABLED=true LLM_BASE_URL=http://127.0.0.1:9191/v1 LLM_MODEL=mock LLM_TIMEOUT=5s \
OUTBOX_POLL_INTERVAL=50ms OUTBOX_RETRY_MAX_DELAY=100ms SCHEDULER_INTERVAL=1s \
RATE_LIMIT_RPS=1000 RATE_LIMIT_BURST=1000 \
go run ./cmd/taskify
```

Then run the suite:

```bash
TARGET_URL=http://127.0.0.1:8091 go test -v ./tests/conformance/...
```

| Runner variable | Default | Must equal on the target |
| --- | --- | --- |
| `TARGET_URL` | none; without it, the suite does not run | |
| `CONFORMANCE_JWT_SECRET` | `conformance-jwt-secret` | `JWT_SECRET` |
| `CONFORMANCE_WEBHOOK_SECRET` | `conformance-webhook-secret` | `AGENTPULSE_WEBHOOK_SECRET` |
| `MOCK_AGENTPULSE_ADDR` | `127.0.0.1:9190` | `AGENTPULSE_BASE_URL` (`http://` and this address) |
| `MOCK_LLM_ADDR` | `127.0.0.1:9191` | `LLM_BASE_URL` (`http://`, this address, `/v1`) |

Why the target settings are important:

- `ENV=production`: `auth/headers-refused.json` makes sure that the server refuses the development identity headers. A development server accepts them.
- `AGENTS_ENABLED=true`, `LLM_*`: the agent and approval fixtures give scripts to the mock LLM. Each fixture turns on agents only in its own workspace, so nothing else calls the model.
- `OUTBOX_RETRY_MAX_DELAY=100ms`: `delivery/dead-letter.json` waits for ten failed sends. With the default limit of 60 seconds, they take minutes.
- `SCHEDULER_INTERVAL=1s`: `events/due-soon-and-overdue.json` waits for the reminders of the scheduler.
- `RATE_LIMIT_*`: the runner polls. It also waits and tries again on `429`.

The fixtures run one at a time, in path order, each in a new tenant (`conf-` and ten hex digits). Thus, they can run many times against the same database. To run one group, use `go test -run 'TestConformance/hitl/'`.

The tests in `tests/conformance` that need no target examine the fixtures. They make sure that each fixture parses and cites rules that exist. They make sure that each cell of the transition matrix has a fixture. They also make sure that each numbered rule in RULES.md cites a fixture that exists.

## Format

Each file holds one JSON object. The runner reads it strictly: an unknown field is an error.

```json
{
  "description": "What the fixture shows, in one sentence or two.",
  "rules": ["R4.1"],
  "workspace": {"agent_settings": {"agents_enabled": true}},
  "steps": [
    {
      "name": "create",
      "as": "member",
      "mock": {"agentpulse_fail": [{"method": "POST", "path": "/v1/notify", "status": 503, "count": 1}],
               "llm": [{"match": "{{task}}", "answers": [{"content": "Done."}]}]},
      "request": {"method": "POST", "path": "/api/v1/tasks", "headers": {"If-Match": "\"1\""}, "body": {"title": "x"}},
      "expect": {"status": 201, "headers": {"ETag": "\"1\""}, "body": {"id": "$uuid"}, "error_code": "not_found"},
      "eventually": {"timeout_seconds": 30},
      "capture": {"task": "id"},
      "outbox": {"rows": [{"event_type": "task.created", "recipient": "usr_carol", "idempotency_key": "...", "status": "dispatched", "attempts": 0, "capture": {"row": "id"}}],
                 "includes": false, "timeout_seconds": 20},
      "agentpulse": {"notifications": [{"eventType": "task.created"}], "notify_calls": 1, "feedback": [], "timeout_seconds": 20}
    }
  ]
}
```

Fixture fields:

| Field | Meaning |
| --- | --- |
| `description` | Required. |
| `rules` | The RULES.md rules that the fixture encodes, for example `R4.1`. |
| `workspace` | Before the first step, the runner makes the workspace `ws_conf` as an admin. `{"skip": true}` leaves the tenant without a workspace. The runner applies `agent_settings` after it makes the workspace. |
| `steps` | The steps run in order. The first step that fails stops the fixture. |

Step fields:

| Field | Meaning |
| --- | --- |
| `as` | The identity that sends the request: `member` (default, `usr_bob`), `admin` (`usr_admin`), `other_tenant` (`usr_eve`, admin of a different tenant), `none`, `expired`, `bad_signature`, `malformed`, `headers` (the identity headers in place of a token), or `{"user", "role", "tenant"}`. |
| `request` | `method`, `path`, `headers`, and a JSON `body`, or `raw_body` for text that is not JSON. |
| `webhook` | In place of `request`: an AgentPulse callback that the runner signs. Fields: `body`; `timestamp_offset_seconds`; `signature`, which is `valid` (default), `wrong`, `malformed`, or `missing`; or `replay_previous: true`, which sends the last callback again, byte for byte. |
| `mock` | The runner sets it before the request. `agentpulse_fail` makes the mock AgentPulse fail the next calls to a path. An optional `retry_after` (whole seconds) adds a `Retry-After` header to each failed answer. `llm` adds mock LLM scripts (`match`, `answers`, `repeat`). Each answer is `content` or `tool_calls` (`name` with `arguments`, or `raw_arguments` text). |
| `expect` | Required. `status`; `headers`, compared exactly; `body`, as a pattern; `error_code`, a short form of `error.code`. The runner also validates each response against openapi.yaml, independently of the fixture. |
| `eventually` | Send the request again until `expect` is true. Use it for background work, for example agent runs. |
| `capture` | Keep response values for later steps: `{"name": "path.to.value"}`. Select list items by index, for example `entries.0.id`. |
| `outbox` | The rows that the step wrote in the tenant, read through `GET /api/v1/admin/outbox`. The runner expects exactly these rows, in any order (or at least these rows with `includes`). It waits for them until the timeout. `recipient` is the `userId` of the payload. The `capture` of a row keeps its fields. |
| `agentpulse` | The data that the mock AgentPulse received for the tenant since the start of the step: accepted `notifications` (exactly these patterns), `notify_calls` (each `/v1/notify` call, including the failed calls), and `feedback` (exactly these patterns). |

Before each step, the runner waits until the outbox of the tenant has no row that is pending or in transmission. Thus, the effects of a step do not mix with the effects of earlier steps. After the last step, the runner validates each `/v1/notify` body that the fixture caused against `contract/events`.

Patterns: an object matches when each of its keys matches (the runner ignores other keys). A list matches item by item, and must have the same length. `"$absent"` requires that a key is missing. `"$any"`, `"$uuid"`, `"$timestamp"` (RFC 3339 UTC), and `"$nonempty"` match by kind. `{"$length": n}`, `{"$contains": [...]}`, and `{"$one_of": [...]}` do what their names tell.

Variables: you can put `{{name}}` in any string. A string that is only one placeholder gets the type of the value, so `"{{version}}"` can be a number. The built-in variables are `tenant`, `other_tenant`, `workspace`, `random_uuid`, and the times `now`, `in_1h`, `in_2h`, `in_30h`, `in_48h`, `ago_1h`, `ago_26h`. Each time is also available as `_unix` (seconds) and `_date` (`YYYY-MM-DD`). Captures add more variables.
