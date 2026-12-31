// Separate from the Electron fixture. Never open apps on a developer's computer.
// Only the signed browser selected by the installed-app resolver gets a temporary
// profile. The form has no external resources and needs no account or model.
import { app } from "electron";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { installedResolver } from "../computer/installed.mjs";
import { launch, press } from "../computer/native.mjs";

const platform = process.platform;
const mac = platform === "darwin";
const run = promisify(execFile);
const evidence = { platform, arch: process.arch, revision: process.env.GITHUB_SHA, checks: [] };
function record(step) {
  console.log(step);
  evidence.checks.push(step);
  writeFileSync("evidence/real-app.json", JSON.stringify(evidence, null, 2));
}

const windowsProbe = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$ui = [System.Windows.Automation.AutomationElement]
$browser = [int]$env:KOVA_BROWSER_PID
$apps = if ($browser) {Get-Process -Id $browser} else {Get-Process -Name notepad -ErrorAction SilentlyContinue}
$hits = @()
foreach ($proc in $apps) {
  if (!$proc.MainWindowHandle.ToInt64()) {continue}
  $root = $ui::FromHandle($proc.MainWindowHandle)
  if ($root.Current.IsOffscreen -or !$root.Current.Name.Contains($env:KOVA_TOKEN)) {continue}
  if ($browser) {
    $button = [System.Windows.Automation.PropertyCondition]::new($ui::NameProperty,'Kova preview')
    if (!$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$button)) {continue}
  }
  $hits += @{pid=$proc.Id;handle=$proc.MainWindowHandle.ToInt64();name=$root.Current.Name}
}
if ($hits.Count -gt 1) {throw 'Ambiguous window'}
if ($hits.Count -eq 1) {ConvertTo-Json -InputObject $hits[0] -Compress}
`;

async function findWindow(directory, token, browserPID = 0) {
  const deadline = Date.now() + 30000;
  do {
    const result = mac
      ? await run(join(directory, "probe"), [token, String(browserPID)], { timeout: 12000 })
      : await run(
          join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
          ["-NoProfile", "-NonInteractive", "-Command", windowsProbe],
          {
            timeout: 12000,
            windowsHide: true,
            env: { ...process.env, KOVA_TOKEN: token, KOVA_BROWSER_PID: String(browserPID) },
          },
        );
    if (result.stdout.trim()) {
      const { name, handle, pid } = JSON.parse(result.stdout);
      assert.ok(name.includes(token) && Number.isSafeInteger(handle) && handle > 0);
      if (browserPID) assert.equal(pid, browserPID);
      return { name, id: "window:" + handle + ":0" };
    }
    await delay(300);
  } while (Date.now() < deadline);
  throw Error("Timed out waiting for the unique " + (browserPID ? "Chrome form" : "editor window"));
}

async function verify() {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.KOVA_TEST_RUNNER, "github-hosted");
  assert.ok(mac || platform === "win32");
  mkdirSync("evidence", { recursive: true });
  record("Starting real installed app checks");
  const dir = await mkdtemp(join(tmpdir(), "kova-desktop-test-"));
  const token = "Kova-" + randomUUID();
  const address = "/" + randomUUID();
  let child, received;
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === address) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(`<!doctype html><title>${token}</title><style>
body{font:20px system-ui;margin:40px}input,button{font:inherit;margin:16px}
</style>
<label>Project<input id="name" aria-label="Project"></label>
<label><input type="checkbox" id="wrap" aria-label="Wrap">Wrap</label>
<button id="preview">Kova preview</button><output id="result"></output>
<script>
document.getElementById("preview").onclick=()=>{
 const value=document.getElementById("name").value, checked=document.getElementById("wrap").checked;
 const output=document.getElementById("result");
 output.textContent=value+(checked?" / wrapped":" / plain");
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  fetch(location.pathname,{method:"POST",body:output.innerText});
 }));
};
</script>`);
    } else if (req.method === "POST" && req.url === address) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (s) => {
        if (data.length < 512) data += s;
      });
      req.on("end", () => {
        received = data;
        res.writeHead(204).end();
      });
    } else {
      res.writeHead(404).end();
    }
  });
  try {
    if (mac)
      await run(
        "/usr/bin/xcrun",
        [
          "clang",
          "-fobjc-arc",
          "-framework",
          "AppKit",
          "-framework",
          "ApplicationServices",
          "-framework",
          "CoreGraphics",
          "tests/real-app-window.m",
          "-o",
          join(dir, "probe"),
        ],
        { timeout: 40000 },
      );
    const path = join(dir, token + ".txt");
    await writeFile(path, "Synthetic desktop verification. No account data.");
    await launch("editor", AbortSignal.timeout(20000), path);
    await findWindow(dir, token);
    record((mac ? "TextEdit" : "Notepad") + " opened the unique temporary document");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port + address;

    // Real OS discovery, signature checks and one-shot launch revalidation.
    // Only this test supplies startup arguments so it cannot inherit a session
    // or touch a default Chrome profile. Production accepts no arguments.
    const resolve = installedResolver(undefined, undefined, async (_platform, row, signal) => {
      signal.throwIfAborted();
      const executable = mac ? join(row.path, "Contents", "MacOS", row.binary) : row.path;
      if (mac) assert.equal(row.id, "com.google.Chrome");
      else assert.equal(row.binary.toLowerCase(), "chrome.exe");
      child = spawn(
        executable,
        [
          "--user-data-dir=" + join(dir, "profile"),
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-background-networking",
          "--disable-component-update",
          "--disable-sync",
          "--disable-extensions",
          "--disable-default-apps",
          "--no-proxy-server",
          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
          "--force-renderer-accessibility",
          "--window-size=830,620",
          "--app=" + url,
        ],
        { stdio: "ignore" },
      );
      await once(child, "spawn");
    });
    // Discovery and the pre-launch recheck each need a fresh deadline.
    // macOS can spend 45s on strict verification, 90s on nested code and
    // 120s on Gatekeeper, in addition to resolving the installed bundle.
    const verifyMs = mac ? 300000 : 45000;
    const beforeLookup = Date.now();
    record("Resolving and verifying installed Chrome");
    const chrome = await resolve(platform, "Google Chrome", AbortSignal.timeout(verifyMs));
    assert.ok(chrome, "Google Chrome not resolved on the runner");
    const beforeLaunch = Date.now();
    record("Verified Chrome in " + (beforeLaunch - beforeLookup) + " ms. Rechecking before launch");
    await chrome.launch(AbortSignal.timeout(verifyMs));
    assert.ok(child?.pid);
    record("Revalidated and started Chrome in " + (Date.now() - beforeLaunch) + " ms");
    const target = await findWindow(dir, token, child.pid);
    record("Signed Google Chrome opened the isolated form in its own process");
    const value = "Review " + randomUUID().slice(0, 8);
    for (const [kind, label, text] of [
      ["fill", "Project", value],
      ["toggle", "Wrap", ""],
      ["press", "Kova preview", ""],
    ]) {
      await press(target, label, AbortSignal.timeout(15000), kind, text);
      record("Chrome accepted " + kind + " on " + label);
    }
    for (let i = 0; i < 100 && received === undefined; i++) await delay(100);
    assert.equal(received, value + " / wrapped", "Chrome did not render the approved changes");
    record("Verified rendered output after all three native actions");
  } finally {
    server.close();
    server.closeAllConnections();
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const exited = once(child, "exit");
      child.kill();
      await Promise.race([exited, delay(3000)]);
    }
    // Never kill unrelated editor processes. Hosted VM disposal clears open handles.
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() =>
      console.warn("Temporary files retained until runner disposal"),
    );
  }
}
app.on("window-all-closed", () => {});
app
  .whenReady()
  .then(verify)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error("Failure type", error.name, error.code, error.signal, "killed", error.killed);
    console.error(String(error.stderr || error.message).slice(0, 900));
    if (evidence.checks.length) record("Real app check failed");
    app.exit(1);
  });
