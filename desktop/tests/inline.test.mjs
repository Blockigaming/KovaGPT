import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import * as policy from "../computer-policy.mjs";
import { isKovaUrl } from "../policy.mjs";
const source = readFileSync(new URL("../computer.mjs", import.meta.url), "utf8");
function fixture(platform, approved = true, initial = {}, overrides = {}) {
  let saved = JSON.stringify(initial);
  const win = new EventEmitter(),
    wc = new EventEmitter(),
    session = { cookies: new EventEmitter() };
  win.webContents = wc;
  win.getMediaSourceId = () => "window:2:0";
  win.isFocused = () => true;
  win.isDestroyed = () => false;
  wc.mainFrame = { url: "https://kovagpt.com/" };
  wc.getURL = () => wc.mainFrame.url;
  let handler,
    launches = 0;
  const steps = [];
  const step = new Promise((resolve) => {
    wc.send = (_, data) => {
      steps.push(data);
      resolve(data);
    };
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
      appPath: (key) => key,
      app: {
        getPath: () => "",
        getFileIcon: async (key) => ({
          isEmpty: () => false,
          toDataURL: () => "data:image/png;base64," + key,
        }),
      },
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
      ...overrides,
    },
  );
  const call = (cmd, arg, frame = wc.mainFrame) =>
    handler(
      { sender: wc, senderFrame: frame },
      cmd,
      cmd === "run" && typeof arg === "string"
        ? { task: arg, authorization: "test-only-session" }
        : arg,
    );
  return { steps, step, call, win, wc, launches: () => launches };
}
for (const platform of ["win32", "darwin"]) {
  test(
    platform + " shows the selected app while opening it and never prints an executable name",
    async () => {
      const f = fixture(
        platform,
        true,
        { mode: "always" },
        { plan: async () => [{ kind: "open", arg: "editor" }] },
      );
      const label = platform === "darwin" ? "TextEdit" : "Notepad";
      const result = await f.call("run", "Open " + label);
      assert.equal(f.steps.length, 1);
      assert.equal(f.steps[0].busy, true);
      assert.equal(f.steps[0].title, "Opening " + label + "…");
      assert.equal(f.steps[0].icon, "data:image/png;base64,editor");
      assert.equal(result, (platform === "darwin" ? "Opened " : "Started ") + label + ".");
    },
  );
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
      assert.equal(step.icon, "data:image/png;base64,calculator");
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

for (const platform of ["win32", "darwin"]) {
  test(platform + " review requires a completed action and final marker", () => {
    for (const invalid of [
      [{ review: true }],
      [{ answer: "OK" }, { review: true }],
      [{ open: "files" }, { review: true }, { open: "editor" }],
      [{ open: "editor" }, { review: false }],
    ])
      assert.throws(() => policy.validate(invalid, platform, true));
    assert.equal(policy.validate([{ press: "Next" }, { review: true }], platform, true).length, 2);
  });
  for (const scenario of ["continue", "cancel", "wrong session", "no snapshot", "limit"]) {
    test(platform + " follow-up " + scenario, async () => {
      let calls = 0;
      const f = fixture(
        platform,
        true,
        { mode: "always" },
        {
          desktopCapturer: {
            getSources: async () => [
              {
                id: "window:5:0",
                name: "Example",
                thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from("image") },
              },
            ],
          },
          plan: async (_fetch, _task, _platform, image, _signal, history) => {
            calls++;
            if (calls > 1) {
              assert.match(image, /^data:image/);
              assert.equal(history.length, calls - 1);
            }
            return calls === 1 || scenario === "limit"
              ? [{ kind: "open", arg: "calculator" }, { kind: "review" }]
              : [{ kind: "answer", arg: "Finished" }];
          },
        },
      );
      let result = await f.call("run", "Open Calculator");
      assert.ok(result.resume);
      if (scenario === "cancel") await f.call("stop");
      const request = {
        task: "Open Calculator",
        authorization: scenario === "wrong session" ? "alternate-session" : "test-only-session",
      };
      for (let i = 0; i < 6 && result.resume; i++) {
        if (scenario !== "no snapshot") {
          await f.call("list");
          await f.call("select", 0);
        }
        request.resume = result.resume;
        result = await f.call("run", request);
      }
      if (scenario === "continue")
        assert.match(result, /(?:Opened|Started) Calculator\.\nFinished/);
      else if (scenario === "limit") assert.match(result, /task limit/);
      else assert.match(result, /Could not finish/);
      await f.call("list");
      await f.call("select", 0);
      assert.match(await f.call("run", request), /Could not finish/);
      assert.equal(calls, scenario === "continue" ? 2 : scenario === "limit" ? 6 : 1);
    });
  }
}

for (const platform of ["darwin", "win32"]) {
  for (const reason of ["sign-in failure", "expired continuation"]) {
    test(platform + " drops selected snapshots after " + reason, async () => {
      const images = [];
      const f = fixture(
        platform,
        true,
        {},
        {
          desktopCapturer: {
            getSources: async () => [
              {
                id: "window:7:0",
                name: "Private document",
                thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from("fixture") },
              },
            ],
          },
          plan: async (_fetch, _task, _platform, image) => {
            images.push(image);
            return [{ kind: "answer", arg: "Finished" }];
          },
        },
      );
      await f.call("list");
      assert.match(await f.call("select", 0), /^data:image/);
      const rejected = await f.call(
        "run",
        reason === "sign-in failure"
          ? { task: "Read this" }
          : { task: "Read this", authorization: "test-only-session", resume: "expired" },
      );
      assert.match(rejected, /Sign in|Could not finish/);
      await f.call("run", "Unrelated request");
      assert.deepEqual(images, [undefined]);
    });
  }
}
