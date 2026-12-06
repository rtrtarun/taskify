"""TaskifyClient (sync) and AsyncTaskifyClient."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from types import TracebackType
from typing import Any, TypeVar

import httpx

from . import _generated as g
from . import _ops as ops
from ._core import RETRY_STATUSES, Core
from ._ops import Op
from .auth import TokenSource
from .resources import aio, sync

T = TypeVar("T")

DEFAULT_TIMEOUT = 30.0


def _version() -> str:
    from . import __version__

    return __version__


class TaskifyClient:
    """Blocking client.

        client = TaskifyClient("https://taskify.example", token=token)
        task = client.tasks.create(workspace_id="ws1", title="Fix checkout")

    `token` is a string, a callable returning one (called on every request), or
    left out to read `TASKIFY_TOKEN`. Only `GET` requests are retried
    (connection errors, 429, 503); a write is sent once.
    """

    def __init__(
        self,
        base_url: str,
        token: TokenSource = None,
        *,
        timeout: float = DEFAULT_TIMEOUT,
        max_retries: int = 3,
        backoff: float = 0.5,
        http_client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._core = Core(
            base_url, token, version=_version(), max_retries=max_retries, backoff=backoff, sleep=sleep
        )
        self._http = http_client or httpx.Client(timeout=timeout)
        self._owns_http = http_client is None
        self.tasks = sync.Tasks(self)
        self.comments = sync.Comments(self)
        self.agent_jobs = sync.AgentJobs(self)
        self.notifications = sync.Notifications(self)
        self.admin = sync.Admin(self)

    def __repr__(self) -> str:
        return f"<TaskifyClient base_url={self._core.base_url!r}>"

    def run(self, op: Op[T]) -> T:
        core = self._core
        attempt = 0
        while True:
            response: httpx.Response | None = None
            try:
                response = self._http.request(**core.request_args(op))
            except httpx.HTTPError as exc:
                if not core.can_retry(op, attempt):
                    raise core.connection_error(exc, op) from None
            else:
                if response.status_code not in RETRY_STATUSES or not core.can_retry(op, attempt):
                    return core.result(op, response)  # type: ignore[no-any-return]
            assert core.sleep is not None
            core.sleep(core.delay(attempt, response))
            attempt += 1

    def me(self) -> g.Me:
        return self.run(ops.get_me())

    def brief(self) -> g.MorningBrief:
        return self.run(ops.get_brief())

    def close(self) -> None:
        if self._owns_http:
            self._http.close()

    def __enter__(self) -> TaskifyClient:
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()


class AsyncTaskifyClient:
    """The same API as `TaskifyClient`, awaited. Use it with `async with`."""

    def __init__(
        self,
        base_url: str,
        token: TokenSource = None,
        *,
        timeout: float = DEFAULT_TIMEOUT,
        max_retries: int = 3,
        backoff: float = 0.5,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._core = Core(base_url, token, version=_version(), max_retries=max_retries, backoff=backoff)
        self._http = http_client or httpx.AsyncClient(timeout=timeout)
        self._owns_http = http_client is None
        self.tasks = aio.Tasks(self)
        self.comments = aio.Comments(self)
        self.agent_jobs = aio.AgentJobs(self)
        self.notifications = aio.Notifications(self)
        self.admin = aio.Admin(self)

    def __repr__(self) -> str:
        return f"<AsyncTaskifyClient base_url={self._core.base_url!r}>"

    async def run(self, op: Op[T]) -> T:
        core = self._core
        attempt = 0
        while True:
            response: httpx.Response | None = None
            try:
                response = await self._http.request(**core.request_args(op))
            except httpx.HTTPError as exc:
                if not core.can_retry(op, attempt):
                    raise core.connection_error(exc, op) from None
            else:
                if response.status_code not in RETRY_STATUSES or not core.can_retry(op, attempt):
                    return core.result(op, response)  # type: ignore[no-any-return]
            await asyncio.sleep(core.delay(attempt, response))
            attempt += 1

    async def me(self) -> g.Me:
        return await self.run(ops.get_me())

    async def brief(self) -> g.MorningBrief:
        return await self.run(ops.get_brief())

    async def aclose(self) -> None:
        if self._owns_http:
            await self._http.aclose()

    async def __aenter__(self) -> AsyncTaskifyClient:
        return self

    async def __aexit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: TracebackType | None
    ) -> None:
        await self.aclose()
