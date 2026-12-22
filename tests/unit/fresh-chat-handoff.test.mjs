import assert from "node:assert/strict";
import test from "node:test";
import {
  FRESH_CHAT_HANDOFF_KEY,
  parseFreshChatContext,
  stageFreshChatContext,
} from "../../src/lib/fresh-chat-handoff.mjs";
import {
  consumePrincipalHandoff,
  clearPrincipalBrowserStorage,
} from "../../src/lib/principal-browser-storage.mjs";

const id = "11111111-1111-4111-8111-111111111111";
const generation = "22222222-2222-4222-8222-222222222222";
const library = { kind: "library", item: { id, content_generation: generation } };
class Storage {
  entries = new Map();
  get length() {
    return this.entries.size;
  }
  key(index) {
    return [...this.entries.keys()][index] ?? null;
  }
  getItem(key) {
    return this.entries.get(key) ?? null;
  }
  setItem(key, value) {
    this.entries.set(key, value);
  }
  removeItem(key) {
    this.entries.delete(key);
  }
}

test("a fresh Library navigation retains only the selected stable identity", () => {
  assert.deepEqual(
    parseFreshChatContext(
      {
        ...library,
        secret: "drop",
        item: { ...library.item, file_url: "https://invalid.example", content: "drop" },
      },
      "A",
    ),
    library,
  );
  for (const item of [
    { id },
    { id: [id], content_generation: generation },
    { id, content_generation: [generation] },
    { id: "../../other", content_generation: generation },
  ])
    assert.equal(parseFreshChatContext({ kind: "library", item }, "A"), null);
  assert.equal(parseFreshChatContext(library, null), null);
  assert.equal(parseFreshChatContext(library, undefined), null);
});

test("a fresh chat handoff cannot cross an account or replay", () => {
  const storage = new Storage();
  assert.equal(stageFreshChatContext("A", library, storage), true);
  assert.equal(consumePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, "B").ok, false);
  assert.equal(consumePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, null).ok, false);
  const result = consumePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, "A");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, library);
  assert.equal(consumePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, "A").ok, false);
});

test("guest Library images cross navigation by reference, never in another account", () => {
  const payload = { kind: "guest_library", item: { id: `guest-${id}` } };
  assert.deepEqual(parseFreshChatContext(payload, null), payload);
  assert.equal(parseFreshChatContext(payload, "A"), null);
  assert.equal(parseFreshChatContext({ kind: "guest_library", item: { id } }, null), null);
});

test("local text preserves exact contents and requires an explicit prompt to fill the draft", () => {
  const payload = {
    kind: "text",
    item: { name: "report.csv", text: "name,value\r\nA,3\r\n", mimeType: "text/csv" },
  };
  assert.deepEqual(parseFreshChatContext(payload, "A"), payload);
  assert.equal(Object.hasOwn(parseFreshChatContext(payload, "A"), "prompt"), false);
  assert.equal(
    parseFreshChatContext({ ...payload, prompt: "Compare the rows" }, "A").prompt,
    "Compare the rows",
  );
  assert.equal(
    parseFreshChatContext({ ...payload, item: { ...payload.item, text: "x".repeat(100001) } }, "A"),
    null,
  );
});

test("storage failure and UTF-8 size overflow fail without truncating a file", () => {
  assert.equal(stageFreshChatContext("A", library, null), false);
  assert.equal(
    stageFreshChatContext("A", library, {
      setItem() {
        throw new Error("quota");
      },
    }),
    false,
  );
  const storage = new Storage();
  assert.equal(
    stageFreshChatContext(
      "A",
      { kind: "text", item: { name: "large.txt", text: "🙂".repeat(40000) } },
      storage,
    ),
    false,
  );
  assert.equal(storage.length, 0);
});

test("account cleanup removes the staged fresh chat and preserves another owner", () => {
  const storage = new Storage();
  stageFreshChatContext("A", library, storage);
  stageFreshChatContext("B", library, storage);
  clearPrincipalBrowserStorage("A", { localStorage: new Storage(), sessionStorage: storage });
  assert.equal(consumePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, "A").ok, false);
  assert.equal(consumePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, "B").ok, true);
});

test("projects require a valid scoped identity and a real name", () => {
  const project = { kind: "project", project: { id, name: "Release" } };
  assert.deepEqual(parseFreshChatContext(project, "A"), project);
  assert.equal(parseFreshChatContext(project, null), null);
  assert.equal(parseFreshChatContext({ ...project, project: { id, name: " " } }, "A"), null);
  assert.equal(
    parseFreshChatContext({ ...project, project: { id: [id], name: "Release" } }, "A"),
    null,
  );
});
