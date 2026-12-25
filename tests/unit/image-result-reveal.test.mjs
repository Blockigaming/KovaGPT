import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const receiverPath = new URL("../../src/lib/chat-summary-snapshot.mjs", import.meta.url);
const source = ts.createSourceFile(
  receiverPath.pathname,
  readFileSync(receiverPath, "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS,
);
const declaration = source.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === "createHomeChatStreamReceiver",
);
assert.ok(declaration, "The real chat stream receiver is under test");
const createReceiver = new Function(
  declaration.getText(source).replace(/^export /, "") + ";return createHomeChatStreamReceiver;",
)();

function fixture() {
  const events = [];
  let current = true;
  const receive = createReceiver({
    isCurrentRequest: () => current,
    receiveMemorySources() {},
    markPendingImage: () => events.push("pending"),
    onContent: (text) => events.push(text),
  });
  return {
    events,
    replace: () => {
      current = false;
    },
    receive: (delta) => receive({ choices: [{ delta }] }),
  };
}

test("current chat announces image progress and accepts its result", async () => {
  const f = fixture();
  await f.receive({ kind: "image_pending" });
  await f.receive({ content: "Generated image available" });
  assert.deepEqual(f.events, ["pending", "Generated image available"]);
});

test("an invalidated image stream cannot report later progress or results", async () => {
  const f = fixture();
  await f.receive({ kind: "image_pending" });
  f.replace();
  await assert.rejects(f.receive({ kind: "image_pending" }), { name: "AbortError" });
  await assert.rejects(f.receive({ content: "Old image result" }), { name: "AbortError" });
  assert.deepEqual(f.events, ["pending"]);
});
