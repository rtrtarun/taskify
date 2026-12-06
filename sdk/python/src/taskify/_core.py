"""Request preparation, response handling, and retry policy, shared by both clients."""

from __future__ import annotations

import random
from collections.abc import Callable
from typing import Any

import httpx

from ._ops import Op
from .auth import TokenSource, resolve_token
from .errors import TaskifyConnectionError, TaskifyError, error_from_response

RETRY_STATUSES = frozenset({429, 503})
MAX_BACKOFF = 30.0


def user_agent(version: str) -> str:
    return f"taskify-sdk/{version} python-httpx/{httpx.__version__}"


class Core:
    def __init__(
        self,
        base_url: str,
        token: TokenSource,
        *,
        version: str,
        max_retries: int,
        backoff: float,
        sleep: Callable[[float], None] | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self._token = token
        self.max_retries = max_retries
        self.backoff = backoff
        self._ua = user_agent(version)
        self.sleep = sleep

    def __repr__(self) -> str:  # never shows the token
        return f"<{type(self).__name__} base_url={self.base_url!r}>"

    def request_args(self, op: Op[Any]) -> dict[str, Any]:
        headers = {
            "Authorization": f"Bearer {resolve_token(self._token)}",
            "Accept": "application/json",
            "User-Agent": self._ua,
            **op.headers,
        }
        args: dict[str, Any] = {"method": op.method, "url": self.base_url + op.path, "headers": headers}
        if op.params:
            args["params"] = op.params
        if op.body is not None:
            args["json"] = op.body
        return args

    def can_retry(self, op: Op[Any], attempt: int) -> bool:
        return op.idempotent and attempt < self.max_retries

    def delay(self, attempt: int, response: httpx.Response | None) -> float:
        hint = response.headers.get("Retry-After") if response is not None else None
        if hint is not None:
            try:
                return float(min(MAX_BACKOFF, max(0.0, float(hint))))
            except ValueError:
                pass
        base: float = self.backoff * (2.0**attempt)
        return min(MAX_BACKOFF, base) * (0.5 + random.random() / 2)

    def connection_error(self, exc: httpx.HTTPError, op: Op[Any]) -> TaskifyConnectionError:
        # Only the exception type and the path: no headers, so no token.
        return TaskifyConnectionError(f"{type(exc).__name__} calling {op.method} {op.path}")

    def result(self, op: Op[Any], response: httpx.Response) -> Any:
        request_id = response.headers.get("X-Request-ID")
        if response.status_code >= 400:
            raise error_from_response(response.status_code, _json(response), response.headers, request_id)
        if response.status_code == 204 or not response.content:
            return op.parse(None)
        data = _json(response)
        if data is None:
            raise TaskifyError(
                "the server sent a body that is not JSON", status=response.status_code, request_id=request_id
            )
        return op.parse(data)


def _json(response: httpx.Response) -> Any:
    try:
        return response.json()
    except ValueError:
        return None
