# Taskify Milestones

Companion documents: [features.md](features.md) (what and why) and [architecture.md](architecture.md) (how). Feature IDs (C1 to C4) refer to [features.md](features.md).

This file holds the open work only. M0 to M15 are done, and so is the web demo on GitHub Pages; their deliverables and exit criteria are in [archive/milestones-completed.md](archive/milestones-completed.md). Each milestone is broken into tasks in [implementation/README.md](implementation/README.md).

## Status (2026-12-06)

All three releases are built: R1 (M0 to M4), R2 (M5 to M11), and R3 (M12 to M15). No milestone has open code. What is left waits on someone outside this repository.

| Work | State | Waiting on |
| --- | --- | --- |
| M0-07 | Runs the client and webhook tests against a real AgentPulse. M2, M3, M10, M11, and M14-06 are signed off against the mock until then | AgentPulse shipping its slices 40a to 40d (owner action O1, [blockers.md](blockers.md)) |
| O3 | Reserve `taskify-sdk` on the public Python index. Not needed before v1.0 | The owner: a public upload under their account |
| O2 | Choose the identity provider that issues JWTs. Until then `taskctl login` and the web sign-in take a development token | The owner (decision 38) |

## Not scheduled

Named in the design as later work, with no date and no milestone. Each needs a decision before it becomes one.

| Item | What it would be | Where it is written down |
| --- | --- | --- |
| Live updates, phase 2 | Server-Sent Events on `GET /api/v1/events`, in place of polling | [architecture.md](architecture.md) section 9.6, decision 14 |
| Adding a dependency by hand | An endpoint for a person to add a dependency; agents and the service already can (gap G23) | [implementation/README.md](implementation/README.md) section 3 |
| Workspace UI, remaining parts | The right-hand inspector drawer, a split-pane approvals queue with `A`/`R`/`S` shortcuts, per-event mutes and quiet hours (needs an endpoint), and task deletion. The shell, palette, shortcuts, and dark theme are built | [web/README.md](../web/README.md) design system |
| Public SDK wheels | Publishing `taskify-sdk` to the public index at v1.0, once the REST contract is stable | [architecture.md](architecture.md) decision 21 |
| Other client languages | A generated SDK for another language, from the same contract | [architecture.md](architecture.md) section 9.7 |

## Definition of done for every milestone

- `go test -race ./...` passes.
- New code has tests; coverage for touched packages does not fall.
- Migrations have working down scripts.
- Public endpoints and environment variables are documented in the README.
- No call to AgentPulse or to an LLM is made inside a task write handler. The endpoints that exist to talk to AgentPulse (feedback, admin proxies, the notification feed) call it with a timeout and the circuit breaker.
- From M12 onward: any change to an endpoint, event, or tool is made in `contract/` first; the conformance suite passes; and the generated clients (Go client, frontend types, Python models) are regenerated in the same change.
