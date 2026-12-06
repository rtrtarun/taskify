// PreToolUse hook for Bash: blocks commands that break project rules.
// Rules: CLAUDE.md (no Co-Authored-By), docs/implementation/README.md rule 10,
// and the owner's workflow (no worktrees, never merge a PR, no force push).
// Exit 2 blocks the call and shows stderr to Claude.
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let cmd = "";
try {
  cmd = JSON.parse(raw).tool_input?.command ?? "";
} catch {
  process.exit(0);
}

const rules = [
  [/\bgit\s+worktree\b/, "Git worktrees are not used in this repo. Work in the main checkout on a local branch."],
  [/\bgh\s+pr\s+merge\b/, "Never merge a pull request. The owner merges."],
  [/\bgit\s+push\b[^\n;&|]*(--force\b|--force-with-lease\b|\s-f\b)/, "No force pushes."],
  [/\bgit\s+commit\b[\s\S]*co-authored-by/i, "CLAUDE.md: never add a Co-Authored-By trailer to a commit message."],
  [/\bgit\s+commit\b[\s\S]*--no-verify/, "Do not skip git hooks."],
];

for (const [re, why] of rules) {
  if (re.test(cmd)) {
    console.error(`Blocked: ${why}`);
    process.exit(2);
  }
}

// Conventional Commits check, only for simple `git commit -m "..."` forms.
const m = cmd.match(/\bgit\s+commit\b[^\n]*?\s-m\s+(["'])(.+?)\1/s);
if (m && !/^\$\(/.test(m[2])) {
  const subject = m[2].split("\n")[0];
  if (!/^(feat|fix|docs|chore|refactor|test|perf|build|ci|style|revert)(\([\w./-]+\))?!?: \S/.test(subject)) {
    console.error(`Blocked: commit subject must follow Conventional Commits (feat:, fix:, docs:, ...). Got: ${subject}`);
    process.exit(2);
  }
}
process.exit(0);
