"""Where the bearer token comes from."""

from __future__ import annotations

import os
from collections.abc import Callable

from .errors import AuthError

TokenSource = str | Callable[[], str] | None

ENV_VAR = "TASKIFY_TOKEN"


def resolve_token(source: TokenSource) -> str:
    """Returns the token to send now.

    A string is used as is. A callable is called on every request, so it can
    supply a refreshed token. With neither, `TASKIFY_TOKEN` is read.
    """
    token = source() if callable(source) else source
    if token is None:
        token = os.environ.get(ENV_VAR)
    if not token:
        raise AuthError(f"no token: pass token=... or set {ENV_VAR}")
    return token
