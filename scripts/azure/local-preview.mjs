import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const entry = fileURLToPath(new URL("../../dist/server/index.mjs", import.meta.url));
// Node resolves --import as an ESM specifier. A Windows drive letter is
// otherwise interpreted as a URL scheme, and # in a path becomes a fragment.
const guard = new URL("../../tests/fixtures/azure-local-network-guard.mjs", import.meta.url).href;
// Broad route audits need a longer preview than the small Azure smoke suite.
// Keep the default and a hard upper bound; this never reaches the app's env.
const durationArgument = process.argv.slice(2).find((arg) => arg.startsWith("--duration-ms="));
const durationMs = durationArgument ? Number(durationArgument.split("=")[1]) : 180000;
if (!Number.isSafeInteger(durationMs) || durationMs < 1000 || durationMs > 18_900_000)
  throw new Error("Local preview duration must be between 1000 and 18900000 milliseconds");
if (!existsSync(entry)) throw new Error("Run npm run build:azure first");
// The Apple zoom harness owns 4189 and forwards only local page and asset reads.
// Keep both allowed ports fixed, with no environment-controlled bind address.
const port = process.argv.includes("--apple-zoom-upstream") ? "4192" : "4189";

// Deliberately do not inherit cloud credentials, database settings or NODE_OPTIONS.
const child = spawn(process.execPath, ["--import", guard, entry], {
  cwd: root,
  env: {
    NODE_ENV: "production",
    AZURE_ENVIRONMENT: "ci",
    HOST: "127.0.0.1",
    PORT: port,
    KOVA_PUBLIC_URL: "http://127.0.0.1:" + port,
    AI_GENERATION_ENABLED: "false",
    KOVA_GENERATION_DISABLED: "true",
    KOVA_AUTH_MODE: "supabase",
    // Explicit test-only switch: no cloud credentials or advertising egress.
    ...(process.argv.includes("--adsense-csp") ? { KOVA_ADSENSE_ENABLED: "true" } : {}),
  },
  stdio: "inherit",
});
let killTimer;
function stop() {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  killTimer ??= setTimeout(() => child.kill("SIGKILL"), 5000);
}
const deadline = setTimeout(stop, durationMs);
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
child.once("error", () => {
  clearTimeout(deadline);
  clearTimeout(killTimer);
  console.error("azure_local_preview_spawn_failed");
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  clearTimeout(deadline);
  clearTimeout(killTimer);
  process.exitCode = code ?? (signal === "SIGTERM" ? 0 : 1);
});
