# taskify-sdk

A typed Python client for the Taskify API: sync and async, built on `httpx` and Pydantic. Distribution name `taskify-sdk`, import name `taskify`, Python 3.10 or later.

It holds no business rules. The server decides what is allowed; the SDK sends requests, reads answers, and raises a typed exception for each error code.

## Install

There are no public wheels before v1.0. Install from a Git tag and the `sdk/python` subdirectory. The SDK shares the repository's tags with the server:

```bash
pip install "git+https://github.com/rtrtarun/taskify.git@v0.1.0#subdirectory=sdk/python"
```

## Use

```python
from taskify import TaskifyClient, VersionConflictError

client = TaskifyClient("https://taskify.example", token=token)

task = client.tasks.create(workspace_id="ws1", title="Fix checkout crash on staging", priority="p2_high")

for t in client.tasks.list(status="blocked"):   # follows cursors as you iterate
    print(t.id, t.title)

try:
    task = client.tasks.update(task, priority="p1_critical")   # sends task.version as If-Match
except VersionConflictError as e:
    print("someone else changed it; server is at version", e.current_version)
    task = client.tasks.get(str(task.id))   # then decide what to do. Nothing is retried.

client.comments.add(str(task.id), "Looking into it")
client.tasks.complete(task)
```

Decomposition runs in the background on the server:

```python
job = client.tasks.decompose(str(task.id))
job.wait(timeout=60)                 # polls until the job leaves pending and running
for s in client.tasks.subtasks(str(task.id)):
    print(s.task.title, s.depends_on)
```

A job that proposes a change waits for a person. `client.agent_jobs.apply(job_id)` approves it and `dismiss(job_id)` rejects it.

Async is the same API, awaited:

```python
from taskify import AsyncTaskifyClient

async with AsyncTaskifyClient("https://taskify.example", token=token) as client:
    task = await client.tasks.create(workspace_id="ws1", title="From a pipeline")
    async for t in client.tasks.list(status="todo"):
        ...
```

## Authentication

`token` is a string, a callable that returns one (called on every request, so it can supply a refreshed token), or left out to read `TASKIFY_TOKEN`. The token is never written to a log, a `repr`, or an exception message.

## Errors

Every error code in the contract has an exception, all subclasses of `TaskifyError`. Branch on the class (or `e.code`), never on the message.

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
| `internal_error`, any other 5xx | `ServerError` |

A code the SDK does not know falls back to its HTTP status. `TaskifyConnectionError` means the server could not be reached; `JobTimeoutError` comes from `job.wait()`.

## Retries

Only `GET` requests retry (connection errors, 429, and 503), with exponential backoff that honours `Retry-After`; `max_retries` defaults to 3. A write is sent once and never replayed.

## Models

Responses are Pydantic models generated from `contract/openapi.yaml` (`taskify.models`). Unknown response fields are ignored, so an older SDK works against a newer server of the same major version.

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

The integration tests build the server, the mock AgentPulse, and the mock model from this checkout and run them against a throwaway database. Set `E2E_DATABASE_URL` to a role that may create databases; the default is the compose Postgres on `localhost:5433`.

`src/taskify/_generated/` is generated and never edited by hand. After a change to `contract/openapi.yaml`:

```bash
bash scripts/generate.sh
```

CI regenerates the models and fails if they differ from what is committed.
