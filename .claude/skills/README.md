# Skills

This folder holds reference guides and workflows for contributors and AI agents. Each folder holds a `SKILL.md`. The project rules in `CLAUDE.md` and `docs/implementation/README.md` have priority over all skills.

| Skill | Use it to |
| --- | --- |
| [verify](verify/SKILL.md) | Run the definition-of-done checks locally |
| [task](task/SKILL.md) | Give a task ID (for example M0-07) to the implementer |
| [open-pr](open-pr/SKILL.md) | Push a branch and open a PR. It does not merge. |
| [golang-pro](golang-pro/SKILL.md) | Write Go: concurrency, interfaces, generics, tests, performance |
| [tarun-code-review](tarun-code-review/SKILL.md) | Review a diff or PR. Its checklist is for Python. Use the Go equivalents, and mark the Python-only items N/A. |
| [tarun-design-eng](tarun-design-eng/SKILL.md) | Improve the UI and the animation of the web frontend (M14) |
| [mobile-native](mobile-native/SKILL.md) | Make the web frontend work at phone width (M14-13) |
| [pick-ui-library](pick-ui-library/SKILL.md) | Select a frontend library. It runs only when you call it by name. |

## Sources

- `verify`, `task`, `open-pr`: written for this repository.
- `golang-pro`: [Jeffallan/claude-skills](https://github.com/jeffallan/claude-skills/tree/main/skills/golang-pro), MIT license.
- `tarun-code-review`, `tarun-design-eng`, `mobile-native`, `pick-ui-library`: the skills of the repository owner, copied from the AgentPulse repository.
