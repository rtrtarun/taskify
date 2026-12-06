"""Starts a local Taskify server for the integration tests (M15-03, M15-04).

Like web/e2e/global-setup.ts: a throwaway migrated database, the mock
AgentPulse, the mock model, and the server, all built from this checkout and
removed afterwards. The database comes from E2E_DATABASE_URL (a role with
CREATEDB), by default the compose Postgres on localhost:5433. Without `go`
on the PATH the integration tests are skipped; with it, a failure to start
is a failure, not a skip.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import shutil
import subprocess
import tempfile
import time
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[3]
API_PORT = int(os.environ.get("SDK_API_PORT", "8092"))
MOCK_PORT = int(os.environ.get("SDK_MOCK_PORT", "9192"))
LLM_PORT = int(os.environ.get("SDK_LLM_PORT", "9193"))
JWT_SECRET = "sdk-jwt-secret"
EXE = ".exe" if os.name == "nt" else ""


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    if shutil.which("go"):
        return
    skip = pytest.mark.skip(reason="the Go toolchain is not installed, so no local server can be built")
    for item in items:
        if "integration" in item.keywords:
            item.add_marker(skip)


def _b64(o: object) -> str:
    return base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()


def make_token(tenant: str, user: str, role: str = "member", ttl: int = 3600) -> str:
    head = _b64({"alg": "HS256", "typ": "JWT"})
    body = _b64({"sub": user, "tenant_id": tenant, "role": role, "exp": int(time.time()) + ttl})
    sig = hmac.new(JWT_SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
    return f"{head}.{body}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode()}"


@dataclass
class Server:
    url: str
    llm_url: str
    mock_url: str


def _go(*args: str) -> str:
    out = subprocess.run(["go", *args], cwd=ROOT, check=True, capture_output=True, text=True)
    return out.stdout.strip()


def _wait(url: str, what: str, procs: list[subprocess.Popen[bytes]]) -> None:
    deadline = time.time() + 60
    while time.time() < deadline:
        if any(p.poll() is not None for p in procs):
            raise RuntimeError(f"{what} exited while starting")
        try:
            if httpx.get(url, timeout=2).is_success:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.2)
    raise RuntimeError(f"{what} did not start at {url}")


@pytest.fixture(scope="session")
def server() -> Iterator[Server]:
    if not shutil.which("go"):
        pytest.skip("the Go toolchain is not installed")
    base = os.environ.get(
        "E2E_DATABASE_URL", "postgres://taskify:taskify@localhost:5433/taskify?sslmode=disable"
    )
    db_url = _go("run", "./tools/e2edb", "create", base)
    tmp = Path(tempfile.mkdtemp(prefix="taskify-sdk-"))
    procs: list[subprocess.Popen[bytes]] = []
    try:
        for name in ("taskify", "mock-agentpulse", "mock-llm"):
            _go("build", "-o", str(tmp / f"{name}{EXE}"), f"./cmd/{name}")
        env = dict(os.environ)
        procs.append(
            subprocess.Popen([str(tmp / f"mock-agentpulse{EXE}")], env={**env, "PORT": str(MOCK_PORT)})
        )
        procs.append(subprocess.Popen([str(tmp / f"mock-llm{EXE}")], env={**env, "PORT": str(LLM_PORT)}))
        procs.append(
            subprocess.Popen(
                [str(tmp / f"taskify{EXE}")],
                env={
                    **env,
                    "ENV": "production",
                    "PORT": str(API_PORT),
                    "DATABASE_URL": db_url,
                    "PUBLIC_BASE_URL": f"http://127.0.0.1:{API_PORT}",
                    "APP_BASE_URL": "http://127.0.0.1:4173",
                    "AGENTPULSE_BASE_URL": f"http://127.0.0.1:{MOCK_PORT}",
                    "AGENTPULSE_API_KEY": "sdk-key",
                    "AGENTPULSE_WEBHOOK_SECRET": "sdk-webhook-secret",
                    "JWT_SECRET": JWT_SECRET,
                    "AGENTS_ENABLED": "true",
                    "LLM_BASE_URL": f"http://127.0.0.1:{LLM_PORT}/v1",
                    "LLM_MODEL": "mock",
                    "LLM_TIMEOUT": "5s",
                    "RATE_LIMIT_RPS": "1000",
                    "RATE_LIMIT_BURST": "1000",
                    "OUTBOX_POLL_INTERVAL": "50ms",
                    "OUTBOX_RETRY_MAX_DELAY": "200ms",
                },
            )
        )
        _wait(f"http://127.0.0.1:{API_PORT}/healthz", "the Taskify server", procs)
        _wait(f"http://127.0.0.1:{MOCK_PORT}/healthz", "the mock AgentPulse", procs)
        yield Server(
            f"http://127.0.0.1:{API_PORT}", f"http://127.0.0.1:{LLM_PORT}", f"http://127.0.0.1:{MOCK_PORT}"
        )
    finally:
        for p in procs:
            p.terminate()
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
        try:
            _go("run", "./tools/e2edb", "drop", db_url)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


@dataclass
class Tenant:
    tenant: str
    workspace: str
    admin: str
    member: str
    member_id: str


@pytest.fixture
def tenant(server: Server) -> Tenant:
    """A tenant of its own with one workspace, so tests never share rows."""
    tid = f"tenant_sdk_{uuid.uuid4().hex[:10]}"
    admin = make_token(tid, "usr_admin", "admin")
    r = httpx.post(
        f"{server.url}/api/v1/workspaces",
        json={"id": "ws_sdk", "name": "SDK"},
        headers={"Authorization": f"Bearer {admin}"},
    )
    r.raise_for_status()
    return Tenant(tid, "ws_sdk", admin, make_token(tid, "usr_bob"), "usr_bob")
