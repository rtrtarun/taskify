# R3 Tasks: Clients (M14 and M15)

Read [README.md](README.md) first: it explains the levels (Routine, Careful, Owner) and the rules every task follows. Section numbers below refer to [architecture.md](../architecture.md), mostly section 9. Exit criteria for each milestone are in [milestones.md](../milestones.md).

This file holds the open tasks only. M12 to M15 are done: [archive/r3-completed.md](../archive/r3-completed.md).

Two rules apply to every task in this file:

- Clients contain no business rules: no transition checks, no key building, no tier logic. Those stay in the server.
- Generated code is never edited by hand. CI regenerates it and fails on a difference.

---

## M14. Web frontend

The stack is React, TypeScript, Vite, TanStack Query, and React Router. Task and comment text is always rendered as text, never as HTML, including text written by agents.

M14 is complete: M14-13 (journeys, accessibility, small screens) is in `web/e2e/` and recorded in [archive/r3-completed.md](../archive/r3-completed.md).

--- | --- | --- | --- | --- | --- |
| M14-13 | **Journeys, accessibility, and small screens.** The end-to-end journeys listed under M14 in [milestones.md](../milestones.md); keyboard navigation and labelled controls on the core flows; list, detail, and approvals usable at phone width; a cross-tenant task URL does not load. | `web/e2e/` | All journeys pass in CI | Routine, M | M14-09, M14-11 |

---

## M15. Python client SDK

Done: see [archive/r3-completed.md](../archive/r3-completed.md) and `sdk/python/README.md`.

---

R3 is complete when every exit criterion for M12 to M15 in [milestones.md](../milestones.md) passes.
