# F-001 arena verdict

Rubric: .factory/sealed/F-001-rubric.md (sha256 a44576f1c97e9cb94e4e3064eecfe46ceedd296c3868611c84d29339481d4537), sealed before the entries were made.
Evidence: 40 CI screenshots (design/arena/shots on branch arena/ui-design): tasks and approvals, dark and light, 1440x900 and 390x844.
Scores are 1 to 5 per criterion, then weighted (2, 1.5, 1.5, 1, 1, 1; max 40).

| Entry | Crafted x2 | Glass x1.5 | Dense x1.5 | Specs | Buildable | System | Total |
|---|---|---|---|---|---|---|---|
| UI UX Pro Max | 4 | 3.5 | 5 | 4.5 | 4 | 4.5 | 33.5 |
| Unslop | 4.5 | 3.5 | 4 | 4 | 4 | 4 | 32.25 |
| Hallmark | 3.5 | 3 | 4 | 4 | 4 | 4 | 29.5 |
| Impeccable | 4 | 3.5 | 3 | 3 | 3.5 | 4 | 28.25 |
| Taste Skill | 3 | 3 | 3.5 | 4 | 4 | 3.5 | 27.25 |

## Winner: UI UX Pro Max ("Swiss glass")
- Task list grouped by state with counts, signal-bar priority, proposal pills, mono IDs, 36px rows, key hint footer (J/K, Enter, S, 1-5, Esc, [).
- Drawer (F1) has every field, subtasks with a progress bar, upstream and downstream dependencies, agent timeline, prev/next and Archive.
- Approvals (F2) has three urgency groups with reasons, a field table with old and new values, the agent's reason, the task now, the latest comment and related tasks.
- Ink controls; colour only carries status. Works in light and dark.

## Best parts taken from the others
- Unslop: the dependency route in the drawer ("Waits on" / This task / "Waiting for this" with times); word-level diff for description changes; the drawer becomes a full page on phones with a back link; the demo banner line.
- Impeccable: "What the agent looked at" block in the approval pane; a sticky Approve A / Reject R bar at the bottom of the pane with the consequence line ("Approving applies both changes").
- Taste Skill: J/K next-proposal hint in the approval bar; "Up to date, the task is still at version N" freshness line in plain words.
- Hallmark: agent run facts (turn, outcome, model, tokens, latency) as one quiet line; Labels section in the sidebar.
- Emil Kowalski motion rules: drawer slides 180 ms ease-out, toasts 160 ms, no motion elsewhere, prefers-reduced-motion turns all of it off; press states scale 0.98.

## Left out
- Impeccable's rhodamine accent and "rev" marks: distinctive but fights the status colours and truncates titles.
- Unslop's icon-only priority and assignee columns: less readable at a glance.
- New sample data beyond the seed: kept only where a spec'd feature needs it (dependencies, proposals in three urgency groups).
