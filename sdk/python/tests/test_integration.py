"""The SDK against a real Taskify server (M15-03): create, paginated list, update,
conflict, comment, complete, decompose and wait, approve."""

from __future__ import annotations

import time
from typing import Any

import httpx
import pytest

import taskify
from taskify import AsyncTaskifyClient, TaskifyClient, models

from .conftest import Server, Tenant

pytestmark = pytest.mark.integration


def script_llm(server: Server, match: str, answers: list[dict[str, Any]]) -> None:
    r = httpx.post(f"{server.llm_url}/_mock/scripts", json=[{"match": match, "answers": answers}])
    r.raise_for_status()


def agents(server: Server, t: Tenant, only: str, hitl: bool) -> None:
    every = ["triage", "decomposer", "blocker_investigator", "digest", "learning"]
    r = httpx.patch(
        f"{server.url}/api/v1/workspaces/{t.workspace}/settings",
        json={
            "agent_settings": {
                "agents_enabled": True,
                "require_hitl_for_all": hitl,
                "disabled_agents": [a for a in every if a != only],
            }
        },
        headers={"Authorization": f"Bearer {t.admin}"},
    )
    r.raise_for_status()


def test_create_get_update_comment_complete(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        assert c.me().user_id == "usr_bob"
        task = c.tasks.create(
            workspace_id=tenant.workspace, title="Ship it", assignee_id="usr_bob", labels=["a"]
        )
        assert (task.status, task.version) == (models.TaskStatus.todo, 1)

        task = c.tasks.update(task, priority="p1_critical", description="Cut the tag")
        assert (task.priority, task.version) == (models.Priority.p1_critical, 2)

        comment = c.comments.add(str(task.id), "Starting <b>now</b>")
        assert comment.body == "Starting <b>now</b>"

        detail = c.tasks.get(str(task.id))
        assert [x.body for x in detail.comments] == ["Starting <b>now</b>"]

        done = c.tasks.complete(detail)
        assert done.status == models.TaskStatus.completed
        assert [t.title for t in c.tasks.list(status="completed")] == ["Ship it"]


def test_a_stale_update_raises_a_conflict_with_the_current_version(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        task = c.tasks.create(workspace_id=tenant.workspace, title="Shared")
        stale = task
        task = c.tasks.update(task, priority="p2_high")
        with pytest.raises(taskify.VersionConflictError) as info:
            c.tasks.update(stale, priority="p1_critical")
        assert info.value.current_version == task.version == 2
        assert c.tasks.get(str(task.id)).priority == models.Priority.p2_high  # nothing lost, nothing retried


def test_list_paginates_across_cursors(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        made = {str(c.tasks.create(workspace_id=tenant.workspace, title=f"T{i}").id) for i in range(5)}
        seen = [str(t.id) for t in c.tasks.list(limit=2)]
        assert len(seen) == 5 and set(seen) == made  # three pages of 2, 2, 1; no duplicates


def test_errors_are_typed(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        with pytest.raises(taskify.NotFoundError):
            c.tasks.get("00000000-0000-4000-8000-000000000000")
        with pytest.raises(taskify.TaskifyError) as info:
            c.tasks.create(workspace_id="no_such_workspace", title="x")
        assert info.value.code is not None
    with TaskifyClient(server.url, "not-a-token") as c, pytest.raises(taskify.AuthError):
        c.tasks.get("00000000-0000-4000-8000-000000000000")


def test_a_member_cannot_use_admin_endpoints(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c, pytest.raises(taskify.ForbiddenError):
        list(c.admin.outbox())
    with TaskifyClient(server.url, tenant.admin) as c:
        assert isinstance(list(c.admin.outbox()), list)


def test_another_tenants_task_is_not_found(server: Server, tenant: Tenant) -> None:
    from .conftest import make_token

    with TaskifyClient(server.url, tenant.member) as c:
        task = c.tasks.create(workspace_id=tenant.workspace, title="Mine")
    with (
        TaskifyClient(server.url, make_token("tenant_other", "usr_x")) as other,
        pytest.raises(taskify.NotFoundError),
    ):
        other.tasks.get(str(task.id))


def test_link_a_dependency_refuse_a_cycle_and_unlink(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        first = c.tasks.create(workspace_id=tenant.workspace, title="Pour the foundation")
        second = c.tasks.create(workspace_id=tenant.workspace, title="Raise the walls")

        second = c.tasks.link(second, str(first.id))
        assert (second.status, second.blocked_reason) == (
            models.TaskStatus.blocked,
            models.BlockedReason.dependency,
        )
        deps = c.tasks.dependencies(str(second.id))
        assert [str(t.id) for t in deps.depends_on] == [str(first.id)]
        assert [str(t.id) for t in c.tasks.dependencies(str(first.id)).dependents] == [str(second.id)]

        with pytest.raises(taskify.DependencyCycleError):
            c.tasks.link(first, str(second.id))
        with pytest.raises(taskify.ValidationError):
            c.tasks.link(first, str(first.id))
        stale = models.Task.model_validate({**second.model_dump(mode="json"), "version": 1})
        with pytest.raises(taskify.VersionConflictError):
            c.tasks.link(stale, str(first.id))

        second = c.tasks.unlink(second, str(first.id))
        assert (second.status, second.blocked_reason) == (models.TaskStatus.todo, None)
        assert c.tasks.dependencies(str(second.id)).depends_on == []


def test_decompose_and_wait(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        task = c.tasks.create(workspace_id=tenant.workspace, title="Launch the store")
        agents(server, tenant, "decomposer", hitl=False)
        tid = str(task.id)
        script_llm(
            server,
            tid,
            [
                {
                    "tool_calls": [
                        {
                            "name": "CreateSubtaskDAG",
                            "arguments": {
                                "parent_task_id": tid,
                                "reasoning": "Two steps.",
                                "subtasks": [
                                    {"title": "Build the catalogue"},
                                    {"title": "Open the doors", "depends_on": ["Build the catalogue"]},
                                ],
                            },
                        }
                    ]
                },
                {"content": "Split into two subtasks."},
            ],
        )
        job = c.tasks.decompose(tid)
        done = job.wait(timeout=30, interval=0.1)
        assert done.status == models.AgentJobStatus.completed
        subs = c.tasks.subtasks(tid)
        assert sorted(s.task.title for s in subs) == ["Build the catalogue", "Open the doors"]
        assert [len(s.depends_on) for s in sorted(subs, key=lambda s: s.task.title)] == [0, 1]


def test_approve_a_proposal(server: Server, tenant: Tenant) -> None:
    with TaskifyClient(server.url, tenant.member) as c:
        task = c.tasks.create(workspace_id=tenant.workspace, title="Payments are down")
        agents(server, tenant, "triage", hitl=True)
        tid = str(task.id)
        script_llm(
            server,
            tid,
            [
                {
                    "tool_calls": [
                        {
                            "name": "UpdateTaskAttributes",
                            "arguments": {
                                "task_id": tid,
                                "priority": "p1_critical",
                                "reasoning": "Down for everyone.",
                            },
                        }
                    ]
                },
                {"content": "Proposed a priority."},
            ],
        )
        c.tasks.update(task, description="Please look at this")  # wakes the triage agent
        deadline = time.time() + 20
        jobs: list[models.AgentJob] = []
        while not jobs and time.time() < deadline:
            jobs = list(c.agent_jobs.list(task_id=tid, status="awaiting_approval"))
            time.sleep(0.1)
        assert len(jobs) == 1
        assert c.tasks.get(tid).priority == models.Priority.p3_medium  # nothing before the decision

        decided = c.agent_jobs.apply(str(jobs[0].id))
        assert decided.changed is True
        assert c.tasks.get(tid).priority == models.Priority.p1_critical


async def test_async_client_end_to_end(server: Server, tenant: Tenant) -> None:
    async with AsyncTaskifyClient(server.url, tenant.member) as c:
        task = await c.tasks.create(workspace_id=tenant.workspace, title="Async one")
        task = await c.tasks.update(task, priority="p2_high")
        await c.comments.add(str(task.id), "hello")
        titles = [t.title async for t in c.tasks.list(limit=1)]
        assert titles == ["Async one"]
        with pytest.raises(taskify.VersionConflictError):
            await c.tasks.update(
                models.Task.model_validate({**task.model_dump(mode="json"), "version": 1}), title="stale"
            )
