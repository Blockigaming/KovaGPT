import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { chromium } from "playwright";

// Run as the same unprivileged identity and under the same host security policy as Chat.
// No provider credentials, external requests, or activation are needed.
async function verify() {
  const executable = process.env.KOVA_CHAT_BROWSER_ISOLATED_CHROMIUM_PATH?.trim();
  if (
    process.platform !== "linux" ||
    process.getuid?.() === 0 ||
    !executable ||
    !isAbsolute(executable)
  )
    throw new Error("isolated_browser_configuration_invalid");
  await access(executable, constants.X_OK);
  const unshare = "/usr/bin/unshare";
  const flags = ["--user", "--map-current-user", "--net", "--"];
  const host = await readlink("/proc/self/ns/net");
  const [namespace, ...deviceLines] = execFileSync(
    unshare,
    [...flags, "/bin/sh", "-c", "readlink /proc/self/ns/net && cat /proc/net/dev"],
    { encoding: "utf8", timeout: 5000 },
  )
    .trim()
    .split("\n");
  const interfaces = deviceLines.slice(2).map((line) => line.split(":")[0].trim());
  if (
    namespace === host ||
    !namespace.startsWith("net:[") ||
    interfaces.length !== 1 ||
    interfaces[0] !== "lo"
  )
    throw new Error("isolated_browser_network_invalid");

  const directory = await mkdtemp(join(tmpdir(), "kova-chat-readiness-"));
  let browser;
  try {
    const launcher = join(directory, "launch-isolated-chromium");
    const quoted = "'" + executable.replaceAll("'", "'\\''") + "'";
    await writeFile(
      launcher,
      `#!/bin/sh\nexec /usr/bin/unshare --user --map-current-user --net -- ${quoted} "$@"\n`,
      { mode: 0o700, flag: "wx" },
    );
    browser = await chromium.launch({ headless: true, executablePath: launcher, timeout: 15000 });
    const page = await browser.newPage();
    await page.setContent("<title>Kova isolated browser ready</title>");
    if ((await page.title()) !== "Kova isolated browser ready")
      throw new Error("isolated_browser_launch_invalid");
  } finally {
    try {
      await browser?.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

try {
  await verify();
  console.log("Isolated Chat Chromium readiness passed on this host.");
} catch {
  console.error("Isolated Chat Chromium readiness failed; do not activate this backend.");
  process.exitCode = 1;
}
