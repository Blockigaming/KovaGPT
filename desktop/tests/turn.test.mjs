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
