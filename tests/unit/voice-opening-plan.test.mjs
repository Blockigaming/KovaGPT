import assert from "node:assert/strict";
import test from "node:test";
import {
  continueOpening,
  createOpeningLearner,
  openingFromId,
  openingInstruction,
  pickFresh,
  planVoiceOpening,
} from "../../src/lib/voice/opening-plan.mjs";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";
import { relayEligibleVoiceChat } from "../../src/lib/voice/chat-model-receipt.server.mjs";

const byId = (id) => RESPONSE_STARTERS.find((entry) => entry.id === id);

test("simple questions are answered directly with no filler", () => {
  for (const q of ["What time is it?", "hi", "Thanks!", "what's 12 times 4", "why?", "okay cool"])
    assert.equal(planVoiceOpening(q).kind, "direct", q);
});

test("spoken and numeric calculations both suppress openings in the browser and on the server", () => {
  for (const q of [
    "What is six times seven?",
    "What is 6 times 7?",
    "What's six times 7?",
    "What’s twenty-four divided by six?",
    "How much is negative two plus fifteen?",
    "One hundred and five minus 32.",
    "What is twenty percent of eighty?",
  ]) {
    assert.deepEqual(planVoiceOpening(q), { kind: "direct", starters: [] }, q);
    assert.equal(openingFromId("starter-03", q), null, q);
  }
  for (const q of [
    "Why does six times seven equal forty two?",
    "What is the New York Times known for?",
    "What is one Times Square?",
    "Explain twenty percent of eighty.",
  ]) {
    assert.equal(planVoiceOpening(q).kind, "starter", q);
  }
});

test("searches, app work and long tasks never get a recorded opening", () => {
  assert.equal(planVoiceOpening("What's the weather today?").kind, "search");
  assert.equal(planVoiceOpening("Who won the game last night?").kind, "search");
  assert.equal(planVoiceOpening("What's on my calendar tomorrow?").kind, "wait");
  assert.equal(planVoiceOpening("Write me a poem about the ocean").kind, "wait");
});

test("explanations get openings that fit the question", () => {
  const why = planVoiceOpening("Why is the sky blue?");
  assert.equal(why.kind, "starter");
  assert.ok(why.starters.some((entry) => entry.text === "Here's why:"));
  const how = planVoiceOpening("How does a refrigerator work?");
  assert.ok(how.starters.some((entry) => entry.text === "Here's how it works:"));
  const compare = planVoiceOpening("What's the difference between a virus and bacteria?");
  assert.ok(compare.starters.some((entry) => entry.text === "The difference is"));
  for (const q of [
    "Explain photosynthesis to me",
    "How do I tie a tie?",
    "Should I learn Python first?",
  ]) {
    const plan = planVoiceOpening(q);
    assert.equal(plan.kind, "starter", q);
    assert.ok(plan.starters.length >= 3, q);
    for (const entry of plan.starters) assert.doesNotMatch(entry.text, /according to/iu);
  }
});

test("openings are random and avoid ones heard recently", () => {
  const candidates = RESPONSE_STARTERS.slice(0, 5);
  const recent = candidates.slice(0, 4).map((entry) => entry.id);
  assert.equal(pickFresh(candidates, recent, () => 0).id, candidates[4].id);
  // Everything heard: only the last three are excluded.
  const all = candidates.map((entry) => entry.id);
  assert.equal(pickFresh(candidates, all, () => 0).id, candidates[0].id);
  assert.equal(pickFresh([candidates[0]], [candidates[0].id]), null);
  const seen = new Set();
  for (let i = 0; i < 5; i++) seen.add(pickFresh(candidates, [], () => i / 5).id);
  assert.equal(seen.size, 5);
});

test("the server accepts only known openings and tells the model to continue them", () => {
  assert.equal(openingFromId("starter-01"), byId("starter-01"));
  assert.equal(openingFromId("starter-99"), null);
  assert.equal(openingFromId("__proto__"), null);
  assert.match(openingInstruction(byId("starter-01")), /"So, basically,"/u);
});

test("the model's first words join the opening as one sentence", () => {
  const basically = byId("starter-01");
  assert.equal(continueOpening(basically, "Th"), null);
  assert.equal(
    continueOpening(basically, "The sky looks blue because"),
    "the sky looks blue because",
  );
  assert.equal(continueOpening(basically, "So, basically, the sky is blue."), "the sky is blue.");
  assert.equal(
    continueOpening(basically, "Rayleigh scattering makes", false),
    "Rayleigh scattering makes",
  );
  assert.equal(continueOpening(basically, "I think", true), "I think");
  const why = byId("starter-18");
  assert.equal(
    continueOpening(why, "Because sunlight scatters off air.", true),
    "Because sunlight scatters off air.",
  );
});

