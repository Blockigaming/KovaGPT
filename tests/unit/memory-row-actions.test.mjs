import { test } from "node:test";
import assert from "node:assert/strict";
import { elements, settle, text } from "../helpers/ui-state-harness.mjs";
import { memoryEditorHarness, summaryInput } from "../helpers/account-memory-editor-harness.mjs";

test("Memory edits one complete account summary and autosaves it under the current owner and version", async () => {
  const editor = memoryEditorHarness();
  const summary = "I prefer concise answers.\n" + "Useful context. ".repeat(80);
  const tree = await editor.load(summary);
  assert.equal(elements(tree, (node) => node.type === "textarea").length, 1);
  assert.equal(summaryInput(tree).props.value, summary);
  summaryInput(tree).props.onChange({ target: { value: summary + "Updated preference." } });
  editor.render();
  editor.autosave();
  assert.equal(editor.writes.length, 1);
  assert.equal(editor.writes[0].ownerId, editor.reads[0].ownerId);
  assert.equal(editor.writes[0].version, "memory-v1");
  assert.equal(editor.writes[0].text, summary + "Updated preference.");
  editor.writes[0].resolve({ text: editor.writes[0].text, version: "memory-v2" });
  await settle();
  assert.match(text(editor.render()), /All changes saved/);
  editor.unmount();
});

test("Memory hides private editing until authentication resolves and remounts it by account", () => {
  const editor = memoryEditorHarness();
  for (const auth of [
    { isLoaded: false, isSignedIn: true, user: { id: "old-owner" } },
    { isLoaded: true, isSignedIn: false, user: { id: "old-owner" } },
    { isLoaded: true, isSignedIn: true, user: null },
  ]) {
    assert.equal(
      elements(editor.renderPage(auth), (node) => Object.hasOwn(node.props, "ownerId")).length,
      0,
    );
  }
  for (const id of ["first-owner", "second-owner"]) {
    const page = editor.renderPage({ isLoaded: true, isSignedIn: true, user: { id } });
    const [privateEditor] = elements(page, (node) => node.props.ownerId === id);
    assert.equal(privateEditor.key, id);
  }
});
