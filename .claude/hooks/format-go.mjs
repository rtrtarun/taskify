// PostToolUse hook for Edit|Write: runs gofmt -w on a changed .go file, so
// `gofmt -l` (part of the definition of done) stays empty. Never blocks.
import { execFileSync } from "node:child_process";
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
try {
  const file = JSON.parse(raw).tool_input?.file_path ?? "";
  if (file.endsWith(".go")) execFileSync("gofmt", ["-w", file], { stdio: "ignore" });
} catch {
  // formatting is best effort
}
process.exit(0);
