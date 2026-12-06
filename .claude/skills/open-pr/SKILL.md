---
name: open-pr
description: Push the current taskify branch and open a pull request against main, without merging. Use after a task or milestone passes verify.
---

1. `git status` must be clean and `verify` must have passed. If not, stop.
2. Commit messages follow Conventional Commits and carry no Co-Authored-By trailer (CLAUDE.md; the guard hook enforces both).
3. `git push -u origin <branch>`, then `gh pr create --base main` with a short summary, the exit criteria covered, any departures (D numbers), and open owner questions.
4. If the branch is stacked on an unmerged PR, say "merge in order, one at a time, wait for the retarget" in the PR body. GitHub merged stacked PRs into their stacked bases before.
5. Never run `gh pr merge`. The owner merges.
6. Give the user the PR URL.
