// Exercise the installed OS accessibility adapter against an isolated, offline
// window we own. Never select a user's window or grant OS permissions here.
import { app, BrowserWindow, nativeTheme, systemPreferences } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { press } from "../computer/native.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const results = [];
mkdirSync("evidence", { recursive: true });
function record(stage) {
  console.log(stage);
  writeFileSync("evidence/progress.json", JSON.stringify({ stage, results }, null, 2));
}
record("Waiting for Electron");
const startup = setTimeout(() => {
  record("Electron startup timed out");
  app.exit(1);
}, 45000);
async function verify(theme) {
  nativeTheme.themeSource = theme;
  const name = "Kova fixture " + randomUUID();
  const win = new BrowserWindow({
    width: 780,
    height: 610,
    title: name,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      partition: "native-fixture",
    },
  });
  try {
    const html =
      "<!doctype html><title>" +
      name +
      '</title><style>:root{color-scheme:light dark;font:20px system-ui}body{height:2200px;margin:0}header,footer{line-height:32px}footer{position:absolute;top:165vh}button,input{font:inherit;margin:20px}</style><header>Start of document</header><label>Project<input id="field" aria-label="Project"></label><label><input id="check" type="checkbox" aria-label="Wrap">Wrap</label><button onclick="this.textContent=\'Done\'">Preview</button><footer>Next page</footer>';
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    win.focus();
    // An Intel runner can restart its graphics process after loadURL resolves.
    // Require a real, nonblank frame before exercising accessibility. Never
    // repeat an action or ignore a failed final evidence capture.
    record(theme + " waiting for visible fixture");
    const until = Date.now() + 15000;
    while (true) {
      try {
        const frame = await win.webContents.capturePage();
        if (!frame.isEmpty()) {
          const pixels = frame.toBitmap();
          const first = pixels.readUInt32LE(0);
          let painted = false;
          for (let i = 4; i + 3 < pixels.length; i += 4) {
            if (pixels.readUInt32LE(i) !== first) {
              painted = true;
              break;
            }
          }
          if (painted) break;
        }
      } catch (error) {
        if (!String(error.message).includes("UnknownVizError")) throw error;
      }
      if (Date.now() >= until) throw Error("Fixture did not paint");
      await delay(150);
    }
    await delay(650);
    const read = () =>
      win.webContents.executeJavaScript(
        '({dark:matchMedia("(prefers-color-scheme: dark)").matches, value:document.querySelector("#field").value, checked:document.querySelector("#check").checked, button:document.querySelector("button").textContent,y:scrollY})',
      );
    assert.equal((await read()).dark, theme === "dark");
    const target = { id: win.getMediaSourceId(), name };
    // Painting can precede Windows UI Automation registration. Probe only the
    // fixture window, without repeating a write or relaxing any action check.
    if (process.platform === "win32") {
      const handle = /^window:(\d+):/.exec(target.id)?.[1];
      assert.ok(handle);
      record(theme + " waiting for Project in Windows UI Automation");
      await promisify(execFile)(
        join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$ui=[System.Windows.Automation.AutomationElement]
$root=$ui::FromHandle([IntPtr]([long]$env:KOVA_FIXTURE_HANDLE))
$edit=[System.Windows.Automation.PropertyCondition]::new($ui::ControlTypeProperty,[System.Windows.Automation.ControlType]::Edit)
for ($i=0; $i -lt 50; $i++) {
 if ($root.Current.Name -cne $env:KOVA_FIXTURE_TITLE) { throw 'Fixture changed' }
 $fields=@($root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$edit) | Where-Object {
   $_.Current.Name -ceq 'Project' -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and !$_.Current.IsPassword
 })
 if ($fields.Count -gt 1) { throw 'Multiple Project fields' }
 if ($fields.Count -eq 1 -and $fields[0].GetCurrentPropertyValue($ui::IsValuePatternAvailableProperty)) { exit 0 }
 Start-Sleep -Milliseconds 100
}
throw 'Project field did not become ready'
`,
        ],
        {
          windowsHide: true,
          timeout: 12000,
          env: { ...process.env, KOVA_FIXTURE_HANDLE: handle, KOVA_FIXTURE_TITLE: name },
        },
      );
    }
    for (const [kind, label, text, check] of [
      ["fill", "Project", "Weekly update", (v) => v.value === "Weekly update"],
      ["toggle", "Wrap", "", (v) => v.checked],
      ["press", "Preview", "", (v) => v.button === "Done"],
      ["scroll", "down", "", (v) => v.y > 0],
      ["scroll", "up", "", (v) => v.y === 0],
    ]) {
      try {
        record(theme + " " + kind + " " + label);
        await press(target, label, AbortSignal.timeout(12000), kind, text);
        for (let i = 0; i < 20 && !check(await read()); i++) await delay(100);
        assert.ok(check(await read()), "No visible change");
        results.push({ theme, kind, label, ok: true });
      } catch (e) {
        results.push({
          theme,
          kind,
          label,
          ok: false,
          error: String(e.stderr || e.message).slice(0, 1500),
        });
      }
    }
    await writeFile("evidence/" + theme + ".png", (await win.webContents.capturePage()).toPNG());
  } finally {
    win.destroy();
  }
}
app.on("window-all-closed", () => {});
// Electron waits for ESM evaluation before dispatching ready.
app
  .whenReady()
  .then(async () => {
    clearTimeout(startup);
    record("Electron ready");
    app.setAccessibilitySupportEnabled(true);
    if (process.platform === "darwin")
      console.log("Accessibility trusted", systemPreferences.isTrustedAccessibilityClient(false));
    for (const theme of ["light", "dark"]) {
      try {
        await verify(theme);
      } catch (error) {
        results.push({ theme, ok: false, error: error.message });
      }
    }
    record("Finished");
    console.log(results);
    await writeFile("evidence/native.json", JSON.stringify(results, null, 2));
    app.exit(results.length === 10 && results.every((r) => r.ok) ? 0 : 1);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
