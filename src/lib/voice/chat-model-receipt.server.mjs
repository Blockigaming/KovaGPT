import { audioCue } from "./audio-tags.server.mjs";
import { consumeChatSse } from "../chat-sse-client.mjs";
import {
  issueVoiceModelReceipt,
  issueSignedVoiceSegment,
} from "./openai-model-eligibility.server.mjs";
import { continueOpening } from "./opening-plan.mjs";
import { createSpeechSegmenter } from "./speech-segmenter.mjs";

// The same normalized events are sent to the browser and assembled here. A
// receipt is issued only after a complete provider stream, for the exact text
// that the browser will persist. Partial, failed, or oversized replies get none.
// With an `opening`, the browser may already be playing that prerecorded opening.
// It is sent first as answer text, and the model's own first words are tidied so
// the stored, displayed and spoken reply is one continuous answer.
export async function relayEligibleVoiceChat(
  stream,
  { signal, emit, policy, identity, opening, performancePrompt },
) {
  let content = "";
  let tooLong = false;
  const segmenter = createSpeechSegmenter();
  let segmentIndex = 0;
  // Signed segments let the browser start speech while the model is still
  // generating. Each is bound to this exact reply, index and text.
  const emitSegments = (segments) => {
    for (const text of segments) {
      const signed = issueSignedVoiceSegment(policy, {
        ...identity,
        cue: segmentIndex === 0 && !opening ? audioCue(performancePrompt, text) : "",
        index: segmentIndex,
        text,
      });
      if (!signed) continue;
      // Same envelope as every other chat SSE extension event (see sseEvent in chat.ts).
      const delta = {
        role: "assistant",
        kind: "voice_segment",
        chatId: identity.chatId,
        messageId: identity.messageId,
        index: segmentIndex,
        text,
        receipt: signed.receipt,
        contentSha256: signed.contentSha256,
      };
      emit(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`);
      segmentIndex++;
    }
  };
  let nonStopFinish = false;
  const relay = (event) => {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    emit(frame);
    const finishReason = event.choices?.[0]?.finish_reason;
    if (typeof finishReason === "string" && finishReason !== "stop") nonStopFinish = true;
    const delta = event.choices?.[0]?.delta;
    if (typeof delta?.content !== "string") return;
    if (tooLong || content.length + delta.content.length > 4_000) {
      tooLong = true;
      content = "";
    } else {
      content += delta.content;
      emitSegments(segmenter.push(delta.content));
    }
  };
  const withContent = (event, text) => {
    const choice = event.choices[0];
    return {
      ...event,
      choices: [
        { ...choice, delta: { ...choice.delta, content: text } },
        ...event.choices.slice(1),
      ],
    };
  };
  let head = opening ? "" : null;
  let headEvent = null;
  const releaseHead = (final) => {
    if (head === null || headEvent === null) return;
    const text = continueOpening(opening, head, final);
    if (text === null) return;
    const event = headEvent;
    head = null;
    headEvent = null;
    if (text) relay(withContent(event, text));
  };
  const hasAnswer = () =>
    opening
      ? /[\p{L}\p{N}]/u.test(content.slice(opening.text.length + 1))
      : Boolean(content.trim());
  // A short sentence may have no trailing space. Release its signed audio
  // segment at the model's stop event, before usage metadata and [DONE].
  // The saved reply still needs the full, successful stream.
  const flushAnswer = () => {
    if (!tooLong && !nonStopFinish && hasAnswer() && !signal?.aborted)
      emitSegments(segmenter.flush());
  };
  if (opening && !signal?.aborted)
    relay({ choices: [{ index: 0, delta: { role: "assistant", content: opening.text + " " } }] });
  await consumeChatSse(stream, {
    signal,
    onEvent(event) {
      const delta = event.choices?.[0]?.delta;
      if (head !== null && typeof delta?.content === "string") {
        head += delta.content;
        // Keep the first content frame's shape; a finish reason is relayed after the text.
        headEvent ??= { ...event, choices: [{ index: event.choices[0].index ?? 0, delta }] };
        const finished = Boolean(event.choices[0].finish_reason);
        releaseHead(finished);
        if (finished) relay(withContent(event, ""));
      } else {
        if (head !== null && event.choices?.[0]?.finish_reason) releaseHead(true);
        relay(event);
      }
      if (event.choices?.[0]?.finish_reason === "stop") flushAnswer();
    },
  });
  releaseHead(true);
  // With an opening, the reply must say something after it: an empty answer, or
  // one that only repeated the opening, is not a finished reply.
  if (tooLong || nonStopFinish || !hasAnswer() || signal?.aborted) return null;
  flushAnswer();
  return issueVoiceModelReceipt(policy, { ...identity, content });
}
