import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import * as policy from "../computer-policy.mjs";
import { isKovaUrl } from "../policy.mjs";
const source = readFileSync(new URL("../computer.mjs", import.meta.url), "utf8");
function fixture(platform, approved = true, initial = {}) {
  let saved = JSON.stringify(initial);
  const win = new EventEmitter(),
    wc = new EventEmitter(),
    session = { cookies: new EventEmitter() };
  win.webContents = wc;
  win.isFocused = () => true;
  win.isDestroyed = () => false;
  wc.mainFrame = { url: "https://kovagpt.com/" };
  wc.getURL = () => wc.mainFrame.url;
  let handler,
    launches = 0;
  const step = new Promise((resolve) => {
    wc.send = (_, data) => resolve(data);
  });
  vm.runInNewContext(
    source
      .slice(source.indexOf("export function bindComputer"))
      .replace("export function", "function") + "\nbindComputer(win,session)",
    {
      ...policy,
      win,
      session,
      process: { platform },
      app: { getPath: () => "" },
      ipcMain: { handle: (_, fn) => (handler = fn), removeHandler: () => {} },
      join: () => "",
      isKovaUrl,
      AbortController,
      AbortSignal,
      setTimeout,
      clearTimeout,
      randomUUID: () => "step1",
      readFile: async () => saved,
      writeFile: async (_, value) => {
        saved = value;
      },
      dialog: { showMessageBox: async () => ({ response: approved ? 1 : 0 }) },

      plan: async () => [{ kind: "open", arg: "calculator" }],
      launch: async () => {
        launches++;
      },
    },
  );
  const call = (cmd, arg, frame = wc.mainFrame) =>
    handler(
      { sender: wc, senderFrame: frame },
      cmd,
      cmd === "run" ? { task: arg, authorization: "test-only-session" } : arg,
    );
  return { step, call, win, wc, launches: () => launches };
}
for (const platform of ["win32", "darwin"]) {
  test(platform + " remembers only the approved app and keeps prior blocks", async () => {
    const f = fixture(platform, true, { mode: "custom", choices: { "open:files": "block" } });
    const result = f.call("run", "Open Calculator");
    const step = await f.step;
    assert.equal(step.canRemember, true);
    await f.call("reply", { id: step.id, allow: true, remember: true });
    await result;
    const { prefs } = await f.call("load");
    assert.equal(prefs.mode, "custom");
    assert.equal(prefs.choices["open:calculator"], "allow");
    assert.equal(prefs.choices["open:files"], "block");
    assert.equal(prefs.choices.draft, "ask");
    await f.call("run", "Open Calculator");
    assert.equal(f.launches(), 2);
  });
  test(platform + " cancelling Always Allow leaves permissions unchanged", async () => {
    const f = fixture(platform, false);
    const result = f.call("run", "Open Calculator");
    await f.call("reply", { id: (await f.step).id, allow: true, remember: true });
    await result;
    assert.equal((await f.call("load")).prefs.mode, "ask");
    assert.equal(f.launches(), 0);
  });
  for (const choice of ["allow", "decline", "stop", "navigate", "close"]) {
    test(platform + " inline " + choice, async () => {
      const f = fixture(platform);
      await assert.rejects(f.call("run", "Open Calculator", { url: "https://kovagpt.com/" }));
      const result = f.call("run", "Open Calculator");
      const step = await f.step;
      assert.equal(step.title, "Open Calculator?");
      await f.call("reply", { id: "stale", allow: true });
      assert.equal(f.launches(), 0);
      if (choice === "navigate") f.wc.emit("did-start-navigation", {}, "", false, true);
      else if (choice === "close") f.win.emit("closed");
      else if (choice === "stop") await f.call("stop");
      else await f.call("reply", { id: step.id, allow: choice === "allow" });
      await result;
      await f.call("reply", { id: step.id, allow: true });
      assert.equal(f.launches(), choice === "allow" ? 1 : 0);
    });
  }
}