test("the relayed reply starts with the opening and is signed as one answer", async () => {
  const frames = [
    { choices: [{ index: 0, delta: { role: "assistant", content: "" } }] },
    { choices: [{ index: 0, delta: { content: "The sky " } }] },
    {
      choices: [
        {
          index: 0,
          delta: { content: "scatters blue light more than red light, so we see blue." },
        },
      ],
    },
    { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
  ];
  const body =
    frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("") + "data: [DONE]\n\n";
  const out = [];
  await relayEligibleVoiceChat(new Response(body).body, {
    emit: (frame) => out.push(frame),
    policy: { valid: false },
    identity: { ownerId: "o", chatId: "c", messageId: "m", provider: "openai", modelId: "gpt" },
    opening: byId("starter-01"),
  });
  const text = out
    .map((frame) => JSON.parse(frame.slice(6)).choices?.[0]?.delta)
    .filter((delta) => typeof delta?.content === "string" && delta.kind === undefined)
    .map((delta) => delta.content)
    .join("");
  assert.equal(
    text,
    "So, basically, the sky scatters blue light more than red light, so we see blue.",
  );
  assert.ok(out.some((frame) => frame.includes('"finish_reason":"stop"')));
});

test("the learner starts openings early only where the server honored one and recent turns leave at most a short pause", () => {
  let clock = 0;
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const learner = createOpeningLearner({ storage, now: () => clock });
  const fingerprint = "c".repeat(64);
  const context = {
    voiceId: "jessica",
    scope: "chat|model",
    clip: { modelId: "eleven_flash_v2_5", voiceFingerprint: fingerprint },
  };
  learner.server({ voiceId: "jessica", modelId: "eleven_flash_v2_5", fingerprint });
  assert.equal(learner.commitAt(900, context), "stream");
  learner.answered("chat|model", true);
  assert.equal(learner.commitAt(900, context), "begin");
  for (const leadMs of [1100, 1320, 1280]) learner.record({ mode: "stream", leadMs });
  assert.equal(learner.commitAt(900, context), "begin");
  assert.equal(learner.commitAt(600, context), "stream");
  learner.record({ mode: "stream", gapMs: 300 });
  learner.record({ mode: "stream", gapMs: 250 });
  learner.record({ mode: "stream", leadMs: 1500 });
  assert.equal(learner.commitAt(900, context), "segment");
  learner.record({ mode: "segment", gapMs: 400 });
  learner.record({ mode: "segment", gapMs: 400 });
  assert.equal(learner.enabled(), false);
  // Memory survives a reload, and old samples expire.
  const again = createOpeningLearner({ storage, now: () => clock });
  assert.equal(again.enabled(), false);
  clock += 31 * 60_000;
  assert.equal(again.enabled(), true);
  again.remember("jessica", "starter-01");
  assert.deepEqual(createOpeningLearner({ storage }).recent("jessica"), ["starter-01"]);
});

test("strict formats and sensitive disclosures skip stock openings on both sides", () => {
  for (const question of [
    "What is the capital of France? Just the answer.",
    "Explain photosynthesis in exactly two words.",
    "What is gravity? No intro.",
    "Why did my dad die?",
    "Why is my chest hurting?",
    "What should I do if I smell gas?",
    "Why am I so sad?",
    "Why can’t I breathe?",
    "Why did my dog pass away?",
    "What do I do if someone isn't breathing?",
    "Why did my friend kill herself?",
    "What should I do if I’m choking?",
    "What is the chemical symbol for gold? Only the symbol.",
    "What is the capital of Canada? Just reply with the name.",
    "What is water? In one sentence.",
    "What is two plus two? No lead-in.",
  ]) {
    assert.deepEqual(planVoiceOpening(question), { kind: "direct", starters: [] }, question);
    assert.equal(openingFromId("starter-01", question), null);
  }
  assert.equal(openingFromId("starter-18", "Why is the sky blue?"), byId("starter-18"));
  assert.equal(openingFromId("starter-18", "Who wrote Hamlet?"), null);
});

test("example openings require a request for examples, not a mention of the word", () => {
  for (const q of [
    "Explain gravity without examples.",
    "How do you pronounce example?",
    "What does the phrase for example mean?",
    "Does your answer include any examples?",
    "How do I ask for an example?",
  ]) {
    assert.deepEqual(planVoiceOpening(q).starters, [], q);
    assert.equal(openingFromId("starter-13", q), null, q);
  }
  for (const q of ["What's an example of alliteration?", "Give me an example of irony."]) {
    assert.equal(openingFromId("starter-13", q), byId("starter-13"), q);
  }
});
