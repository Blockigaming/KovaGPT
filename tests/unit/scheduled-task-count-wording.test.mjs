import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/routes/scheduled-tasks.tsx", "utf8");

test("the plan count says paused tasks use slots, so it never contradicts the Active tab", () => {
  assert.match(source, /\["scheduled", "running", "paused"\]\.includes\(task\.status\)/);
  assert.match(source, /task slots used, paused tasks included · /);
  assert.doesNotMatch(source, /of \$\{taskPlanLimit\} active tasks/);
});

test("an empty Active or Paused tab names itself instead of blaming a search", () => {
  assert.match(source, /query\.trim\(\) \|\| filter === "all" \?/);
  assert.match(source, /filter === "active" \? "No active tasks" : "No paused tasks"/);
  assert.match(source, /Choose All to see your other tasks\./);
});
