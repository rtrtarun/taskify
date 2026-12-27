---
name: open-pr
description: Push the current taskify branch and open a pull request against main. Do not merge it. Use after a task or milestone passes verify.
---

1. Make sure that `git status` is clean and that `verify` passed. If not, stop.
2. Commit messages must follow Conventional Commits. They must not have a Co-Authored-By trailer (CLAUDE.md). The guard hook enforces the two rules.
3. Run `git push -u origin <branch>`. Then run `gh pr create --base main`. In the PR body, write a short summary, the exit criteria that the PR covers, all departures (D numbers), and the open owner questions.
4. If the branch is stacked on a PR that is not merged, write "merge in order, one at a time, wait for the retarget" in the PR body. GitHub merged stacked PRs into their stacked bases before.
5. Do not run `gh pr merge`. The owner merges.
6. Give the PR URL to the user.
