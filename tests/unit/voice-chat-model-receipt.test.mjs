import assert from "node:assert/strict";
import test from "node:test";
import { relayEligibleVoiceChat } from "../../src/lib/voice/chat-model-receipt.server.mjs";
import {
  verifyVoiceModelReceipt,
  verifyVoiceSegmentReceipt,
  voiceModelPolicy,
} from "../../src/lib/voice/openai-model-eligibility.server.mjs";

const policy = voiceModelPolicy(
  (key) =>
    ({
      KOVA_VOICE_OPENAI_MODELS_JSON: '["fixture-model"]',
      KOVA_VOICE_MODEL_PROOF_SECRET: "fixture-only-signing-key-with-enough-bytes",
    })[key],
);
const identity = {
  ownerId: "fixture-owner",
  chatId: "fixture-chat",
  messageId: "fixture-assistant",
  provider: "openai",
  modelId: "fixture-model",
};
function stream(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}
const delta = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

test("only a completed normalized reply receives a model-bound receipt", async () => {
  const emitted = [];
  const receipt = await relayEligibleVoiceChat(
    stream([
      delta("Kova ").slice(0, 13),
      delta("Kova ").slice(13),
      delta("reply."),
      "data: [DONE]\n\n",
    ]),
    { policy, identity, emit: (frame) => emitted.push(frame) },
  );
  assert.deepEqual(
    verifyVoiceModelReceipt(policy, receipt, {
      ownerId: identity.ownerId,
      chatId: identity.chatId,
      messageId: identity.messageId,
      content: "Kova reply.",
    }),
    { provider: "openai", modelId: "fixture-model" },
  );
  assert.equal(emitted.length, 3);
  assert.equal(emitted.slice(0, 2).join(""), `${delta("Kova ")}${delta("reply.")}`);
  const segment = JSON.parse(emitted[2].slice("data: ".length)).choices[0].delta;
  assert.equal(segment.kind, "voice_segment");
  assert.equal(segment.index, 0);
  assert.equal(segment.text, "Kova reply.");
  assert.deepEqual(
    verifyVoiceSegmentReceipt(policy, segment.receipt, {
      ownerId: identity.ownerId,
      chatId: identity.chatId,
      messageId: identity.messageId,
      index: 0,
      text: "Kova reply.",
    }),
    { provider: "openai", modelId: "fixture-model" },
  );
});

test("incomplete, rejected, too-long or cancelled streams never authorize speech", async () => {
  const options = { policy, identity, emit() {} };
  await assert.rejects(relayEligibleVoiceChat(stream([delta("partial")]), options), {
    code: "chat_stream_missing_done",
  });
  await assert.rejects(
    relayEligibleVoiceChat(
      stream([
        `data: ${JSON.stringify({ choices: [{ delta: { kind: "error", error: "failed" } }] })}\n\n`,
        "data: [DONE]\n\n",
      ]),
      options,
    ),
    { code: "chat_stream_provider_error" },
  );
  assert.equal(
    await relayEligibleVoiceChat(stream([delta("x".repeat(4_001)), "data: [DONE]\n\n"]), options),
    null,
  );
  await assert.rejects(
    relayEligibleVoiceChat(stream([delta("reply"), "data: [DONE]\n\n"]), {
      ...options,
      signal: AbortSignal.abort(),
    }),
  );
});

