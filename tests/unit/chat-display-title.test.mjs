import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

async function titleHelpers() {
  const source = await read("src/lib/chat-store.ts");
  const pick = (name) => {
    const match = source.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n\\}\\n`, "u"));
    assert.ok(match, `${name} is defined in chat-store.ts`);
    return match[0].replace(/^export /u, "");
  };
  const code = stripTypeScriptTypes(
    `type Conversation = { title: string; messages: { role: string; content: string }[] };\n${pick("deriveTitle")}\n${pick("conversationDisplayTitle")}\nexport { deriveTitle, conversationDisplayTitle };`,
  );
  return import(`data:text/javascript,${encodeURIComponent(code)}`);
}

test("untitled chats show their first message instead of New chat", async () => {
  const { conversationDisplayTitle } = await titleHelpers();
  const user = (content) => ({ role: "user", content });
  const assistant = (content) => ({ role: "assistant", content });
  assert.equal(
    conversationDisplayTitle({
      title: "New chat",
      messages: [user("  What is   2+2? "), assistant("4")],
    }),
    "What is 2+2?",
  );
  assert.equal(
    conversationDisplayTitle({
      title: " ",
      messages: [assistant("Hi"), user(""), user("Plan my week")],
    }),
    "Plan my week",
  );
  assert.equal(
    conversationDisplayTitle({ title: "New chat", messages: [user("x".repeat(60))] }),
    `${"x".repeat(40)}…`,
  );
  assert.equal(conversationDisplayTitle({ title: "New chat", messages: [] }), "New chat");
  assert.equal(conversationDisplayTitle({ title: "", messages: [assistant("Hello")] }), "New chat");
  assert.equal(
    conversationDisplayTitle({ title: "Trip plan", messages: [user("Plan my trip")] }),
    "Trip plan",
  );
});

test("new chats start with a title from the message and keep it when titling fails", async () => {
  const [home, actions, sidebar] = await Promise.all([
    read("src/routes/index.tsx"),
    read("src/lib/home-chat-history-actions.ts"),
    read("src/components/Sidebar.tsx"),
  ]);
  assert.match(home, /id: nextConvId,\s*title: deriveTitle\(trimmed\),/u);
  assert.match(actions, /title\.trim\(\) !== "New chat"/u);
  assert.doesNotMatch(sidebar, /\{conversation\.title\}|\$\{conversation\.title\}/u);
});
