# Skills

Reference guides and workflows for contributors and AI agents. Each folder holds a `SKILL.md`. Project rules in `CLAUDE.md` and `docs/implementation/README.md` take precedence over any skill.

| Skill | Use when |
| --- | --- |
| [verify](verify/SKILL.md) | Running the definition-of-done checks locally |
| [task](task/SKILL.md) | Handing a task ID (M14-13, M15-01, ...) to the implementer |
| [open-pr](open-pr/SKILL.md) | Pushing a branch and opening a PR without merging |
| [golang-pro](golang-pro/SKILL.md) | Writing Go: concurrency, interfaces, generics, testing, performance |
| [tarun-code-review](tarun-code-review/SKILL.md) | Reviewing a diff or PR. Its checklist is Python-flavoured: apply the Go equivalents and mark Python-only items N/A |
| [tarun-design-eng](tarun-design-eng/SKILL.md) | UI polish and animation for the web frontend (M14) |
| [mobile-native](mobile-native/SKILL.md) | Phone-width behaviour for the web frontend (M14-13) |
| [pick-ui-library](pick-ui-library/SKILL.md) | Choosing a frontend library; runs only when invoked by name |

## Sources

- `verify`, `task`, `open-pr`: written for this repo.
- `golang-pro`: [Jeffallan/claude-skills](https://github.com/jeffallan/claude-skills/tree/main/skills/golang-pro), MIT license.
- `tarun-code-review`, `tarun-design-eng`, `mobile-native`, `pick-ui-library`: the repo owner's skills, copied from the AgentPulse repo.
