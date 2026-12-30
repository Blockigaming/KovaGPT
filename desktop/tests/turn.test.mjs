import test from "node:test";
import assert from "node:assert/strict";
import { beginComputerTurn, requestsComputer } from "../../src/lib/computer-turn.ts";

test("only explicit requests enter the desktop flow", () => {
  for (const text of [
    "Open Calculator",
    "Please launch Notepad",
    "Use my Mac to open Notes",
    "click Preview on my computer",
    "Computer use: write a draft",
  ])
    assert.equal(requestsComputer(text), true, text);
  for (const text of [
    "How do I open Calculator?",
    "What is computer use?",
    "Translate 'launch Notepad'",
    "Write an email",
  ])
    assert.equal(requestsComputer(text), false, text);
});

test("desktop results require a mounted turn and resolve once", async () => {
  let turn;
  const assign = (next) => {
    turn = typeof next === "function" ? next(turn) : next;
  };
  const control = new AbortController();
  const done = beginComputerTurn("id", "chat", "Open Calculator", control.signal, assign);
  const a = new EventTarget();
  const unbind = turn.bind(a);
  const send = (detail) => a.dispatchEvent(new CustomEvent("kova-computer-result", { detail }));
  send(7);
  send("a".repeat(24001));
  assert.equal(turn.id, "id");
  unbind();
  send("stale");
  assert.equal(turn.id, "id");
  const cleanup = turn.bind(a);
  send("Opened");
  send("duplicate");
  assert.equal(await done, "Opened");
  assert.equal(turn, null);
  cleanup();
});
test("aborting during lazy loading or after mounting never revives a task", async () => {
  let turn;
  const assign = (next) => {
    turn = typeof next === "function" ? next(turn) : next;
  };
  const control = new AbortController();
  const done = beginComputerTurn("old", "chat", "Open Calculator", control.signal, assign);
  const previous = turn;
  turn = { id: "replacement" };
  control.abort();
  previous.finish("late");
  assert.equal(await done, "Computer Use stopped.");
  assert.throws(() => beginComputerTurn("old", "chat", "Open Calculator", control.signal, assign), {
    name: "AbortError",
  });
  assert.equal(turn.id, "replacement");
});

test("installed app names enter the desktop flow without routing questions, paths or links", () => {
  for (const request of [
    "Open Figma",
    "Launch Visual Studio Code",
    "Please open Spotify",
    "Open app Microsoft Teams",
    "Launch Música",
    "Use my computer to open 1Password",
    "Open Slack on my Mac",
    "Can you launch Figma?",
    "Open spotify for me.",
    "Open the app visual studio code",
    "Start Microsoft Teams",
    "Open Notepad++",
    "Open 工具箱",
    "Launch iMovie",
    "Open Finder and TextEdit on my computer.",
    "Open File Explorer and Notepad on my computer.",
    "Open Calculator, then press Clear",
    "Open a draft in TextEdit",
    "Open the Calculator",
    "Please open System Settings",
  ])
    assert.equal(requestsComputer(request), true, request);
  for (const message of [
    "How can I open Figma?",
    "Open https://example.org",
    "Open github.com",
    "Start a new chat",
    "Open my last project",
    "Open ./tools/example",
    "Open C:\\Tools\\Example.exe",
    "Start by explaining this",
    "Open Spotify && exit",
    "Start thinking",
    "Open app.exe",
    "Open it",
    "Start over",
    "Start again",
    "Start now",
    "Start summarizing these files",
    "Start preparing an overview",
    "Open recent documents",
    "Open source licenses",
    "Open Previous Conversation",
    "Open Chat History",
    "Launch a new project",
    "Open Calculator.exe",
    "Open Calculator && exit",
    "Open app C:\\Tools\\Example.exe",
    "Open app Slack --flag",
    "Open Spotify -x",
    "Open app https://example.com",
    "Use my computer to open ~/Private",
  ])
    assert.equal(requestsComputer(message), false, message);
});
