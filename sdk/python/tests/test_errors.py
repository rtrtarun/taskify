"""Every error code maps to its exception; unknown codes fall back to the status."""

from __future__ import annotations

import httpx
import pytest

import taskify
from taskify import errors

from .helpers import Recorder, error_json, ok

CASES = [
    (400, "invalid_request", errors.InvalidRequestError),
    (422, "validation_failed", errors.ValidationError),
    (409, "invalid_transition", errors.InvalidTransitionError),
    (401, "unauthorized", errors.AuthError),
    (403, "forbidden", errors.ForbiddenError),
    (404, "not_found", errors.NotFoundError),
    (409, "version_conflict", errors.VersionConflictError),
    (409, "already_exists", errors.AlreadyExistsError),
    (428, "version_required", errors.VersionRequiredError),
    (429, "rate_limited", errors.RateLimitError),
    (409, "agent_disabled", errors.AgentDisabledError),
    (409, "stale_version", errors.StaleVersionError),
    (409, "already_decided", errors.AlreadyDecidedError),
    (409, "not_awaiting_approval", errors.NotAwaitingApprovalError),
    (409, "not_dead_letter", errors.NotDeadLetterError),
    (409, "dependency_cycle", errors.DependencyCycleError),
    (502, "upstream_error", errors.UpstreamError),
    (503, "upstream_unavailable", errors.UpstreamError),
    (500, "internal_error", errors.ServerError),
]


@pytest.mark.parametrize(("status", "code", "exc"), CASES)
def test_each_code_maps_to_its_exception(status: int, code: str, exc: type[Exception]) -> None:
    # A write, so a 429 or 503 is not retried and surfaces at once.
    rec = Recorder(ok(error_json(code, "nope"), status, {"X-Request-ID": "req-1"}))
    with pytest.raises(exc) as info:
        rec.sync_client().comments.add("t", "hi")
    e = info.value
    assert isinstance(e, taskify.TaskifyError)
    assert (e.status, e.code, e.request_id) == (status, code, "req-1")
    assert e.message == "nope"


def test_every_documented_code_is_covered() -> None:
    assert {c for _, c, _ in CASES} == set(errors._BY_CODE)


@pytest.mark.parametrize(
    ("status", "exc"),
    [
        (401, errors.AuthError),
        (404, errors.NotFoundError),
        (418, errors.TaskifyError),
        (500, errors.ServerError),
    ],
)
def test_unknown_code_falls_back_to_status(status: int, exc: type[Exception]) -> None:
    rec = Recorder(ok(error_json("some_future_code"), status))
    with pytest.raises(exc) as info:
        rec.sync_client().comments.add("t", "hi")
    assert info.value.code == "some_future_code"  # type: ignore[attr-defined]


def test_a_body_that_is_not_json_still_raises_by_status() -> None:
    rec = Recorder(httpx.Response(502, text="<html>bad gateway</html>"))
    with pytest.raises(errors.ServerError):
        rec.sync_client().comments.add("t", "hi")


def test_version_conflict_carries_the_current_version() -> None:
    rec = Recorder(ok(error_json("version_conflict", current_version=7), 409))
    with pytest.raises(errors.VersionConflictError) as info:
        rec.sync_client().comments.add("t", "hi")
    assert info.value.current_version == 7


def test_version_conflict_without_a_version_says_none() -> None:
    rec = Recorder(ok(error_json("version_conflict"), 409))
    with pytest.raises(errors.VersionConflictError) as info:
        rec.sync_client().comments.add("t", "hi")
    assert info.value.current_version is None


def test_rate_limit_carries_retry_after() -> None:
    rec = Recorder(ok(error_json("rate_limited"), 429, {"Retry-After": "12"}))
    with pytest.raises(errors.RateLimitError) as info:
        rec.sync_client().comments.add("t", "hi")
    assert info.value.retry_after == 12.0
