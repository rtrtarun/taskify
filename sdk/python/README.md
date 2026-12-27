# taskify-sdk

A typed Python client for the Taskify API. It is sync and async, and uses `httpx` and Pydantic. The distribution name is `taskify-sdk`, and the import name is `taskify`. It needs Python 3.10 or later.

The SDK holds no business rules. The server decides what is permitted. The SDK sends requests, reads answers, and raises a typed exception for each error code.

## Install

There are no public wheels before v1.0. Install from a Git tag and the `sdk/python` subdirectory. The SDK uses the same repository tags as the server:

```bash
pip install "git+https://github.com/rtrtarun/taskify.git@v0.1.0#subdirectory=sdk/python"
```

## Use

```python
from taskify import TaskifyClient, VersionConflictError

client = TaskifyClient("https://taskify.example", token=token)

task = client.tasks.create(workspace_id="ws1", title="Fix checkout crash on staging", priority="p2_high")

for t in client.tasks.list(status="blocked"):  # follows cursors as you iterate
    print(t.id, t.title)

try:
    task = client.tasks.update(task, priority="p1_critical")  # sends task.version as If-Match
except VersionConflictError as e:
    print("someone else changed it; server is at version", e.current_version)
    task = client.tasks.get(str(task.id))  # then decide what to do. Nothing is retried.

client.comments.add(str(task.id), "Looking into it")
client.tasks.complete(task)
```

The server runs the decomposition in the background:

```python
job = client.tasks.decompose(str(task.id))
job.wait(timeout=60)  # polls until the job leaves pending and running
for s in client.tasks.subtasks(str(task.id)):
    print(s.task.title, s.depends_on)
```

A job that proposes a change waits for a person. `client.agent_jobs.apply(job_id)` approves it, and `dismiss(job_id)` rejects it.

The async API is the same, with `await`:

```python
from taskify import AsyncTaskifyClient

async with AsyncTaskifyClient("https://taskify.example", token=token) as client:
    task = await client.tasks.create(workspace_id="ws1", title="From a pipeline")
    async for t in client.tasks.list(status="todo"):
        ...
```

## Authentication

`token` can be a string, or a callable that returns a string. The SDK calls the callable for each request, so the callable can give a refreshed token. If you do not give `token`, the SDK reads `TASKIFY_TOKEN`. The SDK never writes the token to a log, a `repr`, or an exception message.

## Errors

Each error code in the contract has an exception. All the exceptions are subclasses of `TaskifyError`. Make decisions from the class (or `e.code`), never from the message.

| Code | Exception |
| --- | --- |
| `invalid_request` | `InvalidRequestError` |
| `validation_failed` | `ValidationError` |
| `invalid_transition` | `InvalidTransitionError` |
| `unauthorized` | `AuthError` |
| `forbidden` | `ForbiddenError` |
| `not_found` | `NotFoundError` |
| `version_conflict` | `VersionConflictError` (`current_version`) |
| `already_exists` | `AlreadyExistsError` |
| `version_required` | `VersionRequiredError` |
| `rate_limited` | `RateLimitError` (`retry_after`) |
| `agent_disabled` | `AgentDisabledError` |
| `stale_version` | `StaleVersionError` |
| `already_decided` | `AlreadyDecidedError` |
| `not_awaiting_approval` | `NotAwaitingApprovalError` |
| `not_dead_letter` | `NotDeadLetterError` |
| `upstream_error`, `upstream_unavailable` | `UpstreamError` |
| `internal_error`, all other 5xx | `ServerError` |

For a code that the SDK does not know, the SDK uses the HTTP status. `TaskifyConnectionError` means that the SDK could not connect to the server. `JobTimeoutError` comes from `job.wait()`.

## Retries

Only `GET` requests retry (connection errors, 429, and 503). They use exponential backoff, and obey `Retry-After`. The default of `max_retries` is 3. The SDK sends a write one time, and never sends it again.

## Models

Responses are Pydantic models, generated from `contract/openapi.yaml` (`taskify.models`). The models ignore unknown response fields. Thus, an older SDK works with a newer server of the same major version.

## Development

```bash
cd sdk/python
python -m venv .venv && . .venv/bin/activate      # Scripts\activate on Windows
pip install -e ".[dev]"

ruff check . && ruff format --check .
mypy
pytest -m "not integration"       # unit tests, no server
pytest -m integration             # builds and starts a local server; needs Go and Postgres
```

The integration tests build the server, the mock AgentPulse, and the mock model from this checkout. They run them against a temporary database. Set `E2E_DATABASE_URL` to a role that can make databases. The default is the compose Postgres on `localhost:5433`.

`src/taskify/_generated/` is generated code. Do not edit it by hand. After a change to `contract/openapi.yaml`, run:

```bash
bash scripts/generate.sh
```

CI generates the models again, and fails if they are different from the committed models.
