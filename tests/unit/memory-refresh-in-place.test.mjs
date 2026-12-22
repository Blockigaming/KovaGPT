import assert from "node:assert/strict";
import test from "node:test";
import { loadUiModule, settle } from "../helpers/ui-state-harness.mjs";
import { memoryEditorHarness, summaryInput } from "../helpers/account-memory-editor-harness.mjs";

test("a focus or timer refresh keeps the current account summary available while loading or failing", async () => {
  const editor = memoryEditorHarness();
  await editor.load();
  editor.refresh();
  assert.equal(editor.reads.length, 2);
  assert.equal(summaryInput(editor.render()).props.value, "I prefer concise answers.");
  editor.reads[1].reject(new Error("offline"));
  await settle();
  assert.equal(summaryInput(editor.render()).props.value, "I prefer concise answers.");
  editor.poll();
  assert.equal(editor.reads.length, 3);
  editor.reads[2].resolve({ text: "I prefer detailed answers.", version: "memory-v2" });
  await settle();
  assert.equal(summaryInput(editor.render()).props.value, "I prefer detailed answers.");
  editor.unmount();
});

test("late refreshes, source notifications and timer refreshes never replace an unsaved memory draft", async () => {
  const editor = memoryEditorHarness();
  await editor.load();
  editor.refresh();
  summaryInput(editor.render()).props.onChange({ target: { value: "My unsaved preference." } });
  editor.render();
  editor.reads[1].resolve({ text: "An older remote summary.", version: "memory-v2" });
  await settle();
  for (const refresh of [editor.refresh, editor.notify, editor.poll]) refresh();
  assert.equal(editor.reads.length, 2);
  assert.equal(summaryInput(editor.render()).props.value, "My unsaved preference.");
  assert.equal(editor.writes.length, 0);
  editor.unmount();
});

test("a memory title used outside the summary editor still ends on a whole word at the saved limit", () => {
  const { memoryHeading } = loadUiModule("src/lib/memory-title.ts", {});
  assert.equal(memoryHeading("  Test, test, test.  "), "Test, test, test.");
  const long =
    "Use my connected Gmail account to look up at most one recent inbox message. For this connectivity test, report only whet";
  assert.equal(long.length, 120);
  assert.equal(
    memoryHeading(long),
    "Use my connected Gmail account to look up at most one recent inbox message. For this connectivity test, report only…",
  );
});
