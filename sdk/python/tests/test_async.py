from __future__ import annotations

import json

import httpx
import pytest

import taskify

from .helpers import TOKEN, Recorder, error_json, job_json, ok, task_json


async def test_async_update_sends_if_match_and_maps_conflicts() -> None:
    rec = Recorder(
        ok(task_json(version=2)),
        ok(task_json(version=3)),
        ok(error_json("version_conflict", current_version=3), 409),
    )
    async with rec.async_client() as c:
        t = await c.tasks.create(workspace_id="ws1", title="x")
        t = await c.tasks.update(t, title="y")
        assert t.version == 3
        assert rec.requests[1].headers["If-Match"] == '"2"'
        assert rec.requests[1].headers["Authorization"] == f"Bearer {TOKEN}"
        assert json.loads(rec.requests[1].content) == {"title": "y"}
        with pytest.raises(taskify.VersionConflictError) as info:
            await c.tasks.update(t, title="z")
        assert info.value.current_version == 3


async def test_async_write_is_not_retried_and_get_is() -> None:
    rec = Recorder(
        ok(error_json("upstream_unavailable"), 503),
        ok(error_json("upstream_unavailable"), 503),
        ok({**task_json(), "comments": []}),
    )
    async with rec.async_client() as c:
        with pytest.raises(taskify.UpstreamError):
            await c.comments.add("t", "hi")
        assert len(rec.requests) == 1
        assert (await c.tasks.get("abc")).title == "A task"
        assert len(rec.requests) == 3  # the write once; the GET twice, after one 503


async def test_async_list_follows_cursors() -> None:
    def page(req: httpx.Request) -> httpx.Response:
        if req.url.params.get("cursor") is None:
            return ok({"tasks": [task_json(title="one")], "next_cursor": "c2"})
        return ok({"tasks": [task_json(title="two")], "next_cursor": None})

    rec = Recorder(page)
    async with rec.async_client() as c:
        assert [t.title async for t in c.tasks.list()] == ["one", "two"]


async def test_async_decompose_and_wait() -> None:
    jid = job_json()["id"]
    rec = Recorder(
        ok(job_json("pending", id=jid), 202),
        ok(job_json("running", id=jid)),
        ok(job_json("completed", id=jid)),
    )
    async with rec.async_client() as c:
        job = await c.tasks.decompose("t1")
        assert (await job.wait(timeout=5, interval=0)).status.value == "completed"


async def test_async_wait_times_out() -> None:
    rec = Recorder(ok(job_json("pending"), 202))
    async with rec.async_client() as c:
        job = await c.tasks.decompose("t1")
        with pytest.raises(taskify.JobTimeoutError):
            await job.wait(timeout=0.05, interval=0.01)


async def test_async_connection_error_has_no_token() -> None:
    rec = Recorder(httpx.ConnectError(f"x {TOKEN}"))
    async with rec.async_client() as c:
        with pytest.raises(taskify.TaskifyConnectionError) as info:
            await c.comments.add("t", "hi")
    assert TOKEN not in str(info.value) and TOKEN not in repr(c)


async def test_async_link_and_unlink_send_the_version() -> None:
    other = task_json()["id"]
    rec = Recorder(ok(task_json(version=2)), ok(task_json(version=3)))
    async with rec.async_client() as c:
        t = taskify.models.Task.model_validate(task_json())
        t = await c.tasks.link(t, other)
        await c.tasks.unlink(t, other)
    assert [r.method for r in rec.requests] == ["POST", "DELETE"]
    assert [r.headers["If-Match"] for r in rec.requests] == ['"1"', '"2"']
