import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const detail = readFileSync(
  new URL("../../src/routes/projects.$projectId.tsx", import.meta.url),
  "utf8",
);

test("a project page offers one New chat button, in the project header", () => {
  assert.match(detail, /aria-label="New chat in project"/);
  const chatsSection = detail.slice(
    detail.indexOf('aria-label="Project chats"'),
    detail.indexOf("// ===================== FILES"),
  );
  assert.ok(chatsSection.length > 0);
  assert.doesNotMatch(chatsSection, /setCreating\(true\)/);
  assert.doesNotMatch(chatsSection, /<DialogTitle>New chat<\/DialogTitle>/);
});
