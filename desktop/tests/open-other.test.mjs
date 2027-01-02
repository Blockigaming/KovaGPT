import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import * as policy from "../computer-policy.mjs";
import { isKovaUrl } from "../policy.mjs";
import { requestsComputer } from "../../src/lib/computer-turn.ts";

const source = readFileSync(new URL("../computer.mjs", import.meta.url), "utf8");
const task = "Use my computer to open Visual Studio Code.";
const label = "Visual Studio Code";
const action = { installed: label };
function meteredResponse(actions = [action]) {
  const stream = { choices: [{ delta: { content: JSON.stringify(actions) } }] };
  return new Response("data: " + JSON.stringify(stream) + "\n\ndata: [DONE]\n\n", {
    headers: { "x-kova-computer-use": "v1", "content-type": "text/event-stream" },
  });
}

for (const platform of ["darwin", "win32"]) {
  test(platform + " only accepts one installed app named in the current user request", async () => {
    for (const request of [
      task,
      "Open " + label,
      "Please start " + label,
      "Computer use: launch " + label,
      "Could you open " + label + " for me?",
      "Please open the app " + label + " on my Mac.",
      "Hey Kova, start " + label + " on my PC",
    ]) {
      assert.equal(requestsComputer(request), true, request);
      const [a] = await policy.plan(
        async (_url, init) => {
          const body = JSON.parse(init.body);
          assert.equal(body.temporary, true);
          assert.equal(body.temporaryContext, "clean");
          assert.equal(body.mode, "instant");
          assert.equal(body.messages[0].attachments, undefined);
          assert.match(body.messages[0].content, /Visual Studio Code/);
          return meteredResponse();
        },
        request,
        platform,
        "data:image/jpeg;base64,unused",
      );
      assert.deepEqual(a, { kind: "installed", arg: label });
      for (const mode of ["ask", "custom", "always"])
        assert.equal(
          policy.decision(
            a,
            policy.preferences({ mode, choices: { installed: "allow" } }, platform),
          ),
          "ask",
        );
    }
    assert.deepEqual(policy.validate([action], platform, false, "Open app visual studio code"), [
      { kind: "installed", arg: "visual studio code" },
    ]);
    assert.deepEqual(
      policy.validate(
        [{ open: "files" }, { open: "editor" }],
        platform,
        false,
        platform === "darwin"
          ? "Open Finder and TextEdit on my computer."
          : "Open File Explorer and Notepad on my computer.",
      ),
      [
        { kind: "open", arg: "files" },
        { kind: "open", arg: "editor" },
      ],
    );
    assert.equal(
      policy.validate([{ installed: "Notepad++" }], platform, false, "Open Notepad++")[0].arg,
      "Notepad++",
    );
    assert.equal(
      policy.validate([{ open: "calculator" }], platform, false, "Open the Calculator")[0].kind,
      "open",
    );
    for (const invalid of [
      [{ installed: "Another App" }],
      [{ open: "calculator" }],
      [{ answer: "Opened another app." }],
      [{ draft: "text" }],
      [action, action],
      [action, { review: true }],
      [{ ...action, args: ["foo"] }],
    ])
      assert.throws(() => policy.validate(invalid, platform, true, task));
    for (const input of [
      "Read this window",
      "Explain how to open " + label,
      "Do not open " + label,
      "Open " + label + " and then press Go",
    ])
      assert.throws(() => policy.validate([action], platform, true, input));
    for (const name of [
      "Calculator",
      "Terminal",
      "cmd.exe",
      "A\u202eB",
      "A\nB",
      "../App",
      "C:\\App",
      "https://example.com",
      "example.com",
      "App --flag",
      "App -x",
      "App; code",
      "App && code",
      "Name | run",
      "$(command)",
    ])
      assert.throws(
        () => policy.validate([{ installed: name }], platform, false, "Open " + name),
        name,
      );
    await assert.rejects(
      policy.plan(async () => meteredResponse(), task, platform, undefined, undefined, [
        "Earlier result",
      ]),
    );
    await assert.rejects(
      policy.plan(async () => new Response("denied", { status: 403 }), task, platform),
    );
  });
}

function fixture(platform, behavior) {
  const win = new EventEmitter(),
    wc = new EventEmitter();
  const session = {
    cookies: new EventEmitter(),
    fetch: async () =>
      behavior === "denied" ? new Response("denied", { status: 403 }) : meteredResponse(),
  };
  win.webContents = wc;
  wc.mainFrame = { url: "https://kovagpt.com/" };
  wc.getURL = () => wc.mainFrame.url;
  win.isFocused = () => true;
  let handler,
    lookedUp = 0,
    launches = 0;
  const messages = [];
  const step = new Promise((resolve) => {
    wc.send = (_event, data) => {
      messages.push(data);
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
      isKovaUrl,
      process: { platform },
      join: () => "",
      AbortController,
      URL,
      AbortSignal,
      setTimeout,
      clearTimeout,
      randomUUID: () => "step",
      ipcMain: {
        handle: (_, fn) => {
          handler = fn;
        },
      },
      app: {
        getPath: () => "",
        getFileIcon: async () => ({
          isEmpty: () => false,
          toDataURL: () => "data:image/png;base64,test",
        }),
      },
      readFile: async () => JSON.stringify({ mode: "always" }),
      resolveInstalled: async (os, name) => {
        lookedUp++;
        assert.equal(os, platform);
        assert.equal(name, label);
        if (behavior === "missing") return null;
        if (behavior === "ambiguous") throw Error("Ambiguous");
        return {
          label,
          identity: "private-identity",
          iconPath: "private-path",
          launch: async (signal) => {
            signal.throwIfAborted();
            if (behavior === "changed") throw Error("Changed");
            launches++;
          },
        };
      },
    },
  );
  const call = (cmd, data) => handler({ sender: wc, senderFrame: wc.mainFrame }, cmd, data);
  return { step, messages, call, counts: () => [lookedUp, launches] };
}
for (const platform of ["darwin", "win32"]) {
  for (const behavior of [
    "allow",
    "decline",
    "remember",
    "stop",
    "missing",
    "ambiguous",
    "denied",
    "changed",
  ]) {
    test(platform + " installed app under Always allow: " + behavior, async () => {
      const f = fixture(platform, behavior);
      const result = f.call("run", { task, authorization: "test-only-session" });
      if (["denied", "missing", "ambiguous"].includes(behavior)) {
        assert.match(await result, /Access denied|couldn’t find|couldn’t verify/);
        assert.deepEqual(f.counts(), [behavior === "denied" ? 0 : 1, 0]);
        assert.equal(f.messages.length, 0);
        return;
      }
      const step = await Promise.race([f.step, result]);
      assert.equal(step.title, "Open " + label + "?");
      assert.equal(step.canRemember, false);
      assert.match(step.icon, /^data:image/);
      assert.deepEqual(f.counts(), [1, 0]);
      if (behavior === "stop") await f.call("stop");
      await f.call("reply", {
        id: step.id,
        allow: behavior !== "decline",
        remember: behavior === "remember",
      });
      const text = await result;
      assert.deepEqual(f.counts(), [1, behavior === "allow" ? 1 : 0]);
      assert.doesNotMatch(JSON.stringify(f.messages) + text, /private-/);
      if (behavior === "allow") {
        assert.equal(f.messages[1].title, "Opening " + label + "…");
        assert.equal(text, (platform === "darwin" ? "Opened " : "Started ") + label + ".");
      } else assert.doesNotMatch(text, /Opened Visual|Started Visual/);
    });
  }
}
