import assert from "node:assert/strict";
import test from "node:test";
import { searchConversations } from "../../src/lib/conversation-search.ts";

const chat = (id, attachments) => ({
  id,
  title: "New chat",
  updatedAt: 1,
  messages: [{ id: `${id}-1`, role: "user", content: "Look at this", attachments }],
});

test("chat search finds file names but never image data names", () => {
  const chats = [
    chat("report", [{ kind: "text_file", name: "Quarterly-Report.pdf", content: "" }]),
    chat("photo", [{ kind: "image", name: "quarterly-photo.png", dataUrl: "" }]),
    chat("plain"),
  ];
  assert.deepEqual(
    searchConversations(chats, "quarterly").map((result) => result.conversation.id),
    ["report"],
  );
});
