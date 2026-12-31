import assert from "node:assert/strict";
import test from "node:test";
import {
  chatImageRevisionPrompt,
  compactGeneratedImageForChatHistory,
  requestedChatImageRatio,
  resolveChatImageSize,
} from "../../src/lib/multimodal/image-size-policy.mjs";
import { normalizeChatPayload } from "../../src/lib/chat-ingress.server.mjs";

const capableModel = "gpt-image-2.5-flare";

test("image sizes use an explicit prompt ratio, then the saved default, then square", () => {
  assert.equal(resolveChatImageSize("A blue bird", undefined, capableModel), "1024x1024");
  assert.equal(resolveChatImageSize("A blue bird", "2:3", capableModel), "1024x1536");
  assert.equal(resolveChatImageSize("A blue bird in 16 : 9", "2:3", capableModel), "1536x864");
  assert.equal(requestedChatImageRatio("Make a portrait of a bird"), undefined);
  assert.equal(requestedChatImageRatio("A bird in portrait orientation"), "2:3");
  assert.equal(requestedChatImageRatio("Change 16:9 to 9:16"), "9:16");
  assert.equal(resolveChatImageSize("Widescreen format", "1:1", "gpt-image-1"), null);
});

test("each supported chat ratio resolves to its exact provider dimensions", () => {
  for (const [ratio, size] of [
    ["1:1", "1024x1024"],
    ["3:2", "1536x1024"],
    ["2:3", "1024x1536"],
    ["16:9", "1536x864"],
    ["9:16", "864x1536"],
  ])
    assert.equal(resolveChatImageSize("A blue bird", ratio, capableModel), size);
});

test("chat ingress rejects unsupported size preferences before generation", () => {
  const messages = [{ role: "user", content: "Create an image of a blue bird." }];
  assert.equal(normalizeChatPayload({ messages, imageAspectRatio: "3:2" }).imageAspectRatio, "3:2");
  assert.throws(() => normalizeChatPayload({ messages, imageAspectRatio: "custom" }));
});

test("image follow-up history keeps the generated-image marker without replaying the binary", () => {
  const data = "a".repeat(40_000);
  const original = `![generated image](data:image/png;base64,${data})\n\nCaption.`;
  const content = compactGeneratedImageForChatHistory(original);
  assert.equal(content, "![generated image](generated-image)\n\nCaption.");
  assert.equal(compactGeneratedImageForChatHistory("An ordinary reply."), "An ordinary reply.");
  assert.doesNotThrow(() =>
    normalizeChatPayload({
      messages: [
        { role: "user", content: "Create an image of a bird." },
        { role: "assistant", content },
        { role: "user", content: "Make it 16:9." },
      ],
    }),
  );
});

test("repeated ratio changes retain the original scene and earlier revisions", () => {
  const image = { role: "assistant", content: "![generated image](generated-image)" };
  const messages = [
    { role: "user", content: "Create an owl over a snowy forest." },
    image,
    { role: "user", content: "Make it 16:9 with a red moon." },
    image,
    { role: "user", content: "Could you make it 9:16?" },
  ];
  assert.equal(
    chatImageRevisionPrompt(messages, 4, messages[4].content),
    "Create an owl over a snowy forest.\n\nRevision: Make it 16:9 with a red moon.\n\nLatest revision: Could you make it 9:16?",
  );
  assert.equal(resolveChatImageSize(messages[4].content, "1:1", capableModel), "864x1536");
  assert.equal(chatImageRevisionPrompt(messages, 0, "Make it 3:2"), null);
  messages[3] = { role: "assistant", content: "Here is a written answer." };
  assert.equal(chatImageRevisionPrompt(messages, 4, messages[4].content), null);
});
