import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkUpdate } from "./check-handoff.mjs";

const zero = "0".repeat(40);
const ref = "refs/heads/feat/test";
const record =
  "## Changes\nExample change.\n\n## Verification\nTests passed.\n\n## Risks and next steps\nNo new risks.\n";

function fixture(t) {
  const cwd = mkdtempSync(path.join(os.tmpdir(), "damascus-handoff-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "--initial-branch=feat/test");
  git("config", "user.name", "Handoff test");
  git("config", "user.email", "handoff-test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", ".unused-test-hooks");
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), content);
  };
  const commit = () => {
    git("add", ".");
    git("commit", "-m", "test change");
    return git("rev-parse", "HEAD");
  };
  const handoff = (id, content = record) => {
    write(`docs/handoffs/${id}.md`, content);
    write("HANDOFF.md", `Latest: [${id}](docs/handoffs/${id}.md)\n`);
  };
  return { cwd, git, write, commit, handoff };
}

test("accepts a first push and a subsequent push with distinct handoffs", (t) => {
  const f = fixture(t);
  f.handoff("first");
  const before = f.commit();
  checkUpdate({ cwd: f.cwd, before: zero, after: before, ref });
  f.handoff("second");
  f.write("app.txt", "new functionality");
  checkUpdate({ cwd: f.cwd, before, after: f.commit(), ref });
});

test("rejects a later code commit reusing an older handoff", (t) => {
  const f = fixture(t);
  f.handoff("first");
  const before = f.commit();
  f.write("app.txt", "later change");
  assert.throws(
    () => checkUpdate({ cwd: f.cwd, before, after: f.commit(), ref }),
    /tip commit must update/,
  );
});

test("rejects a summary-only update", (t) => {
  const f = fixture(t);
  f.handoff("first");
  const before = f.commit();
  f.write("HANDOFF.md", "Updated summary only");
  assert.throws(
    () => checkUpdate({ cwd: f.cwd, before, after: f.commit(), ref }),
    /exactly one new/,
  );
});

test("rejects changes to earlier records anywhere in the push", (t) => {
  const f = fixture(t);
  f.handoff("first");
  const before = f.commit();
  f.write("docs/handoffs/first.md", `${record}Rewritten history.\n`);
  f.commit();
  f.handoff("second");
  assert.throws(() => checkUpdate({ cwd: f.cwd, before, after: f.commit(), ref }), /immutable/);
});

test("rejects incomplete records and missing current-summary links", (t) => {
  const f = fixture(t);
  f.handoff("first", "## Changes\nOnly a change.\n");
  const after = f.commit();
  assert.throws(() => checkUpdate({ cwd: f.cwd, before: zero, after, ref }), /Verification/);
  f.handoff("second");
  f.write("HANDOFF.md", "Missing record link");
  assert.throws(
    () => checkUpdate({ cwd: f.cwd, before: after, after: f.commit(), ref }),
    /must link/,
  );
});

test("rejects main pushes, branch deletion and history rewrites", (t) => {
  const f = fixture(t);
  f.handoff("first");
  const first = f.commit();
  f.handoff("second");
  const second = f.commit();
  assert.throws(
    () => checkUpdate({ cwd: f.cwd, before: zero, after: first, ref: "refs/heads/main" }),
    /main/,
  );
  assert.throws(() => checkUpdate({ cwd: f.cwd, before: first, after: zero, ref }), /deletion/);
  assert.throws(() => checkUpdate({ cwd: f.cwd, before: second, after: first, ref }));
});

test("validates pull requests even when the base branch has advanced", (t) => {
  const f = fixture(t);
  f.handoff("first");
  f.commit();
  f.git("branch", "other");
  f.handoff("feature");
  const after = f.commit();
  f.git("checkout", "other");
  f.write("other.txt", "another branch");
  const before = f.commit();
  checkUpdate({ cwd: f.cwd, before, after, ref, pullRequest: true });
});

test("explicit main approval still requires a fresh handoff", (t) => {
  const f = fixture(t);
  f.handoff("approved-main");
  const before = f.commit();
  checkUpdate({ cwd: f.cwd, before: zero, after: before, ref: "refs/heads/main", allowMain: true });
  f.write("app.txt", "later change without a handoff");
  assert.throws(
    () =>
      checkUpdate({
        cwd: f.cwd,
        before,
        after: f.commit(),
        ref: "refs/heads/main",
        allowMain: true,
      }),
    /tip commit must update/,
  );
});

test("the actual push hook requires approval for the exact main commit", (t) => {
  const f = fixture(t);
  f.handoff("main-hook");
  const after = f.commit();
  const invoke = () =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./check-handoff.mjs", import.meta.url)), "--pre-push"],
      {
        cwd: f.cwd,
        input: `HEAD ${after} refs/heads/main ${zero}\n`,
        encoding: "utf8",
      },
    );
  assert.equal(invoke().status, 1);
  f.git("config", "--local", "handoff.approvedMainCommit", zero);
  assert.equal(invoke().status, 1);
  f.git("config", "--local", "handoff.approvedMainCommit", after);
  const allowed = invoke();
  assert.equal(allowed.status, 0, allowed.stderr);
  f.git("config", "--local", "--unset", "handoff.approvedMainCommit");
  assert.equal(invoke().status, 1);
});
