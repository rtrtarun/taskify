"""A handle on an agent job, with `wait()` for jobs that run in the background."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable

from . import _generated as g
from ._ops import JOB_ACTIVE
from .errors import JobTimeoutError


def _active(job: g.AgentJob) -> bool:
    return job.status.value in JOB_ACTIVE


class Job:
    """An agent job. `data` is the latest copy the server sent."""

    def __init__(self, data: g.AgentJob, fetch: Callable[[str], g.AgentJob]) -> None:
        self.data = data
        self._fetch = fetch

    @property
    def id(self) -> str:
        return str(self.data.id)

    def refresh(self) -> g.AgentJob:
        self.data = self._fetch(self.id)
        return self.data

    def wait(self, timeout: float = 60.0, interval: float = 1.0) -> g.AgentJob:
        """Polls until the job leaves `pending` and `running`.

        A job waiting for approval has left them: the person's decision is
        not something to wait for here. Raises `JobTimeoutError` after `timeout` seconds.
        """
        deadline = time.monotonic() + timeout
        while _active(self.data):
            if time.monotonic() >= deadline:
                raise JobTimeoutError(f"job {self.id} still {self.data.status.value} after {timeout}s")
            time.sleep(min(interval, max(0.0, deadline - time.monotonic())))
            self.refresh()
        return self.data


class AsyncJob:
    def __init__(self, data: g.AgentJob, fetch: Callable[[str], Awaitable[g.AgentJob]]) -> None:
        self.data = data
        self._fetch = fetch

    @property
    def id(self) -> str:
        return str(self.data.id)

    async def refresh(self) -> g.AgentJob:
        self.data = await self._fetch(self.id)
        return self.data

    async def wait(self, timeout: float = 60.0, interval: float = 1.0) -> g.AgentJob:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while _active(self.data):
            if loop.time() >= deadline:
                raise JobTimeoutError(f"job {self.id} still {self.data.status.value} after {timeout}s")
            await asyncio.sleep(min(interval, max(0.0, deadline - loop.time())))
            await self.refresh()
        return self.data
