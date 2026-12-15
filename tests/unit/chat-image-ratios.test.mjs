import assert from "node:assert/strict";
import test from "node:test";
import {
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

test("chat ingress rejects unsupported size preferences before generation", () => {
  const messages = [{ role: "user", content: "Create an image of a blue bird." }];
  assert.equal(normalizeChatPayload({ messages, imageAspectRatio: "3:2" }).imageAspectRatio, "3:2");
  assert.throws(() => normalizeChatPayload({ messages, imageAspectRatio: "custom" }));
});
