// Temporary sweep preview: same isolated, credential-free environment as
// scripts/azure/local-preview.mjs, without its 30-minute ceiling.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url));
const entry = fileURLToPath(new URL("../../dist/server/index.mjs", import.meta.url));
const guard = fileURLToPath(new URL("../fixtures/azure-local-network-guard.mjs", import.meta.url));
const child = spawn(process.execPath, ["--import", guard, entry], {
  cwd: root,
  env: {
    NODE_ENV: "production",
    AZURE_ENVIRONMENT: "ci",
    HOST: "127.0.0.1",
    PORT: "4189",
    KOVA_PUBLIC_URL: "http://127.0.0.1:4189",
    AI_GENERATION_ENABLED: "false",
    KOVA_GENERATION_DISABLED: "true",
    KOVA_AUTH_MODE: "supabase",
  },
  stdio: "inherit",
});
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => child.kill("SIGTERM"));
child.once("exit", (code) => (process.exitCode = code ?? 0));
