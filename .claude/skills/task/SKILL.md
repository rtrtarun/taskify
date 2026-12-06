---
name: task
description: Hand one taskify task ID (for example M0-07) to the implementer agent using the brief template. Use when the user asks to start, dispatch, or build a task or milestone.
argument-hint: <task ID, e.g. M0-07>
---

Task: $ARGUMENTS

1. Find the task row: the open one is M0-07, in `docs/implementation/README.md` section 2; finished task lists are in `docs/archive/`. If no row is open, say so and ask what to build. Note its level (Routine, Careful, Owner) and its "After" column.
2. Stop and ask the user if the level is Owner, if an "After" prerequisite is not done, or if the task touches an open gap in README section 3.
3. Create or confirm a local branch for the milestone (for example `feature/<milestone>-<topic>`). No worktrees; one agent at a time in the main checkout.
4. Dispatch the `implementer` agent (Routine) or a stronger model (Careful) with the brief from README section 5, naming this task ID. For a Careful task add: "Explain how the code behaves when two replicas run this at the same time."
5. When it reports back, run the `verify` skill, then have the `reviewer` agent check Careful tasks.
6. Update README section 7 (progress) and `docs/milestones.md` status. Record any departure from D88 in README section 8.
7. Hand off to `open-pr`. Do not merge.
