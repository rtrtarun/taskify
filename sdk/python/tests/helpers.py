from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

import httpx

TOKEN = "tk-secret-token-value"
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def task_json(**over: Any) -> dict[str, Any]:
    t: dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "tenant_id": "t1",
        "workspace_id": "ws1",
        "title": "A task",
        "description": "",
        "status": "todo",
        "priority": "p3_medium",
        "creator_id": "usr_a",
        "assignee_id": None,
        "labels": [],
        "metadata": {},
        "watcher_ids": [],
        "due_at": None,
        "remind_at": None,
        "completed_at": None,
        "archived_at": None,
        "blocked_reason": None,
        "version": 1,
        "created_at": NOW,
        "updated_at": NOW,
        "a_field_from_the_future": True,
    }
    t.update(over)
    return t


def job_json(status: str = "pending", **over: Any) -> dict[str, Any]:
    j: dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "task_id": str(uuid.uuid4()),
        "agent_type": "decomposer",
        "status": status,
        "base_task_version": 1,
        "proposed_actions": None,
        "execution_result": None,
        "error_message": None,
        "attempts": 0,
        "decided_by": None,
        "decided_at": None,
        "created_at": NOW,
        "updated_at": NOW,
    }
    j.update(over)
    return j


def error_json(code: str, message: str = "boom", **details: Any) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details:
        err["details"] = details
    return {"error": err}


Handler = Callable[[httpx.Request], httpx.Response]


class Recorder:
    """A mock transport that records requests and answers from a script."""

    def __init__(self, *responses: httpx.Response | Exception | Handler) -> None:
        self.script = list(responses)
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        item = self.script.pop(0) if len(self.script) > 1 else self.script[0]
        if isinstance(item, Exception):
            raise item
        if callable(item):
            return item(request)
        return item

    def sync_client(self, **kw: Any) -> Any:
        from taskify import TaskifyClient

        kw.setdefault("sleep", lambda _s: None)
        return TaskifyClient(
            "http://taskify.test", TOKEN, http_client=httpx.Client(transport=httpx.MockTransport(self)), **kw
        )

    def async_client(self, **kw: Any) -> Any:
        from taskify import AsyncTaskifyClient

        return AsyncTaskifyClient(
            "http://taskify.test",
            TOKEN,
            backoff=0.0,
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(self)),
            **kw,
        )


def ok(body: Any, status: int = 200, headers: dict[str, str] | None = None) -> httpx.Response:
    return httpx.Response(status, json=body, headers=headers)
