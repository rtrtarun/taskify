# Benchmarks

This file gives the latency of the three paths that have targets in [architecture.md](architecture.md) section 6.2. We measured them through the full service against PostgreSQL 16.

## How to run

```bash
DATABASE_URL=postgres://taskify:taskify@localhost:5433/taskify?sslmode=disable \
  go test -run '^$' -bench . -benchtime 2000x ./tests/bench/
```

Each benchmark makes its own database. Thus, you can run it against each server where the role can make databases. It reports P50, P95, and P99 in milliseconds, next to the Go mean (`ns/op`).

| Benchmark | Measures |
| --- | --- |
| `BenchmarkWritePath` | `POST /api/v1/tasks`: authentication, one transaction that writes the task and its outbox row, the response |
| `BenchmarkReadPath` | `GET /api/v1/tasks?assignee_id=…&status=todo&limit=50` over 5,000 tasks for 50 assignees |
| `BenchmarkDispatch` | The time from the return of the create request (after the commit) until the mock AgentPulse receives `/notify`. The relay runs as in production. |

The benchmark serves the requests in the same process, with no network hop to the client. Thus, the HTTP figures are handler latency. The service connects to the database over the network, as in production.

## Results

Recorded on 2026-11-18, with 2,000 iterations for each benchmark, on one machine: Intel Core i5-1335U (12 threads), Windows 11, Docker Desktop with PostgreSQL 16.

### Benchmark in a Linux container on the Docker network of the database

This configuration is the nearest to a deployment: the service and PostgreSQL are on the same Linux network.

| Path | Target | P50 | P95 | P99 | Met |
| --- | --- | --- | --- | --- | --- |
| Write | P95 < 15 ms, P99 < 30 ms | 3.0 ms | 6.6 ms | 10.6 ms | Yes |
| Read | P95 < 8 ms | 0.8 ms | 2.0 ms | 2.8 ms | Yes |
| Dispatch | P95 < 150 ms, P99 < 400 ms | 3.4 ms | 8.2 ms | 12.5 ms | Yes |

### Benchmark on the Windows host, database in Docker

| Path | Target | P50 | P95 | P99 | Met |
| --- | --- | --- | --- | --- | --- |
| Write | P95 < 15 ms, P99 < 30 ms | 9.1 ms | 24.9 ms | 38.4 ms | No |
| Read | P95 < 8 ms | 3.3 ms | 7.6 ms | 17.2 ms | Yes, P95 only |
| Dispatch | P95 < 150 ms, P99 < 400 ms | 3.9 ms | 7.6 ms | 12.0 ms | Yes |

**Why the write path is slower than the target here.** Each database round trip goes from Windows into the Linux VM of Docker Desktop. This adds approximately one millisecond to each round trip. A task write makes several round trips (begin, workspace check, task insert, outbox insert, commit), so the overhead increases with each trip. When the network hop is local, the same code is well below the target. This configuration is a developer machine, not a deployment. After this run, task creation stopped a watcher delete that it did not need. This change removed one round trip from each create.

**Why dispatch is much faster than the target.** A commit wakes the relay in the same process immediately. The 200 ms poll interval applies only to rows that a different replica writes, and the benchmark does not test that case. That interval is the limit for cross-replica dispatch (section 6.2).

## Not measured

- Throughput under concurrent load. These numbers are the latencies of one client.
- Cross-replica dispatch latency. There, the 200 ms poll is the largest part.
- A real AgentPulse. The mock answers immediately. A real AgentPulse adds its own latency to dispatch.
