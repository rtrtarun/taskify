# Releasing Taskify

Releases are automatic. CI gives a version, a tag, packages, and a publication to each merge to `main` that passes the tests. Nobody runs a release by hand.

## What happens on a merge to `main`

1. The **Test** job runs: vet, lint, build, and `go test -race` against PostgreSQL.
2. If the tests pass, the **Release** job calculates the next version from the commit messages since the last tag (see the rules below).
3. If a release is necessary, the job pushes an annotated tag, for example `v0.2.0`.
4. GoReleaser builds and publishes these outputs:

| Output | Where |
| --- | --- |
| Server binaries for Linux, macOS, and Windows, each on amd64 and arm64, with the SQL migrations and README | Assets on the GitHub Release |
| `checksums.txt` (the SHA-256 of each archive) | Assets on the GitHub Release |
| Container image for linux/amd64 and linux/arm64, with the migrations at `/migrations` | `ghcr.io/rtrtarun/taskify`, with the tags `X.Y.Z`, `X.Y`, and `latest` |
| Changelog in four groups: breaking changes, features, fixes, and other | The GitHub Release notes |
| Go module version | The tag: `go get github.com/rtrtarun/taskify@vX.Y.Z` |

GitHub marks a version with a suffix, for example `v0.3.0-rc.1`, as a pre-release. The automatic releases never have a suffix. The server reports its version in its start-up log line and in `GET /healthz`.

The configuration is in [.goreleaser.yaml](../.goreleaser.yaml). The release job is in [.github/workflows/ci.yml](../.github/workflows/ci.yml). The version rules are in [tools/nextversion](../tools/nextversion/main.go).

## How the job selects the version

Versions follow [Semantic Versioning](https://semver.org). The first release is `v0.1.0`. After that, the job reads the commits since the last tag as [Conventional Commits](https://www.conventionalcommits.org). The largest change sets the version:

| Commit message | Version change before 1.0 | From 1.0 on |
| --- | --- | --- |
| `feat!: ...`, `fix(api)!: ...`, or a `BREAKING CHANGE:` line in the body | minor (`0.4.2` to `0.5.0`) | major (`1.4.2` to `2.0.0`) |
| `feat: ...` | minor | minor |
| `fix:`, `perf:`, `refactor:`, or a message that does not follow the convention | patch | patch |
| `docs:`, `chore:`, `ci:`, `test:`, `style:`, `build:` | no release | no release |

- If all the commits of a merge are in the last row, the merge makes no release.
- A message that does not follow the convention counts as a patch. Thus, a release always includes each change.
- The job ignores merge commits. Only the commits in the merged branch count.
- No commit message can make version 1.0.0. When the API is stable, push the `v1.0.0` tag by hand, on a commit on `main`. Later merges continue from it.

### How to write commit messages

```text
feat(api): add POST /tasks/{id}/restore
fix(relay): stop retrying a row deleted mid-dispatch
docs: explain the outbox lease
feat!: rename the webhook signature header

BREAKING CHANGE: AgentPulse must now send X-AgentPulse-Signature-256.
```

With squash merges, the pull request title becomes the commit message. Thus, write the title in this form.

## When a release fails

- **The tests fail.** The job makes no tag and publishes nothing. Repair the problem on a branch and merge again.
- **The publication fails after the job pushed the tag** (for example, a registry outage). Run the failed Release job again from the Actions page. The job finds the tag on the commit and publishes that version again. It replaces all the assets from the first attempt.
- **A bad version went out.** Do not delete or move the tag, because the Go module proxy keeps versions permanently. Merge a fix. The fix releases the next version.

## Dry run on your machine

GoReleaser can build all the outputs without a publication. Start Docker, then run:

```bash
docker run --rm -e IMAGE_REPO=local/taskify \
  -v "$PWD:/src" -v /var/run/docker.sock:/var/run/docker.sock -w /src \
  goreleaser/goreleaser:latest release --snapshot --clean
```

The archives go into `dist/`. Docker loads the images locally as `ghcr.io/local/taskify:<version>-amd64` and `-arm64`. To examine only the configuration, run `goreleaser check`.

## One-time repository settings

A repository admin does these steps one time on GitHub:

1. **Make the image public.** The first publication makes the `taskify` package under the account, as private. In the package settings, change its visibility to public, and link it to this repository.
2. **Protect `main`.** Require pull requests and the **Test** check before a merge. Then each commit on `main` can be released.
3. **Let the release job push tags.** If a tag ruleset or a protection rule covers `v*`, add GitHub Actions to its bypass list.
