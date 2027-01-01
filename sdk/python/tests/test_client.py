from __future__ import annotations

import json
import logging

import httpx
import pytest

import taskify
from taskify import models

from .helpers import TOKEN, Recorder, error_json, job_json, ok, task_json


def test_get_sends_the_token_and_a_user_agent() -> None:
    rec = Recorder(ok({**task_json(), "comments": []}))
    rec.sync_client().tasks.get("abc")
    req = rec.requests[0]
    assert req.headers["Authorization"] == f"Bearer {TOKEN}"
    assert req.headers["User-Agent"].startswith(f"taskify-sdk/{taskify.__version__} ")


def test_unknown_response_fields_are_ignored() -> None:
    rec = Recorder(ok(task_json(title="Kept")), ok(task_json()))
    t = rec.sync_client().tasks.create(workspace_id="ws1", title="Kept")
    assert t.title == "Kept"
    assert not hasattr(t, "a_field_from_the_future")


def test_update_sends_the_objects_version_as_if_match() -> None:
    rec = Recorder(ok(task_json(version=4)), ok(task_json(version=5, priority="p1_critical")))
    c = rec.sync_client()
    t = c.tasks.create(workspace_id="ws1", title="x")
    t = c.tasks.update(t, priority="p1_critical", assignee_id=None)
    req = rec.requests[1]
    assert req.method == "PATCH"
    assert req.headers["If-Match"] == '"4"'
    assert json.loads(req.content) == {"priority": "p1_critical", "assignee_id": None}
    assert t.version == 5


def test_update_takes_enums_and_refuses_a_non_field() -> None:
    rec = Recorder(ok(task_json(version=2)))
    c = rec.sync_client()
    t = models.Task.model_validate(task_json())
    c.tasks.update(t, priority=models.Priority.p2_high)
    assert json.loads(rec.requests[0].content) == {"priority": "p2_high"}
    with pytest.raises(TypeError, match="not a task field: colour"):
        c.tasks.update(t, colour="red")
    assert len(rec.requests) == 1


def test_a_conflict_is_raised_and_never_retried() -> None:
    rec = Recorder(ok(error_json("version_conflict", current_version=3), 409))
    c = rec.sync_client()
    t = models.Task.model_validate(task_json())
    with pytest.raises(taskify.VersionConflictError) as info:
        c.tasks.update(t, title="y")
    assert info.value.current_version == 3
    assert len(rec.requests) == 1


@pytest.mark.parametrize(
    "failure", [ok(error_json("rate_limited"), 429), ok(error_json("x"), 503), httpx.ConnectError("down")]
)
def test_a_write_is_never_retried(failure: httpx.Response | Exception) -> None:
    rec = Recorder(failure, ok(task_json()))
    with pytest.raises(taskify.TaskifyError):
        rec.sync_client().tasks.create(workspace_id="ws1", title="x")
    assert len(rec.requests) == 1


@pytest.mark.parametrize(
    "failure", [ok(error_json("rate_limited"), 429), ok(error_json("x"), 503), httpx.ConnectError("down")]
)
def test_get_retries_connection_errors_429_and_503(failure: httpx.Response | Exception) -> None:
    rec = Recorder(failure, failure, ok({**task_json(), "comments": []}))
    t = rec.sync_client().tasks.get("abc")
    assert t.title == "A task"
    assert len(rec.requests) == 3


def test_get_gives_up_after_max_retries() -> None:
    rec = Recorder(ok(error_json("upstream_unavailable"), 503))
    with pytest.raises(taskify.UpstreamError):
        rec.sync_client(max_retries=2).tasks.get("abc")
    assert len(rec.requests) == 3


def test_get_does_not_retry_a_404() -> None:
    rec = Recorder(ok(error_json("not_found"), 404))
    with pytest.raises(taskify.NotFoundError):
        rec.sync_client().tasks.get("abc")
    assert len(rec.requests) == 1


