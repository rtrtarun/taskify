"""Resources of the async client: the same methods as `sync.py`, awaited.

The request definitions are in `_ops`.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from .. import _generated as g
from .. import _ops as ops
from ..jobs import AsyncJob
from ..pagination import AsyncRunner, aiterate

Versioned = g.Task | g.TaskDetail
_list = list  # `list` is a method name inside the classes below


class Tasks:
    def __init__(self, c: AsyncRunner) -> None:
        self._c = c

    async def create(self, *, workspace_id: str, title: str, **fields: Any) -> g.Task:
        return await self._c.run(ops.create_task(workspace_id=workspace_id, title=title, **fields))

    async def get(self, task_id: str) -> g.TaskDetail:
        return await self._c.run(ops.get_task(task_id))

    def list(self, *, limit: int | None = None, **filters: Any) -> AsyncIterator[g.Task]:
        """Every matching task, following cursors.

        Filters: status, priority, assignee_id, id_prefix, updated_since.
        """
        return aiterate(self._c, lambda cur: ops.list_tasks(cur, limit=limit, **filters), lambda p: p.tasks)

    async def update(self, task: Versioned, **changes: Any) -> g.Task:
        """Changes a task, sending its `version` as `If-Match`.

        A stale version raises `VersionConflictError`; nothing is retried.
        """
        return await self._c.run(ops.update_task(str(task.id), task.version, changes))

    async def complete(self, task: Versioned, *, notification_id: str | None = None) -> g.Task:
        return await self._c.run(ops.complete_task(str(task.id), task.version, notification_id))

    async def restore(self, task: Versioned) -> g.Task:
        return await self._c.run(ops.restore_task(str(task.id), task.version))

    async def archive(self, task: Versioned) -> g.Task:
        return await self._c.run(ops.archive_task(str(task.id), task.version))

    async def delete_permanently(self, task: Versioned) -> None:
        await self._c.run(ops.delete_task_permanently(str(task.id), task.version))

    async def feedback(
        self, task_id: str, signal: str, *, duration: str | None = None, notification_id: str | None = None
    ) -> g.FeedbackAccepted:
        return await self._c.run(ops.task_feedback(task_id, signal, duration, notification_id))

    async def decompose(self, task_id: str) -> AsyncJob:
        """Asks the decomposer agent to split a task. Use `job.wait()` for the result."""
        job = await self._c.run(ops.decompose_task(task_id))
        return AsyncJob(job, lambda jid: self._c.run(ops.get_agent_job(jid)))

    async def subtasks(self, task_id: str) -> _list[g.Subtask]:
        return (await self._c.run(ops.list_subtasks(task_id))).subtasks

    async def dependencies(self, task_id: str) -> g.TaskDependencies:
        """The tasks a task waits on (`depends_on`) and the tasks that wait on it (`dependents`)."""
        return await self._c.run(ops.list_dependencies(task_id))

    async def link(self, task: Versioned, depends_on: str) -> g.Task:
        """Makes `task` wait on `depends_on`, sending the task's `version` as `If-Match`.

        A link that would close a cycle raises `DependencyCycleError`, a link
        to the task itself `ValidationError`, and a stale version
        `VersionConflictError`. Nothing is retried.
        """
        return await self._c.run(ops.link_dependency(str(task.id), task.version, depends_on))

    async def unlink(self, task: Versioned, depends_on: str) -> g.Task:
        """Stops `task` waiting on `depends_on`, sending the task's `version` as `If-Match`."""
        return await self._c.run(ops.unlink_dependency(str(task.id), task.version, depends_on))

    async def agent_runs(self, task_id: str) -> _list[g.AgentJobRuns]:
        return (await self._c.run(ops.list_agent_runs(task_id))).agent_runs


class Comments:
    def __init__(self, c: AsyncRunner) -> None:
        self._c = c

    async def add(self, task_id: str, body: str) -> g.Comment:
        return await self._c.run(ops.add_comment(task_id, body))


class AgentJobs:
    def __init__(self, c: AsyncRunner) -> None:
        self._c = c

    def list(self, *, limit: int | None = None, **filters: Any) -> AsyncIterator[g.AgentJob]:
        """Filters: status, task_id, agent_type."""
        return aiterate(
            self._c, lambda cur: ops.list_agent_jobs(cur, limit=limit, **filters), lambda p: p.agent_jobs
        )

    async def get(self, job_id: str) -> g.AgentJob:
        return await self._c.run(ops.get_agent_job(job_id))

    async def apply(self, job_id: str) -> g.AgentJobDecision:
        """Approves a proposal. Raises `StaleVersionError` if the task moved on."""
        return await self._c.run(ops.apply_agent_job(job_id))

    async def dismiss(self, job_id: str) -> g.AgentJobDecision:
        return await self._c.run(ops.dismiss_agent_job(job_id))


class Notifications:
    def __init__(self, c: AsyncRunner) -> None:
        self._c = c

    def list(self, *, limit: int | None = None) -> AsyncIterator[g.InAppNotification]:
        return aiterate(self._c, lambda cur: ops.notification_feed(cur, limit), lambda p: p.notifications)

    async def ack(
        self, notification_id: str, signal: str, *, duration: str | None = None
    ) -> g.NotificationAck:
        return await self._c.run(ops.ack_notification(notification_id, signal, duration))


class Admin:
    def __init__(self, c: AsyncRunner) -> None:
        self._c = c

    def workspaces(self, *, limit: int | None = None) -> AsyncIterator[g.WorkspaceListItem]:
        return aiterate(self._c, lambda cur: ops.list_workspaces(cur, limit), lambda p: p.workspaces)

    async def create_workspace(self, *, id: str, name: str) -> g.WorkspaceCreated:
        return await self._c.run(ops.create_workspace(id=id, name=name))

    async def learning_suggestions(self) -> _list[g.LearningSuggestion]:
        return (await self._c.run(ops.list_learning_suggestions())).suggestions

    async def decide_learning_suggestion(self, suggestion_id: str, decision: str) -> g.LearningSuggestion:
        return await self._c.run(ops.decide_learning_suggestion(suggestion_id, decision))

    async def job_runs(self, job_id: str) -> g.AgentJobRuns:
        return await self._c.run(ops.job_runs(job_id))

    def outbox(self, **filters: Any) -> AsyncIterator[g.OutboxEntry]:
        return aiterate(self._c, lambda cur: ops.list_outbox(cur, **filters), lambda p: p.entries)

    async def replay_outbox(self, entry_id: str) -> g.OutboxEntry:
        return await self._c.run(ops.replay_outbox(entry_id))
