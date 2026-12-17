import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyClockQuestion,
  fixedReplySse,
  voiceClockAnswer,
  voiceNeedsConnectorTools,
  voiceShouldResearch,
} from "../../src/lib/voice/fast-path.mjs";
import { consumeChatSse } from "../../src/lib/chat-sse-client.mjs";

const NOW = new Date("2026-12-16T02:12:00Z");

test("the user's own time and date questions are answered from the clock", () => {
  for (const q of [
    "What time is it?",
    "what time is it right now",
    "Hey Kova, what's the time?",
    "Can you tell me what time it is?",
    "What's the current time",
  ])
    assert.equal(classifyClockQuestion(q), "time", q);
  for (const q of ["What's the date today?", "what day is it", "What is today's date?"])
    assert.equal(classifyClockQuestion(q), "date", q);
  assert.equal(
    voiceClockAnswer("What time is it?", { timeZone: "America/New_York", now: NOW }),
    "It's 9:12 PM.",
  );
  assert.equal(
    voiceClockAnswer("what day is it", { timeZone: "America/New_York", now: NOW }),
    "Today is Tuesday, December 15, 2026.",
  );
});

test("other clock-like questions still go to the model", () => {
  for (const q of [
    "What time is it in Tokyo?",
    "What time does the game start?",
    "How many days until Christmas?",
    "What time is it and what's the weather?",
  ])
    assert.equal(classifyClockQuestion(q), null, q);
  assert.equal(voiceClockAnswer("What time is it?", { timeZone: "Not/AZone", now: NOW }), null);
  assert.equal(voiceClockAnswer("What time is it?", { now: NOW }), null);
});

test("the fixed reply is a complete chat stream", async () => {
  const body = fixedReplySse("It's 9:12 PM.");
  const events = [];
  await consumeChatSse(new Response(body).body, { onEvent: (event) => events.push(event) });
  assert.equal(events[0].choices[0].delta.content, "It's 9:12 PM.");
  assert.equal(events[1].choices[0].finish_reason, "stop");
  assert.ok(body.endsWith("data: [DONE]\n\n"));
});

test("connected-app tools are loaded only when the question could need an app", () => {
  assert.equal(voiceNeedsConnectorTools("What's on my calendar tomorrow?"), true);
  assert.equal(voiceNeedsConnectorTools("Check my email"), true);
  assert.equal(voiceNeedsConnectorTools("Why is the sky blue?"), false);
  assert.equal(voiceNeedsConnectorTools("What is US history?"), false);
});

test("pass 22: a question about the user's own schedule or reminders is not sent to web search", () => {
  // Searching the web for "Do I have any meetings tomorrow?" sends a private
  // question to a search provider and can hold the answer for up to 4 seconds.
  for (const question of [
    "Do I have any meetings tomorrow?",
    "What do I have going on tomorrow?",
    "Remind me to study tomorrow",
    "Do I have a game tomorrow?",
  ]) {
    assert.equal(voiceShouldResearch(question), false, question);
  }
  // A question about the world on the same day still researches.
  for (const question of [
    "What is the weather tomorrow?",
    "Is there a game tonight?",
    "Who won the Super Bowl?",
  ]) {
    assert.equal(voiceShouldResearch(question), true, question);
  }
});
