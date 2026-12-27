---
name: verify
description: Run the taskify definition-of-done checks locally (build, vet, gofmt, race tests in Docker, coverage gate, web checks). Use before you report a task as done, and before you push.
---

Run these steps from the repository root in Git Bash. The local machine has no `make`, `gcc`, or `golangci-lint` (see memory: local-toolchain-limits).

1. Run `go build ./... && go vet ./...`.
2. Run `gofmt -l internal cmd tests contract`. It must show no output.
3. Run the race tests in Docker. First, start the compose Postgres with `docker compose up -d postgres`. Then run:
   `MSYS_NO_PATHCONV=1 docker run --rm --network taskify_default -e DATABASE_URL='postgres://taskify:taskify@postgres:5432/taskify?sslmode=disable' -v "$(pwd -W):/src" -v taskify-gomod:/go/pkg/mod -v taskify-gocache:/root/.cache/go-build -w /src golang:1.26 sh -c 'go vet ./... && go test -race -p 1 -count=1 ./...'`
4. Run the coverage gate. The api, domain, service, and worker packages must have 90% coverage or more:
   `DATABASE_URL='postgres://taskify:taskify@localhost:5433/taskify?sslmode=disable' go test -p 1 -cover ./... | tee out.txt; bash scripts/coverage-gate.sh out.txt 90; rm out.txt`
   Ignore the `no such tool "covdata"` lines.
5. If `web/` changed, run `cd web && npm run typecheck && npm run lint && npm test`.
6. If `contract/` changed, generate the clients again. Then make sure that `git diff` shows only generated changes.

CI also runs golangci-lint. A lint failure stops the job before the tests. For a large change, build the CI version of golangci-lint in a temporary folder, and run it with `GOOS=linux`. The version is in `.github/workflows/ci.yml`.

Report each step as pass or fail. For each failure, give the output. Do not report done while a step fails.
