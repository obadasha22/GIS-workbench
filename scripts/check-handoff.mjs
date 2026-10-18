import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const zero = (oid) => /^0+$/.test(oid);
const recordPath = /^docs\/handoffs\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.md$/;
const headings = ["## Changes", "## Verification", "## Risks and next steps"];

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function changed(cwd, from, to, filter) {
  const args = ["diff-tree", "--root", "--no-commit-id", "-r", "--name-only", "-z", "--no-renames"];
  if (filter) args.push(`--diff-filter=${filter}`);
  if (from) args.push(from);
  args.push(to, "--");
  return git(cwd, ...args)
    .split("\0")
    .filter(Boolean);
}

export function checkUpdate({
  cwd = process.cwd(),
  before,
  after,
  ref,
  pullRequest = false,
  allowMain = false,
}) {
  if (!ref.startsWith("refs/heads/")) return;
  if (["refs/heads/main", "refs/heads/master"].includes(ref) && !allowMain) {
    throw new Error("Pushing to main/master needs explicit owner approval for this exact commit.");
  }
  if (zero(after))
    throw new Error("Branch deletion requires explicit owner approval; this hook refuses it.");
  if (before === after) return;
  git(cwd, "cat-file", "-e", `${after}^{commit}`);
  const parents = git(cwd, "rev-list", "--parents", "-n", "1", after).split(" ").slice(1);
  const parent = parents[0];
  let base = zero(before) ? undefined : before;
  if (base) {
    git(cwd, "cat-file", "-e", `${base}^{commit}`);
    if (pullRequest) base = git(cwd, "merge-base", base, after);
    else git(cwd, "merge-base", "--is-ancestor", base, after);
  }
  const tipChanges = changed(cwd, parent, after);
  if (!tipChanges.includes("HANDOFF.md")) {
    throw new Error("The tip commit must update HANDOFF.md for this push.");
  }
  const records = changed(cwd, parent, after, "A").filter((file) => recordPath.test(file));
  if (records.length !== 1)
    throw new Error("Add exactly one new docs/handoffs/<unique-id>.md in the tip commit.");
  const [record] = records;
  if (base && !changed(cwd, base, after, "A").includes(record)) {
    throw new Error(
      "This handoff record was already present at the remote tip; add a fresh record.",
    );
  }
  const editedHistory = changed(cwd, base, after, "MDT").filter((file) =>
    file.startsWith("docs/handoffs/"),
  );
  if (editedHistory.length)
    throw new Error(`Previous handoff records are immutable: ${editedHistory.join(", ")}`);
  const summary = git(cwd, "show", `${after}:HANDOFF.md`);
  if (!summary.includes(`(${record})`)) throw new Error(`HANDOFF.md must link to (${record}).`);
  const content = git(cwd, "show", `${after}:${record}`);
  for (const heading of headings) {
    const section = content.split(`${heading}\n`)[1]?.split(/^## /m)[0]?.trim();
    if (!section) throw new Error(`${record} needs a nonempty ${heading} section.`);
  }
  console.log(`Handoff verified: ${ref} -> ${record}`);
}

function main() {
  if (process.argv.includes("--pre-push")) {
    const updates = readFileSync(0, "utf8").trim().split(/\r?\n/).filter(Boolean);
    if (updates.length && git(process.cwd(), "status", "--porcelain")) {
      throw new Error("Commit or safely set aside working-tree changes before pushing.");
    }
    for (const line of updates) {
      const [, after, ref, before] = line.trim().split(/\s+/);
      if (!before || !after || !ref) throw new Error("Invalid pre-push input.");
      let approvedCommit = "";
      try {
        approvedCommit = git(
          process.cwd(),
          "config",
          "--local",
          "--get",
          "handoff.approvedMainCommit",
        );
      } catch (error) {
        if (error.status !== 1) throw error;
      }
      checkUpdate({ before, after, ref, allowMain: approvedCommit === after });
    }
  } else if (process.argv.includes("--ci")) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    if (event.pull_request) {
      checkUpdate({
        before: event.pull_request.base.sha,
        after: event.pull_request.head.sha,
        ref: `refs/heads/${event.pull_request.head.ref}`,
        pullRequest: true,
      });
    } else {
      // Owner authorization is checked locally. CI still validates every handoff on main.
      checkUpdate({ before: event.before, after: event.after, ref: event.ref, allowMain: true });
    }
  } else {
    throw new Error("Use --pre-push (Git hook) or --ci (GitHub event payload).");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`Push/handoff check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
