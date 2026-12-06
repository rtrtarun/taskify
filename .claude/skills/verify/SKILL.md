---
name: verify
description: Run the taskify definition-of-done checks locally (build, vet, gofmt, race tests in Docker, coverage gate, web checks). Use before reporting a task done or pushing.
---

Run from the repo root in Git Bash. There is no `make`, `gcc`, or `golangci-lint` locally (see memory: local-toolchain-limits).

1. `go build ./... && go vet ./...`
2. `gofmt -l internal cmd tests contract` must print nothing.
3. Race tests in Docker (compose Postgres must be up: `docker compose up -d postgres`):
   `MSYS_NO_PATHCONV=1 docker run --rm --network taskify_default -e DATABASE_URL='postgres://taskify:taskify@postgres:5432/taskify?sslmode=disable' -v "$(pwd -W):/src" -v taskify-gomod:/go/pkg/mod -v taskify-gocache:/root/.cache/go-build -w /src golang:1.26 sh -c 'go vet ./... && go test -race -p 1 -count=1 ./...'`
4. Coverage gate (api, domain, service, worker at 90% or more):
   `DATABASE_URL='postgres://taskify:taskify@localhost:5433/taskify?sslmode=disable' go test -p 1 -cover ./... | tee out.txt; bash scripts/coverage-gate.sh out.txt 90; rm out.txt`
   Ignore `no such tool "covdata"` lines.
5. If `web/` changed: `cd web && npm run typecheck && npm run lint && npm test`.
6. If `contract/` changed: regenerate the clients and confirm `git diff` shows only generated changes.

CI also runs golangci-lint, and lint failure stops the job before tests. If the change is large, build the CI version into a temp dir (version in `.github/workflows/ci.yml`) and run it with `GOOS=linux`.

Report each step as pass or fail with the failing output. Do not report done while any step fails.
