---
name: task
description: Give one taskify task ID (for example M0-07) to the implementer agent with the brief template. Use when the user asks you to start, dispatch, or build a task or milestone.
argument-hint: <task ID, e.g. M0-07>
---

Task: $ARGUMENTS

1. Find the task row. The open row is M0-07, in `docs/implementation/README.md` section 2. The finished task lists are in `docs/archive/`. If no row is open, tell the user and ask what to build. Record the level of the task (Routine, Careful, Owner) and its "After" column.
2. Stop and ask the user if one of these conditions is true:
   - The level is Owner.
   - An "After" prerequisite is not done.
   - The task touches an open gap in README section 3.
3. Make or confirm a local branch for the milestone (for example `feature/<milestone>-<topic>`). Do not use worktrees. Only one agent works at a time, in the main checkout.
4. Dispatch the `implementer` agent for a Routine task, or a stronger model for a Careful task. Use the brief in README section 5, and name this task ID. For a Careful task, add: "Explain how the code behaves when two replicas run this at the same time."
5. When the agent reports, run the `verify` skill. For a Careful task, then tell the `reviewer` agent to examine the change.
6. Update README section 7 (progress) and the status in `docs/milestones.md`. Record each departure in README section 8, from D88.
7. Give the branch to `open-pr`. Do not merge.
