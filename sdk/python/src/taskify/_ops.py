"""Operation definitions shared by the sync and async clients.

An `Op` says which request to make and how to read the answer. It holds no
business rules: the server decides what is allowed. Both clients run the same
`Op`s, so a resource is defined once.
"""

from __future__ import annotations

import enum
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Generic, TypeVar

from pydantic import BaseModel

from . import _generated as g

T = TypeVar("T")
M = TypeVar("M", bound=BaseModel)


@dataclass(frozen=True)
class Op(Generic[T]):
    method: str
    path: str
    parse: Callable[[Any], T]
    params: dict[str, Any] = field(default_factory=dict)
    body: dict[str, Any] | None = None
    headers: dict[str, str] = field(default_factory=dict)

    @property
    def idempotent(self) -> bool:
        """Only GET is retried automatically; a write is never replayed."""
        return self.method == "GET"


def model(cls: type[M]) -> Callable[[Any], M]:
    return cls.model_validate


def nothing(_: Any) -> None:
    return None


def wire(value: Any) -> Any:
    """Turns an enum, datetime, or nested container into what JSON carries."""
    if isinstance(value, enum.Enum):
        return value.value
    if isinstance(value, datetime):
        return value.isoformat().replace("+00:00", "Z")
    if isinstance(value, dict):
        return {k: wire(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [wire(v) for v in value]
    return value


def query(**params: Any) -> dict[str, Any]:
    """Query parameters, leaving out the ones not given."""
    return {k: wire(v) for k, v in params.items() if v is not None}


def if_match(version: int) -> dict[str, str]:
    return {"If-Match": f'"{version}"'}


# --- the operations -------------------------------------------------------

JOB_ACTIVE = ("pending", "running")

TASK_UPDATE_FIELDS = frozenset(g.TaskUpdate.model_fields) - {"version"}


def create_task(**fields: Any) -> Op[g.Task]:
    return Op("POST", "/api/v1/tasks", model(g.Task), body=wire(fields))


def get_task(task_id: str) -> Op[g.TaskDetail]:
    return Op("GET", f"/api/v1/tasks/{task_id}", model(g.TaskDetail))


def list_tasks(cursor: str | None, **filters: Any) -> Op[g.TaskList]:
    return Op("GET", "/api/v1/tasks", model(g.TaskList), params=query(cursor=cursor, **filters))


def update_task(task_id: str, version: int, changes: dict[str, Any]) -> Op[g.Task]:
    unknown = set(changes) - TASK_UPDATE_FIELDS
    if unknown:
        raise TypeError(f"not a task field: {', '.join(sorted(unknown))}")
    return Op(
        "PATCH", f"/api/v1/tasks/{task_id}", model(g.Task), body=wire(changes), headers=if_match(version)
    )


def complete_task(task_id: str, version: int, notification_id: str | None) -> Op[g.Task]:
    body = {"notification_id": notification_id} if notification_id else {}
    return Op(
        "POST", f"/api/v1/tasks/{task_id}/complete", model(g.Task), body=body, headers=if_match(version)
    )


def restore_task(task_id: str, version: int) -> Op[g.Task]:
    return Op("POST", f"/api/v1/tasks/{task_id}/restore", model(g.Task), headers=if_match(version))


def archive_task(task_id: str, version: int) -> Op[g.Task]:
    return Op("DELETE", f"/api/v1/tasks/{task_id}", model(g.Task), headers=if_match(version))


def delete_task_permanently(task_id: str, version: int) -> Op[None]:
    return Op(
        "DELETE", f"/api/v1/tasks/{task_id}", nothing, params={"permanent": "true"}, headers=if_match(version)
    )


def add_comment(task_id: str, body: str) -> Op[g.Comment]:
    return Op("POST", f"/api/v1/tasks/{task_id}/comments", model(g.Comment), body={"body": body})


def task_feedback(
    task_id: str, signal: str, duration: str | None, notification_id: str | None
) -> Op[g.FeedbackAccepted]:
    body = query(signal=signal, duration=duration, notification_id=notification_id)
    return Op("POST", f"/api/v1/tasks/{task_id}/feedback", model(g.FeedbackAccepted), body=body)


def decompose_task(task_id: str) -> Op[g.AgentJob]:
    return Op("POST", f"/api/v1/tasks/{task_id}/decompose", model(g.AgentJob))


def list_subtasks(task_id: str) -> Op[g.SubtaskList]:
    return Op("GET", f"/api/v1/tasks/{task_id}/subtasks", model(g.SubtaskList))


def list_dependencies(task_id: str) -> Op[g.TaskDependencies]:
    return Op("GET", f"/api/v1/tasks/{task_id}/dependencies", model(g.TaskDependencies))


def link_dependency(task_id: str, version: int, depends_on: str) -> Op[g.Task]:
    return Op(
        "POST",
        f"/api/v1/tasks/{task_id}/dependencies",
        model(g.Task),
        body={"depends_on": depends_on},
        headers=if_match(version),
    )


def unlink_dependency(task_id: str, version: int, depends_on: str) -> Op[g.Task]:
    return Op(
        "DELETE",
        f"/api/v1/tasks/{task_id}/dependencies/{depends_on}",
        model(g.Task),
        headers=if_match(version),
    )


def list_agent_runs(task_id: str) -> Op[g.AgentRunList]:
    return Op("GET", f"/api/v1/tasks/{task_id}/agent-runs", model(g.AgentRunList))


def list_agent_jobs(cursor: str | None, **filters: Any) -> Op[g.AgentJobList]:
    return Op("GET", "/api/v1/agent-jobs", model(g.AgentJobList), params=query(cursor=cursor, **filters))


def get_agent_job(job_id: str) -> Op[g.AgentJob]:
    return Op("GET", f"/api/v1/agent-jobs/{job_id}", model(g.AgentJob))


def apply_agent_job(job_id: str) -> Op[g.AgentJobDecision]:
    return Op("POST", f"/api/v1/agent-jobs/{job_id}/apply", model(g.AgentJobDecision))


def dismiss_agent_job(job_id: str) -> Op[g.AgentJobDecision]:
    return Op("POST", f"/api/v1/agent-jobs/{job_id}/dismiss", model(g.AgentJobDecision))


def get_me() -> Op[g.Me]:
    return Op("GET", "/api/v1/me", model(g.Me))


def get_brief() -> Op[g.MorningBrief]:
    return Op("GET", "/api/v1/me/brief", model(g.MorningBrief))


def notification_feed(cursor: str | None, limit: int | None) -> Op[g.NotificationFeed]:
    return Op(
        "GET",
        "/api/v1/notifications/in-app",
        model(g.NotificationFeed),
        params=query(cursor=cursor, limit=limit),
    )


def ack_notification(notification_id: str, signal: str, duration: str | None) -> Op[g.NotificationAck]:
    body = query(signal=signal, duration=duration)
    return Op("POST", f"/api/v1/notifications/{notification_id}/ack", model(g.NotificationAck), body=body)


def list_workspaces(cursor: str | None, limit: int | None) -> Op[g.WorkspaceList]:
    return Op("GET", "/api/v1/workspaces", model(g.WorkspaceList), params=query(cursor=cursor, limit=limit))


def create_workspace(**fields: Any) -> Op[g.WorkspaceCreated]:
    return Op("POST", "/api/v1/workspaces", model(g.WorkspaceCreated), body=wire(fields))


def list_learning_suggestions() -> Op[g.LearningSuggestionList]:
    return Op("GET", "/api/v1/admin/learning/suggestions", model(g.LearningSuggestionList))


def decide_learning_suggestion(suggestion_id: str, decision: str) -> Op[g.LearningSuggestion]:
    return Op(
        "POST",
        f"/api/v1/admin/learning/suggestions/{suggestion_id}/decision",
        model(g.LearningSuggestion),
        body={"decision": decision},
    )


def job_runs(job_id: str) -> Op[g.AgentJobRuns]:
    return Op("GET", f"/api/v1/admin/agent-jobs/{job_id}/runs", model(g.AgentJobRuns))


def list_outbox(cursor: str | None, **filters: Any) -> Op[g.OutboxList]:
    return Op("GET", "/api/v1/admin/outbox", model(g.OutboxList), params=query(cursor=cursor, **filters))


def replay_outbox(entry_id: str) -> Op[g.OutboxEntry]:
    return Op("POST", f"/api/v1/admin/outbox/{entry_id}/replay", model(g.OutboxEntry))
