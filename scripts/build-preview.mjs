import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
// The Windows command is a fixed literal; no environment/user value is interpolated.
const windows = process.platform === "win32";
const result = spawnSync(
  windows ? "cmd.exe" : "pnpm",
  windows
    ? ["/d", "/s", "/c", "pnpm --filter @damascus/web build"]
    : ["--filter", "@damascus/web", "build"],
  {
    cwd: fileURLToPath(root),
    env: { ...process.env, VITE_NEON_AUTH_URL: "", VITE_API_URL: "" },
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