def test_retry_waits_for_the_servers_retry_after() -> None:
    slept: list[float] = []
    rec = Recorder(
        ok(error_json("rate_limited"), 429, {"Retry-After": "2"}), ok({**task_json(), "comments": []})
    )
    rec.sync_client(sleep=slept.append).tasks.get("abc")
    assert slept == [2.0]


def test_a_connection_failure_becomes_a_typed_error_without_the_token() -> None:
    rec = Recorder(httpx.ConnectError(f"cannot connect with {TOKEN}"))
    with pytest.raises(taskify.TaskifyConnectionError) as info:
        rec.sync_client().comments.add("t", "hi")
    assert TOKEN not in str(info.value)
    assert info.value.__cause__ is None


def test_list_follows_cursors_and_passes_filters() -> None:
    seen: list[httpx.Request] = []

    def page(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if req.url.params.get("cursor") is None:
            return ok({"tasks": [task_json(title="one"), task_json(title="two")], "next_cursor": "c2"})
        return ok({"tasks": [task_json(title="three")], "next_cursor": None})

    rec = Recorder(page)
    titles = [t.title for t in rec.sync_client().tasks.list(status="blocked", limit=2)]
    assert titles == ["one", "two", "three"]
    assert [r.url.params.get("cursor") for r in seen] == [None, "c2"]
    assert all(r.url.params["status"] == "blocked" and r.url.params["limit"] == "2" for r in seen)


def test_list_fetches_lazily() -> None:
    rec = Recorder(ok({"tasks": [task_json()], "next_cursor": "more"}))
    it = rec.sync_client().tasks.list()
    next(it)
    assert len(rec.requests) == 1


def test_decompose_waits_until_the_job_leaves_pending_and_running() -> None:
    jid = job_json()["id"]
    rec = Recorder(
        ok(job_json("pending", id=jid), 202),
        ok(job_json("running", id=jid)),
        ok(job_json("completed", id=jid)),
    )
    job = rec.sync_client().tasks.decompose("task-1")
    assert job.id == jid
    done = job.wait(timeout=5, interval=0)
    assert done.status.value == "completed"
    assert [r.url.path for r in rec.requests] == [
        "/api/v1/tasks/task-1/decompose",
        f"/api/v1/agent-jobs/{jid}",
        f"/api/v1/agent-jobs/{jid}",
    ]


def test_wait_times_out() -> None:
    rec = Recorder(ok(job_json("pending"), 202), ok(job_json("pending")))
    job = rec.sync_client().tasks.decompose("task-1")
    with pytest.raises(taskify.JobTimeoutError):
        job.wait(timeout=0.05, interval=0.01)


def test_a_job_awaiting_approval_is_not_waited_for() -> None:
    rec = Recorder(ok(job_json("awaiting_approval"), 202))
    assert rec.sync_client().tasks.decompose("t").wait(timeout=1).status.value == "awaiting_approval"
    assert len(rec.requests) == 1


def test_apply_and_dismiss_post_to_the_job() -> None:
    j = job_json("completed")
    rec = Recorder(ok({"job": j, "changed": True}), ok({"job": job_json("dismissed"), "changed": True}))
    c = rec.sync_client()
    assert c.agent_jobs.apply(j["id"]).changed is True
    assert c.agent_jobs.dismiss(j["id"]).job.status.value == "dismissed"
    assert [r.url.path.rsplit("/", 1)[1] for r in rec.requests] == ["apply", "dismiss"]


def test_a_permanent_delete_sends_the_flag_and_reads_204() -> None:
    rec = Recorder(httpx.Response(204))
    t = models.Task.model_validate(task_json(version=9))
    assert rec.sync_client().tasks.delete_permanently(t) is None
    r = rec.requests[0]
    assert (r.method, r.url.params["permanent"], r.headers["If-Match"]) == ("DELETE", "true", '"9"')


def test_the_token_can_be_a_callable_called_per_request() -> None:
    tokens = iter(["first", "second"])
    rec = Recorder(ok({"tenant_id": "t", "user_id": "u", "role": "member"}))
    from taskify import TaskifyClient

    c = TaskifyClient(
        "http://x", lambda: next(tokens), http_client=httpx.Client(transport=httpx.MockTransport(rec))
    )
    c.me()
    c.me()
    assert [r.headers["Authorization"] for r in rec.requests] == ["Bearer first", "Bearer second"]


def test_the_token_is_read_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TASKIFY_TOKEN", "from-env")
    rec = Recorder(ok({"tenant_id": "t", "user_id": "u", "role": "member"}))
    from taskify import TaskifyClient

    TaskifyClient("http://x", http_client=httpx.Client(transport=httpx.MockTransport(rec))).me()
    assert rec.requests[0].headers["Authorization"] == "Bearer from-env"


def test_no_token_anywhere_is_an_auth_error_before_any_request(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TASKIFY_TOKEN", raising=False)
    rec = Recorder(ok({}))
    from taskify import TaskifyClient

    with pytest.raises(taskify.AuthError):
        TaskifyClient("http://x", http_client=httpx.Client(transport=httpx.MockTransport(rec))).me()
    assert rec.requests == []


def test_the_token_never_reaches_a_log_a_repr_or_an_exception(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    rec = Recorder(
        ok(error_json("unauthorized", "bad token"), 401),
        ok(error_json("version_conflict", current_version=2), 409),
        httpx.ConnectError("boom"),
    )
    c = rec.sync_client()
    seen: list[str] = [repr(c), repr(c._core)]
    for _ in range(3):
        with pytest.raises(taskify.TaskifyError) as info:
            c.comments.add("t", "x")
        e = info.value
        seen += [str(e), repr(e), repr(e.__dict__), str(e.__cause__), str(e.__context__)]
    assert TOKEN not in "\n".join(seen)
    assert TOKEN not in caplog.text


def test_link_sends_the_dependency_with_the_tasks_version() -> None:
    blocker = task_json()
    rec = Recorder(ok(task_json(version=3, status="blocked", blocked_reason="dependency")))
    c = rec.sync_client()
    t = models.Task.model_validate(task_json(version=2))
    linked = c.tasks.link(t, blocker["id"])
    req = rec.requests[0]
    assert (req.method, req.url.path) == ("POST", f"/api/v1/tasks/{t.id}/dependencies")
    assert req.headers["If-Match"] == '"2"'
    assert json.loads(req.content) == {"depends_on": blocker["id"]}
    assert (linked.version, linked.blocked_reason) == (3, models.BlockedReason.dependency)


def test_a_cycle_is_a_typed_error_and_never_retried() -> None:
    rec = Recorder(ok(error_json("dependency_cycle", "would close a cycle"), 409))
    c = rec.sync_client()
    t = models.Task.model_validate(task_json())
    with pytest.raises(taskify.DependencyCycleError):
        c.tasks.link(t, task_json()["id"])
    assert len(rec.requests) == 1


def test_unlink_deletes_the_link_with_the_tasks_version() -> None:
    rec = Recorder(ok(task_json(version=4)))
    c = rec.sync_client()
    t = models.Task.model_validate(task_json(version=3))
    other = task_json()["id"]
    c.tasks.unlink(t, other)
    req = rec.requests[0]
    assert (req.method, req.url.path) == ("DELETE", f"/api/v1/tasks/{t.id}/dependencies/{other}")
    assert req.headers["If-Match"] == '"3"'


def test_dependencies_reads_both_directions() -> None:
    a, b = task_json(title="Upstream"), task_json(title="Downstream")
    rec = Recorder(ok({"task_id": a["id"], "depends_on": [a], "dependents": [b]}))
    deps = rec.sync_client().tasks.dependencies("t1")
    assert rec.requests[0].url.path == "/api/v1/tasks/t1/dependencies"
    assert [x.title for x in deps.depends_on] == ["Upstream"]
    assert [x.title for x in deps.dependents] == ["Downstream"]