test("explicit non-stop completion never authorizes speech, while native completed streams do", async () => {
  const options = { policy, identity, emit() {} };
  for (const finish_reason of ["length", "content_filter", "tool_calls"]) {
    assert.equal(
      await relayEligibleVoiceChat(
        stream([
          delta("partial reply"),
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason }] })}\n\n`,
          "data: [DONE]\n\n",
        ]),
        options,
      ),
      null,
    );
  }
  // Responses native completed frames may not carry a Chat Completions
  // finish_reason; the normal [DONE] boundary still qualifies them.
  const receipt = await relayEligibleVoiceChat(
    stream([delta("completed reply"), "data: [DONE]\n\n"]),
    options,
  );
  assert.deepEqual(
    verifyVoiceModelReceipt(policy, receipt, {
      ownerId: identity.ownerId,
      chatId: identity.chatId,
      messageId: identity.messageId,
      content: "completed reply",
    }),
    { provider: "openai", modelId: "fixture-model" },
  );
});

test("approved hosted Kova model streams get provider-bound receipts only after completion", async () => {
  const hostedPolicy = voiceModelPolicy(
    (key) =>
      ({
        KOVA_VOICE_HOSTED_MODELS_JSON: '["kova-xenon-5"]',
        KOVA_VOICE_MODEL_PROOF_SECRET: "fixture-only-signing-key-with-enough-bytes",
      })[key],
  );
  const hostedIdentity = { ...identity, provider: "openrouter", modelId: "kova-xenon-5" };
  const receipt = await relayEligibleVoiceChat(
    stream([delta("Hosted Kova reply."), "data: [DONE]\n\n"]),
    { policy: hostedPolicy, identity: hostedIdentity, emit() {} },
  );
  assert.deepEqual(
    verifyVoiceModelReceipt(hostedPolicy, receipt, {
      ownerId: identity.ownerId,
      chatId: identity.chatId,
      messageId: identity.messageId,
      content: "Hosted Kova reply.",
    }),
    { provider: "openrouter", modelId: "kova-xenon-5" },
  );
  assert.equal(
    await relayEligibleVoiceChat(stream([delta("Hosted Kova reply."), "data: [DONE]\n\n"]), {
      policy,
      identity: hostedIdentity,
      emit() {},
    }),
    null,
    "An OpenAI-only policy cannot authorize hosted-model speech",
  );
});

test("a recorded opening is the start of the stored, shown and spoken reply, never repeated", async () => {
  const emitted = [];
  const receipt = await relayEligibleVoiceChat(
    stream([
      delta("So basically, The United "),
      delta("States began in 1776."),
      "data: [DONE]\n\n",
    ]),
    {
      policy,
      identity,
      emit: (frame) => emitted.push(frame),
      opening: { id: "starter-01", text: "So, basically," },
    },
  );
  const content = emitted
    .map((frame) => JSON.parse(frame.slice("data: ".length)).choices[0].delta)
    .filter((d) => d.kind !== "voice_segment")
    .map((d) => d.content ?? "")
    .join("");
  assert.equal(content, "So, basically, the United States began in 1776.");
  const segments = emitted
    .map((frame) => JSON.parse(frame.slice("data: ".length)).choices[0].delta)
    .filter((d) => d.kind === "voice_segment");
  assert.ok(segments[0].text.startsWith("So, basically, the United States"));
  assert.deepEqual(
    verifyVoiceModelReceipt(policy, receipt, {
      ownerId: identity.ownerId,
      chatId: identity.chatId,
      messageId: identity.messageId,
      content,
    }),
    { provider: "openai", modelId: "fixture-model" },
  );
});

test("a short voice reply starts synthesis at stop without waiting for usage or duplicating on DONE", async () => {
  for (const opening of [undefined, { id: "starter-03", text: "In short," }]) {
    const segments = [];
    let source;
    const input = new ReadableStream({
      start(c) {
        source = c;
      },
    });
    const encode = (s) => new TextEncoder().encode(s);
    let finished = false;
    const reply = relayEligibleVoiceChat(input, {
      policy,
      identity,
      opening,
      emit(frame) {
        const part = JSON.parse(frame.slice(6)).choices[0].delta;
        if (part.kind === "voice_segment") segments.push(part.text);
      },
    }).then((receipt) => {
      finished = true;
      return receipt;
    });
    source.enqueue(
      encode(delta("Blue.") + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'),
    );
    await new Promise((resolve) => setImmediate(resolve));
    const early = segments.slice();
    const premature = finished;
    source.enqueue(encode("data: [DONE]\n\n"));
    source.close();
    assert.ok(await reply);
    assert.equal(premature, false);
    assert.deepEqual(early, [opening ? "In short, Blue." : "Blue."]);
    assert.deepEqual(segments, early);
  }
});

test("a short generated sentence after a long recorded opener is signed before the next sentence", async () => {
  const opening = { id: "starter-49", text: "The easiest way to explain it is" };
  for (const prefix of [[], ["The easiest ", "way to explain it ", "is,", " "]]) {
    const source = new TransformStream();
    const writer = source.writable.getWriter();
    const segments = [];
    const reply = relayEligibleVoiceChat(source.readable, {
      identity,
      policy,
      opening,
      emit(frame) {
        const part = JSON.parse(frame.slice(6)).choices[0].delta;
        if (part.kind === "voice_segment") segments.push(part);
      },
    });
    const send = (text) => writer.write(new TextEncoder().encode(text));
    for (const token of [...prefix, "I", "t", " floats. "]) await send(delta(token));
    await new Promise((resolve) => setImmediate(resolve));
    const early = segments.slice();
    await send(delta("Air keeps it up.") + "data: [DONE]\n\n");
    const receipt = await reply;
    const expected = opening.text + " it floats.";
    assert.deepEqual(
      early.map((segment) => segment.text),
      [expected],
    );
    assert.ok(
      verifyVoiceSegmentReceipt(policy, early[0].receipt, {
        ...identity,
        index: 0,
        text: expected,
      }),
    );
    assert.deepEqual(
      segments.map((segment) => segment.text),
      [expected, "Air keeps it up."],
    );
    assert.ok(
      verifyVoiceModelReceipt(policy, receipt, {
        ...identity,
        content: expected + " Air keeps it up.",
      }),
    );
  }
});
