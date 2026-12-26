// Exercise the installed OS accessibility adapter against an isolated, offline
// window we own. Never select a user's window or grant OS permissions here.
import { app, BrowserWindow, nativeTheme, systemPreferences } from "electron";
import { desktopCapturer } from "electron";
import { launch, press } from "../computer/native.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execute, validate, preferences, decision } from "../computer-policy.mjs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp } from "node:fs/promises";
const external = [];
async function realDraft(theme) {
  assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  const key = "Kova854-" + randomUUID().slice(0, 8);
  const text = Array.from({ length: 120 }, (_, i) => "Review line " + i).join("\n");
  const file = join(await mkdtemp(join(tmpdir(), "Kova-")), key + ".txt");
  const signal = AbortSignal.timeout(60000);
  const actions = validate([{ draft: text }], process.platform, false);
  const check = async (action) => {
    assert.equal(decision(action, preferences(null, process.platform)), "ask");
    return true;
  };
  let calls = 0;
  const perform = async (action) => {
    calls++;
    await writeFile(file, action.arg, { flag: "wx" });
    await launch("editor", signal, file);
  };
  assert.equal(await execute(actions, async () => false, perform, signal), 0);
  assert.equal(calls, 0);
  assert.equal(await execute(actions, check, perform, signal), 1);
  assert.equal(calls, 1);
  const capture = async () => {
    for (let i = 0; i < 35; i++) {
      signal.throwIfAborted();
      await delay(400);
      const windows = await desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width: 920, height: 720 },
      });
      const chosen = windows.filter((w) => w.name.includes(key));
      if (chosen.length === 1 && !chosen[0].thumbnail.isEmpty()) return chosen[0];
    }
    throw Error("New editor document not visible through window sharing");
  };
  const draft = await capture();
  const row = {
    theme,
    editor: process.platform === "darwin" ? "TextEdit" : "Notepad",
    opened: true,
    down: false,
    up: false,
  };
  external.push(row);
  await delay(800);
  let last = await capture();
  await writeFile("evidence/" + theme + "-draft.png", last.thumbnail.toPNG());
  for (const direction of ["down", "up"]) {
    assert.equal(last.id, draft.id);
    await press(last, direction, signal, "scroll");
    await delay(900);
    const next = await capture();
    assert.equal(next.id, draft.id);
    await writeFile("evidence/" + theme + "-" + direction + ".png", next.thumbnail.toPNG());
    const before = last.thumbnail.toBitmap(),
      after = next.thumbnail.toBitmap();
    assert.equal(before.length, after.length);
    let changed = 0;
    for (let i = 0; i < before.length; i += 4) if (Math.abs(before[i] - after[i]) > 32) changed++;
    assert.ok(changed > before.length / 400, "Expected a visible page scroll");
    row[direction] = true;
    last = next;
  }
}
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
    for (const theme of ["light", "dark"]) {
      nativeTheme.themeSource = theme;
      try {
        await realDraft(theme);
      } catch (e) {
        external.push({ theme, error: String(e.message).slice(0, 200) });
      }
      await writeFile("evidence/external.json", JSON.stringify(external, null, 2));
    }
    console.log(external);
    record("Finished");
    console.log(results);
    await writeFile("evidence/native.json", JSON.stringify(results, null, 2));
    app.exit(
      external.length === 2 &&
        external.every((x) => x.opened && x.down && x.up) &&
        results.length === 10 &&
        results.every((r) => r.ok)
        ? 0
        : 1,
    );
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
