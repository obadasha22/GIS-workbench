import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const example = await readFile(new URL("apps/web/.env.example", root), "utf8");
const authUrl = example.match(/^VITE_NEON_AUTH_URL=(https:\/\/\S+)$/m)?.[1];
if (!authUrl) throw new Error("Preview Auth URL missing from apps/web/.env.example");
// The Windows command is a fixed literal; no environment/user value is interpolated.
const windows = process.platform === "win32";
const result = spawnSync(
  windows ? "cmd.exe" : "pnpm",
  windows
    ? ["/d", "/s", "/c", "pnpm --filter @damascus/web build"]
    : ["--filter", "@damascus/web", "build"],
  {
    cwd: fileURLToPath(root),
    env: { ...process.env, VITE_NEON_AUTH_URL: authUrl, VITE_API_URL: "" },
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
