import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

if (process.env.CI) {
  console.log("CI: local hook installation skipped.");
} else {
  let root;
  try {
    root = git("rev-parse", "--show-toplevel");
  } catch {
    console.log("No Git checkout; local hooks cannot be installed.");
    process.exit(0);
  }
  process.chdir(root);
  let configured = "";
  try {
    configured = git("config", "--get", "core.hooksPath");
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  const oldHook = path.join(git("rev-parse", "--git-path", "hooks"), "pre-push");
  if ((configured && configured !== ".githooks") || (!configured && existsSync(oldHook))) {
    throw new Error(
      "Existing hooks detected. Preserve them and integrate the handoff check before pushing.",
    );
  }
  git("config", "--local", "core.hooksPath", ".githooks");
  console.log("Installed handoff pre-push hook for this clone.");
}
