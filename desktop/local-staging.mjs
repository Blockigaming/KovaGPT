import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const check = process.argv[2] === "--check";
if (!check && !["darwin", "win32"].includes(process.platform)) throw Error("Use macOS or Windows");
const root = fileURLToPath(new URL(".", import.meta.url));
const cwd = realpathSync(mkdtempSync(join(tmpdir(), "kova-local-")));
try {
  mkdirSync(join(cwd, "computer"));
  for (const file of [
    "stage.mjs",
    "package.json",
    "main.mjs",
    "computer.mjs",
    "computer/native.mjs",
    "computer/installed.mjs",
    "computer/preload.cjs",
    "computer-policy.mjs",
    "policy.mjs",
    "build-macos.mjs",
    "macos-controls.m",
  ])
    copyFileSync(join(root, file), join(cwd, file));
  const options = { cwd, stdio: "inherit" };
  execFileSync(process.execPath, ["stage.mjs"], {
    ...options,
    env: { ...process.env, KOVA_BUILD_TARGET: "staging", KOVA_LOCAL_COPY: cwd },
  });
  execFileSync(process.execPath, ["build-macos.mjs"], options);
  if (!check) {
    const { default: electron } = await import("electron");
    execFileSync(electron, [cwd], options);
  }
} finally {
  rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
}
