"""One exception per error code in the contract (`Error.error.code`).

Clients branch on the code, never on the message. A code this SDK does not
know falls back to the HTTP status. No exception carries a request header, so
the token cannot leak through one.
"""

from __future__ import annotations

from typing import Any


class TaskifyError(Exception):
    """Base class. `code` is `error.code` from the server, or a status-based fallback."""

    def __init__(
        self,
        message: str,
        *,
        status: int | None = None,
        code: str | None = None,
        details: dict[str, Any] | None = None,
        request_id: str | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.details = details or {}
        self.request_id = request_id

    def __str__(self) -> str:
        bits = [self.message]
        if self.status is not None:
            bits.append(f"(status {self.status}, code {self.code})")
        if self.request_id:
            bits.append(f"[request {self.request_id}]")
        return " ".join(bits)


class TaskifyConnectionError(TaskifyError):
    """The server could not be reached, or did not answer in time."""


class InvalidRequestError(TaskifyError): ...  # invalid_request


class ValidationError(TaskifyError): ...  # validation_failed


class InvalidTransitionError(TaskifyError): ...  # invalid_transition


class AuthError(TaskifyError): ...  # unauthorized


class ForbiddenError(TaskifyError): ...  # forbidden


class NotFoundError(TaskifyError): ...  # not_found


class AlreadyExistsError(TaskifyError): ...  # already_exists


class VersionRequiredError(TaskifyError): ...  # version_required


class AgentDisabledError(TaskifyError): ...  # agent_disabled


class StaleVersionError(TaskifyError): ...  # stale_version: a proposal is out of date


class AlreadyDecidedError(TaskifyError): ...  # already_decided


class NotAwaitingApprovalError(TaskifyError): ...  # not_awaiting_approval


class NotDeadLetterError(TaskifyError): ...  # not_dead_letter


class DependencyCycleError(TaskifyError): ...  # dependency_cycle: the link would close a cycle


class UpstreamError(TaskifyError): ...  # upstream_error, upstream_unavailable


class ServerError(TaskifyError): ...  # internal_error, or any 5xx


class VersionConflictError(TaskifyError):
    """version_conflict: someone else changed the task. Nothing was retried.

    `current_version` is the server's version, or None if it did not say.
    """

    @property
    def current_version(self) -> int | None:
        v = self.details.get("current_version")
        return v if isinstance(v, int) else None


class RateLimitError(TaskifyError):
    """rate_limited. `retry_after` is the server's hint in seconds, if given."""

    def __init__(self, message: str, *, retry_after: float | None = None, **kw: Any) -> None:
        super().__init__(message, **kw)
        self.retry_after = retry_after


class JobTimeoutError(TaskifyError):
    """`job.wait()` gave up before the job left `pending` and `running`."""


_BY_CODE: dict[str, type[TaskifyError]] = {
    "invalid_request": InvalidRequestError,
    "validation_failed": ValidationError,
    "invalid_transition": InvalidTransitionError,
    "unauthorized": AuthError,
    "forbidden": ForbiddenError,
    "not_found": NotFoundError,
    "version_conflict": VersionConflictError,
    "already_exists": AlreadyExistsError,
    "version_required": VersionRequiredError,
    "rate_limited": RateLimitError,
    "agent_disabled": AgentDisabledError,
    "stale_version": StaleVersionError,
    "already_decided": AlreadyDecidedError,
    "not_awaiting_approval": NotAwaitingApprovalError,
    "not_dead_letter": NotDeadLetterError,
    "dependency_cycle": DependencyCycleError,
    "upstream_error": UpstreamError,
    "upstream_unavailable": UpstreamError,
    "internal_error": ServerError,
}

_BY_STATUS: dict[int, type[TaskifyError]] = {
    400: InvalidRequestError,
    401: AuthError,
    403: ForbiddenError,
    404: NotFoundError,
    422: ValidationError,
    429: RateLimitError,
}


def error_from_response(status: int, body: Any, headers: Any, request_id: str | None) -> TaskifyError:
    """Builds the exception for an error response. `body` is the decoded JSON, if any."""
    err = body.get("error") if isinstance(body, dict) else None
    code = err.get("code") if isinstance(err, dict) and isinstance(err.get("code"), str) else None
    message = err.get("message") if isinstance(err, dict) and isinstance(err.get("message"), str) else None
    details = err.get("details") if isinstance(err, dict) and isinstance(err.get("details"), dict) else None
    cls = _BY_CODE.get(code) if code else None
    if cls is None:
        cls = _BY_STATUS.get(status) or (ServerError if status >= 500 else TaskifyError)
    kw: dict[str, Any] = {"status": status, "code": code, "details": details, "request_id": request_id}
    text = message or f"HTTP {status}"
    if cls is RateLimitError:
        retry_after = _retry_after(headers)
        return RateLimitError(text, retry_after=retry_after, **kw)
    return cls(text, **kw)


def _retry_after(headers: Any) -> float | None:
    raw = headers.get("Retry-After") if headers is not None else None
    try:
        return max(0.0, float(raw)) if raw is not None else None
    except (TypeError, ValueError):
        return None
