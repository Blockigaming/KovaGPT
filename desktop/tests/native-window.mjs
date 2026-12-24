// Exercise the installed OS accessibility adapter against an isolated, offline
// window we own. Never select a user's window or grant OS permissions here.
import { app, BrowserWindow, nativeTheme, systemPreferences } from "electron";
import { press } from "../computer/native.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const results = [];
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
      '</title><style>:root{color-scheme:light dark;font:20px system-ui}body{height:2200px;padding:1rem}button,input{font:inherit;margin:20px}</style><label>Project<input id="field" aria-label="Project"></label><label><input id="check" type="checkbox" aria-label="Wrap">Wrap</label><button onclick="this.textContent=\'Done\'">Preview</button>';
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    win.focus();
    await delay(650);
    const read = () =>
      win.webContents.executeJavaScript(
        '({dark:matchMedia("(prefers-color-scheme: dark)").matches, value:document.querySelector("#field").value, checked:document.querySelector("#check").checked, button:document.querySelector("button").textContent,y:scrollY})',
      );
    assert.equal((await read()).dark, theme === "dark");
    const target = { id: win.getMediaSourceId(), name };
    for (const [kind, label, text, check] of [
      ["fill", "Project", "Weekly update", (v) => v.value === "Weekly update"],
      ["toggle", "Wrap", "", (v) => v.checked],
      ["press", "Preview", "", (v) => v.button === "Done"],
      ["scroll", "down", "", (v) => v.y > 0],
      ["scroll", "up", "", (v) => v.y === 0],
    ]) {
      try {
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
          error: String(e.stderr || e.message).slice(-450),
        });
      }
    }
    await writeFile("evidence/" + theme + ".png", (await win.webContents.capturePage()).toPNG());
  } finally {
    win.destroy();
  }
}
app.on("window-all-closed", () => {});
await app.whenReady();
await mkdir("evidence", { recursive: true });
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
console.log(results);
await writeFile("evidence/native.json", JSON.stringify(results, null, 2));
app.exit(results.length === 10 && results.every((r) => r.ok) ? 0 : 1);
