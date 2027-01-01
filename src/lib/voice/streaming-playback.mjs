// Plays a reply as it is generated: signed segments are fetched in parallel,
// written in order into one gapless sink, and an optional pre-generated
// acknowledgment is written first only when a real delay occurs. Because every
// byte goes through the single sink, an acknowledgment can never overlap the
// real response, and Stop silences everything at once.
import { createAcknowledgmentPolicy } from "./acknowledgments.mjs";
import { matchResponseStarter, RESPONSE_STARTERS } from "./response-starters.mjs";

const MAX_IN_FLIGHT = 3;
const MAX_BYTES = 8 * 1024 * 1024;
const LIVE_ANSWER_TARGET_MS = 500;
const STATUS_CODES = {
  400: "speech_invalid_request",
  401: "speech_unauthorized",
  404: "speech_message_unavailable",
  403: "speech_not_eligible",
  409: "speech_message_not_synced",
  413: "speech_text_too_long",
  429: "speech_limit_reached",
  503: "speech_not_available",
};

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const REASONING_MODES = ["thinking", "high", "extra_high", "max", "ultra"];
const RECEIPT = /^[A-Za-z0-9_-]{1,1800}\.[A-Za-z0-9_-]{43}$/u;
const validDigest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);

/** Validate a stream delta; returns the signed segment it carries, else null. */
export function parseVoiceSegment(delta) {
  if (
    delta?.kind !== "voice_segment" ||
    typeof delta.chatId !== "string" ||
    typeof delta.messageId !== "string" ||
    !delta.chatId ||
    !delta.messageId ||
    delta.chatId.length > 200 ||
    delta.messageId.length > 200 ||
    !Number.isSafeInteger(delta.index) ||
    typeof delta.text !== "string" ||
    !delta.text ||
    delta.text.length > 1000 ||
    typeof delta.receipt !== "string" ||
    !RECEIPT.test(delta.receipt)
  )
    return null;
  return {
    chatId: delta.chatId,
    messageId: delta.messageId,
    index: delta.index,
    text: delta.text,
    receipt: delta.receipt,
    ...(validDigest(delta.contentSha256) ? { contentSha256: delta.contentSha256 } : {}),
  };
}

/** A reasoning mode predicts a delay (a hint only; it never selects a model or effort). */
export function predictedDelay(mode) {
  return REASONING_MODES.includes(mode) ? "reasoning" : null;
}

export function createStreamingVoicePlayback({
  ownerId,
  voiceId,
  fetchImpl = fetch,
  createSink,
  ackCache,
  tracker,
  policy = createAcknowledgmentPolicy(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  now = () => performance.now(),
  onState = () => {},
  onEnded = () => {},
  onAcknowledgment = () => {},
  onOpening = () => {},
  // The answer text started; whether it began with the planned opening (the
  // server honored it) or not. Lets the caller learn when "begin" is safe.
  onOpeningAnswer = () => {},
  // Every live speech response reports the server's model and voice hash, so
  // recorded openings are only played early when they match what it synthesizes.
  onServerVoice = () => {},
  onLevel,
}) {
  let controller = null;
  let sink = null;
  let timer = null;
  let live = false;
  let segments = [];
  let nextWrite = 0;
  let inFlight = 0;
  let queue = [];
  let closed = false;
  let pumping = false;
  let ended = false;
  let wroteAnything = false;
  let ackAudibleAt = null;
  let ackDurationMs = 0;
  let acknowledgmentText = null;
  let acknowledgmentReported = false;
  let realDispatched = false;
  let receivedAudioBytes = false;
  let substantiveMarked = false;
  let sinkPlaying = false;
  // Milliseconds from the sink starting playback until it is actually heard.
  let audibleDelayMs = 0;
  let writeChain = Promise.resolve();
  let startedAt = 0;
  let drainAck = null;
  let recoverableFailure = false;
  let recoveryStarter = null;
  let firstAudio = Promise.resolve(false);
  let resolveFirstAudio = null;
  let firstAudioTimer = null;
  let drainTimer = null;
  // A recorded opening chosen for this turn: { entry, clip, ready, commitAt,
  // committed, committedAt }. It plays as soon as it is safe, and the first
  // segment's remainder streams straight after it.
  let opening = null;
  let planned = false;
  // A recorded opening failed to play this turn; do not try one again.
  let starterFailed = false;

  // The clip's due time depends on the reason, which may be learned after begin().
  const arm = () => {
    clearTimer(timer);
    // Give genuine generated speech the first opportunity to play. If
    // synthesis is already underway, allow extra time before adding a filler.
    const delay = realDispatched ? Math.max(policy.delayMs, 2200) : policy.delayMs;
    const remaining = Math.max(0, startedAt + delay - now());
    timer = setTimer(() => void fireAcknowledgment(), remaining);
  };

  const fail = (code) => {
    if (!live) return;
    // After a recorded opening the signed reply may only resume at its
    // continuation. The server must match this exact recording to the
    // signed text and current voice before it can remove the opening.
    const clip = opening?.ready;
    const resume =
      opening?.committed &&
      sinkPlaying &&
      RESPONSE_STARTERS.some(
        ({ id, text }) => id === opening.entry.id && text === opening.entry.text,
      ) &&
      ["eleven_flash_v2_5", "eleven_v4", "eleven_v4_turbo"].includes(clip?.modelId) &&
      /^[a-f0-9]{64}$/u.test(clip.voiceFingerprint ?? "")
        ? [opening.entry.id, clip.modelId, clip.voiceFingerprint].join(":")
        : null;
    // Never retry authorization, plan, or quota denials, or audio that
    // already contains a generated part of the reply.
    recoverableFailure =
      resolveFirstAudio !== null &&
      (!opening?.committed || resume !== null) &&
      ["speech_unavailable", "speech_playback_failed", "speech_invalid_pcm"].includes(code);
    recoveryStarter = recoverableFailure ? resume : null;
    stop(false);
    onState("error", code);
  };

  const confirmGeneratedAudio = () => {
    if (!resolveFirstAudio) return;
    clearTimer(firstAudioTimer);
    firstAudioTimer = null;
    resolveFirstAudio(true);
    resolveFirstAudio = null;
  };

  const markSubstantive = () => {
    if (substantiveMarked) return;
    substantiveMarked = true;
    if (ackAudibleAt !== null) {
      // Web Audio reports the actual source boundary. Only older sinks need
      // the file-duration estimate, which can outlive a completed turn.
      if (sink?.afterAcknowledgment) return;
      const wait = Math.max(0, ackAudibleAt + ackDurationMs - now());
      const epoch = controller;
      setTimer(() => {
        if (live && controller === epoch)
          tracker?.audible({ substantive: true, delayMs: audibleDelayMs });
      }, wait);
    } else if (sinkPlaying) tracker?.audible({ substantive: true, delayMs: audibleDelayMs });
    // Otherwise onPlaying reports it, because no acknowledgment is ahead of it.
  };

  // Decode a recorded opening as soon as it is chosen, so starting it costs no
  // decode on the way to the first word.
  const prepareOpening = (clip) => {
    try {
      sink?.prepareStarter?.(clip?.bytes);
    } catch {
      // Playing it later decodes it then.
    }
  };

  // Never put a long prerecorded phrase ahead of an on-time v4 or Turbo response.
  // A late chat can still use the recording while its continuation is fetched.
  // This is a choice of rendering, not a timer: never hold back a ready segment.
  const preferLiveSpeech = (clip) => {
    if (
      !["eleven_v4_turbo", "eleven_v4"].includes(clip?.modelId) ||
      !Number.isFinite(clip.durationMs)
    )
      return false;
    const elapsed = now() - startedAt + (tracker?.currentTurn?.()?.endpoint ?? 0);
    return elapsed < LIVE_ANSWER_TARGET_MS && elapsed + clip.durationMs >= LIVE_ANSWER_TARGET_MS;
  };

  // Start the recorded opening. Nothing else has been written, so it is the
  // first thing heard and a waiting clip can no longer play this turn.
  const commitOpening = () => {
    if (!live || !opening || opening.committed || !opening.ready || wroteAnything) return false;
    if (preferLiveSpeech(opening.ready)) return false;
    if (typeof sink?.writeStarter !== "function" || typeof sink.writePcm !== "function")
      return false;
    opening.committed = true;
    opening.committedAt = now();
    wroteAnything = true;
    policy.realSpeechStarted();
    clearTimer(timer);
    timer = null;
    tracker?.stage("opening");
    const epoch = controller;
    const target = sink;
    const bytes = opening.ready.bytes;
    const committed = opening;
    writeChain = writeChain
      .then(() => {
        if (!live || controller !== epoch) return;
        return target.writeStarter(bytes);
      })
      .catch(() => {
        // The recording could not be played (for example it failed to decode),
        // so nothing of the answer is audible yet. Forget it: the turn can still
        // be recovered with the complete reply instead of dying here.
        if (!live || controller !== epoch || opening !== committed) return;
        opening = null;
        starterFailed = true;
        wroteAnything = false;
        // The wait is silent again, so a waiting clip may cover it after all.
        if (!receivedAudioBytes) {
          policy.reopen?.();
          arm();
        }
      });
    return true;
  };

  const write = (bytes, pcm, first, speechModel) => {
    const epoch = controller;
    const target = sink;
    writeChain = writeChain.then(() => {
      if (!live || controller !== epoch) return;
      if (first) {
        target.expectGeneratedAudio?.((delayMs) => {
          if (!live || controller !== epoch) return;
          tracker?.generated?.(delayMs, speechModel);
          if (opening?.committed) tracker?.stage("continuationScheduled", delayMs);
          confirmGeneratedAudio();
        });
      }
      return pcm ? target.writePcm(bytes) : target.write(bytes);
    });
    return writeChain;
  };
  // One complete MP3 has been written. Sinks that cannot stream partial MP3 (Web
  // Audio on iOS) decode and schedule it here; streaming sinks ignore it.
  const segmentEnd = () => {
    const epoch = controller;
    const target = sink;
    writeChain = writeChain.then(() => {
      if (!live || controller !== epoch) return;
      return target.segmentEnd?.();
    });
    return writeChain;
  };

  const pump = async () => {
    if (pumping) return;
    const epoch = controller;
    pumping = true;
    try {
      while (live) {
        const item = segments[nextWrite];
        if (!item) break;
        const response = await item.response;
        if (!live || controller !== epoch) return;
        if (item.skip) {
          // The first sentence was only the opening, and it is already playing.
          // Wait for the generated continuation to confirm the reply.
          nextWrite++;
          continue;
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw new Error(STATUS_CODES[response.status] ?? "speech_unavailable");
        }
        const mediaType = response.headers.get("content-type")?.split(";", 1)[0];
        const pcm = mediaType === "audio/pcm" && typeof sink.writePcm === "function";
        if (!response.body || (!pcm && mediaType !== "audio/mpeg"))
          throw new Error("speech_unavailable");
        item.reader = response.body.getReader();
        const serverModel = response.headers.get("X-Kova-Speech-Model");
        const serverVoice = response.headers.get("X-Kova-Speech-Voice");
        const confirmedVoice =
          serverModel && /^[a-f0-9]{64}$/u.test(serverVoice ?? "")
            ? { voiceId, modelId: serverModel, fingerprint: serverVoice }
            : null;
        if (confirmedVoice) {
          // A plan change or a remapped voice invalidates the previous bank.
          // Keep both the planner and its recording cache in sync.
          ackCache?.server?.(confirmedVoice);
          onServerVoice(confirmedVoice);
        }
        const selectedStarter = response.headers.get("X-Kova-Speech-Starter");
        if (selectedStarter && serverVoice && serverVoice !== item.starter?.clip.voiceFingerprint)
          throw new Error("speech_unavailable");
        const streamedOpening =
          Boolean(selectedStarter) && pcm && typeof sink.writeStarter === "function";
        if (streamedOpening) {
          // The recorded opening plays now (if it is not already playing) and
          // the rest of the sentence streams after it on the same timeline.
          if (
            nextWrite !== 0 ||
            item.starter?.entry.id !== selectedStarter ||
            opening?.entry.id !== selectedStarter ||
            response.headers.get("X-Kova-Speech-Model") !== item.starter.clip.modelId
          )
            throw new Error("speech_unavailable");
          if (!opening.committed && !commitOpening()) throw new Error("speech_unavailable");
          await writeChain;
          if (!live || controller !== epoch) return;
          // The opening failed to play; this response holds only the rest of
          // the sentence, so recover with the complete reply instead.
          if (!opening?.committed) throw new Error("speech_unavailable");
          item.continuation = true;
        } else if (selectedStarter) {
          // Never emit the prefix until the entire continuation is received,
          // checked and decoded with it. The original answer already contains
          // the prefix, so it is NOT reported as acknowledgment metadata.
          if (
            nextWrite !== 0 ||
            item.starter?.entry.id !== selectedStarter ||
            response.headers.get("X-Kova-Speech-Model") !== item.starter.clip.modelId ||
            pcm ||
            typeof sink.writeJoined !== "function"
          )
            throw new Error("speech_unavailable");
          const chunks = [];
          let size = 0;
          for (;;) {
            const { done, value } = await item.reader.read();
            if (!live || controller !== epoch) return;
            if (done) break;
            size += value.byteLength;
            if (size > MAX_BYTES) throw new Error("speech_unavailable");
            if (value.byteLength) chunks.push(value);
          }
          if (!size) throw new Error("speech_unavailable");
          const suffix = new Uint8Array(size);
          let offset = 0;
          for (const chunk of chunks) {
            suffix.set(chunk, offset);
            offset += chunk.byteLength;
          }
          policy.realSpeechStarted();
          clearTimer(timer);
          timer = null;
          // Reserve the first audible answer before an in-flight waiting clip
          // can append itself after the joined pair.
          wroteAnything = true;
          const pairSink = sink;
          writeChain = writeChain.then(async () => {
            if (!live || controller !== epoch) return;
            await pairSink.writeJoined(item.starter.clip.bytes, suffix);
          });
          await writeChain;
          if (!live || controller !== epoch) return;
          receivedAudioBytes = true;
          wroteAnything = true;
          confirmGeneratedAudio();
          markSubstantive();
          nextWrite++;
          continue;
        }
        // A committed opening followed by a whole sentence (the server's voice or
        // model changed since this device last checked) is spoken as is: that is
        // better than losing the answer, and onServerVoice above means the next
        // turn waits for the server instead.
        let total = 0;
        while (live) {
          const { done, value } = await item.reader.read();
          if (!live || controller !== epoch) return;
          if (done) break;
          total += value.byteLength;
          if (total > MAX_BYTES) throw new Error("speech_unavailable");
          if (!value.byteLength) continue;
          // A signed segment is only text authorization. TTS/network latency
          // can still leave the user waiting; suppress fillers on actual audio.
          const first = !receivedAudioBytes;
          if (first) {
            receivedAudioBytes = true;
            policy.realSpeechStarted();
            clearTimer(timer);
            timer = null;
            tracker?.stage("firstAudioBytes");
            if (item.continuation) {
              tracker?.stage("continuation");
              onOpening({ mode: opening.commitAt ?? "segment", leadMs: now() - startedAt });
            }
          }
          if (!wroteAnything) wroteAnything = true;
          await write(value, pcm, first, confirmedVoice?.modelId);
          if (!live || controller !== epoch) return;
          // Legacy sinks do not expose decoded samples. Web Audio confirms
          // separately, after it schedules the first non-silent generated sample.
          if (!sink.expectGeneratedAudio) confirmGeneratedAudio();
          if (nextWrite === 0) markSubstantive();
        }
        if (!total) throw new Error("speech_unavailable");
        await segmentEnd();
        if (!live || controller !== epoch) return;
        nextWrite++;
      }
      if (live && closed && nextWrite >= segments.length && !ended) {
        ended = true;
        await writeChain;
        if (live && controller === epoch) await sink.end();
      }
    } catch (error) {
      if (controller !== epoch) return;
      fail(
        typeof error?.message === "string" && error.message.startsWith("speech_")
          ? error.message
          : "speech_unavailable",
      );
    } finally {
      if (controller === epoch) pumping = false;
    }
  };

  const launch = () => {
    while (live && inFlight < MAX_IN_FLIGHT && queue.length) {
      const item = queue.shift();
      inFlight++;
      const epoch = controller;
      item.response = (async () => {
        const streamsOpening =
          typeof sink?.writeStarter === "function" && typeof sink?.writePcm === "function";
        // With a planned opening, a short rest of the sentence still uses it:
        // sending the whole sentence would repeat the opening out loud.
        const match =
          item.index === 0
            ? matchResponseStarter(item.text, { minRemainder: opening ? 1 : 12 })
            : null;
        if (
          item.index === 0 &&
          opening?.committed &&
          item.text.startsWith(opening.entry.text) &&
          !/[\p{L}\p{N}]/u.test(item.text.slice(opening.entry.text.length))
        ) {
          // Nothing follows the opening in this sentence and it is already playing.
          item.skip = true;
          return null;
        }
        if (item.index === 0 && opening && match?.entry.id !== opening.entry.id) {
          // The answer did not begin with the planned opening. If it is already
          // audible, nothing can be undone; otherwise forget it.
          if (!opening.committed) opening = null;
        }
        if (match && opening?.entry.id === match.entry.id && streamsOpening) {
          // Use a verified in-memory recording or send every signed word
          // immediately. Only legacy caches lack a synchronous lookup.
          item.starterTried = true;
          let timerId;
          try {
            const clip =
              opening.ready ??
              (ackCache?.peekStarter
                ? ackCache.peekStarter(voiceId, match.entry)
                : await Promise.race([
                    opening.clip,
                    new Promise((resolve) => {
                      timerId = setTimer(() => resolve(null), 180);
                    }),
                  ]));
            // A later turn may have started while the recording loaded: only
            // this turn's own opening may be used or forgotten here.
            const sameTurn = controller === epoch && Boolean(opening);
            if (sameTurn && !opening.committed && preferLiveSpeech(clip)) {
              // Omit the starter header so the provider speaks every signed word
              // once, in a single voice. No recording or trimmed text is needed.
              opening = null;
            } else if (sameTurn && live && clip && (opening.committed || !wroteAnything)) {
              opening.ready = clip;
              prepareOpening(clip);
              item.starter = { entry: opening.entry, clip };
              // Early answer text can precede a late signed segment. Once that
              // segment requests only the continuation, play its confirmed
              // opening alongside synthesis instead of after audio arrives.
              // Unknown voices still need the speech server's response.
              if (
                opening.streamSeen &&
                (opening.commitAt === "begin" || opening.commitAt === "stream")
              )
                commitOpening();
            } else if (sameTurn && !opening.committed) opening = null;
          } finally {
            clearTimer(timerId);
          }
        }
        // Only legacy callers without a plan may infer a recording from text.
        // Never reselect a clip excluded for fit, freshness or a voice mismatch.
        const candidate =
          !planned &&
          !item.starter &&
          !item.starterTried &&
          !opening &&
          !starterFailed &&
          item.index === 0 &&
          !wroteAnything &&
          (streamsOpening || typeof sink?.writeJoined === "function")
            ? match
            : null;
        if (candidate && voiceId && ackCache?.getStarter) {
          let timerId;
          try {
            const clip = ackCache.peekStarter
              ? ackCache.peekStarter(voiceId, candidate.entry)
              : await Promise.race([
                  ackCache.getStarter(voiceId, candidate.entry),
                  new Promise((resolve) => {
                    timerId = setTimer(() => resolve(null), 180);
                  }),
                ]);
            if (clip && live && controller === epoch && !wroteAnything && !preferLiveSpeech(clip)) {
              item.starter = { entry: candidate.entry, clip };
              if (streamsOpening) prepareOpening(clip);
              // An answer that happens to open with a recorded phrase streams the
              // same way; the opening starts when its continuation responds.
              if (streamsOpening)
                opening = {
                  entry: candidate.entry,
                  clip: Promise.resolve(clip),
                  ready: clip,
                  commitAt: "segment",
                  committed: false,
                  committedAt: null,
                };
            }
          } catch {
            // Missing/slow static audio is never a reason to lose the answer.
          } finally {
            clearTimer(timerId);
          }
        }
        if (!live || controller !== epoch) throw new Error("speech_unavailable");
        const body = {
          ownerId,
          chatId: item.chatId,
          messageId: item.messageId,
          mode: "live-segment",
          segmentIndex: item.index,
          text: item.text,
          // The server verifies the exact text hash and signed receipt again.
          // Older chat streams still need a browser-computed digest.
          contentSha256: validDigest(item.contentSha256)
            ? item.contentSha256
            : await sha256Hex(item.text),
          segmentReceipt: item.receipt,
          ...(voiceId ? { voiceId } : {}),
        };
        if (!live || controller !== epoch) throw new Error("speech_unavailable");
        return fetchImpl("/api/speech", {
          method: "POST",
          priority: item.index === 0 ? "high" : "auto",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            "X-Kova-Owner": ownerId,
            ...(item.starter
              ? {
                  "X-Kova-Voice-Starter": [
                    item.starter.entry.id,
                    item.starter.clip.modelId,
                    item.starter.clip.voiceFingerprint,
                  ].join(":"),
                }
              : {}),
            ...((!item.starter || streamsOpening) && typeof sink?.writePcm === "function"
              ? { Accept: "audio/pcm" }
              : {}),
          },
          body: JSON.stringify(body),
          signal: epoch.signal,
        });
      })();
      const release = () => {
        if (controller !== epoch) return;
        inFlight--;
        launch();
      };
      // Free the slot as soon as response headers arrive; bytes keep streaming.
      item.response.then(release, release);
      item.response.catch(() => undefined);
    }
    void pump();
  };

  // The first sentence's rest was already requested to follow a recorded opening.
  // A waiting clip in front of it would make that response unusable, so the
  // opening itself fills the wait instead (it is the start of the answer).
  const openingAwaitsResponse = () =>
    Boolean(
      opening &&
      !opening.committed &&
      opening.ready &&
      segments[0]?.starter?.entry.id === opening.entry.id,
    );

  const fireAcknowledgment = async () => {
    timer = null;
    const kind = policy.due();
    if (!kind || !live || receivedAudioBytes || !ackCache) return;
    if (openingAwaitsResponse()) {
      commitOpening();
      return;
    }
    const epoch = controller;
    const clip = await ackCache.get(voiceId, kind);
    if (live && controller === epoch && openingAwaitsResponse()) {
      commitOpening();
      return;
    }
    // Real audio may have arrived while the clip loaded; then skip it.
    if (!clip || !live || controller !== epoch || receivedAudioBytes || wroteAnything) return;
    acknowledgmentText = typeof clip.text === "string" ? clip.text : null;
    wroteAnything = true;
    ackDurationMs = clip.durationMs;
    ackAudibleAt = now();
    // Queue the complete clip as one operation. A reply arriving during the
    // write must not append its bytes before the acknowledgment boundary.
    const target = sink;
    writeChain = writeChain.then(async () => {
      if (!live || controller !== epoch) return;
      await target.write(clip.bytes);
      if (!live || controller !== epoch) return;
      await target.segmentEnd?.();
      if (!live || controller !== epoch) return;
      target.afterAcknowledgment?.((delayMs) => {
        if (live && controller === epoch) tracker?.audible({ substantive: true, delayMs });
      });
    });
    await writeChain.catch(() => undefined);
  };

  const stop = (silent = true) => {
    const was = live;
    live = false;
    if (silent) {
      recoverableFailure = false;
      recoveryStarter = null;
    }
    clearTimer(firstAudioTimer);
    firstAudioTimer = null;
    clearTimer(drainTimer);
    drainTimer = null;
    resolveFirstAudio?.(false);
    resolveFirstAudio = null;
    clearTimer(timer);
    timer = null;
    controller?.abort();
    for (const item of segments) void item.reader?.cancel().catch(() => undefined);
    sink?.dispose();
    sink = null;
    segments = [];
    queue = [];
    opening = null;
    planned = false;
    if (was) tracker?.interruptSilenced();
    const resolve = drainAck;
    drainAck = null;
    resolve?.();
    if (silent && was) onState("idle");
  };

  return {
    /** The user's speech ended; open the sink and arm the delayed acknowledgment. */
    begin() {
      stop();
      controller = new AbortController();
      live = true;
      recoverableFailure = false;
      recoveryStarter = null;
      firstAudio = new Promise((resolve) => {
        resolveFirstAudio = resolve;
      });
      closed = false;
      ended = false;
      segments = [];
      queue = [];
      nextWrite = 0;
      inFlight = 0;
      pumping = false;
      wroteAnything = false;
      starterFailed = false;
      ackAudibleAt = null;
      acknowledgmentText = null;
      acknowledgmentReported = false;
      realDispatched = false;
      receivedAudioBytes = false;
      substantiveMarked = false;
      sinkPlaying = false;
      audibleDelayMs = 0;
      writeChain = Promise.resolve();
      tracker?.speechEnded(now());
      onState("loading");
      sink = createSink({
        signal: controller.signal,
        onLevel,
        onPlaying: (delayMs) => {
          if (!live) return;
          sinkPlaying = true;
          audibleDelayMs = Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0;
          if (acknowledgmentText && !acknowledgmentReported) {
            acknowledgmentReported = true;
            onAcknowledgment(acknowledgmentText);
          }
          // A recorded opening is the start of the answer itself.
          const substantive =
            ackAudibleAt === null && (realDispatched || Boolean(opening?.committed));
          tracker?.audible({ substantive, delayMs });
          if (substantive) substantiveMarked = true;
          onState("playing");
        },
        onEnded: () => {
          if (!live) return;
          const acknowledgmentOnly = drainAck !== null;
          if (!acknowledgmentOnly && segments.length && resolveFirstAudio)
            return fail("speech_playback_failed");
          stop(false);
          onState("idle");
          if (!acknowledgmentOnly) onEnded();
        },
        onError: () => fail("speech_playback_failed"),
        onJoin: (gapMs, delayMs) => {
          if (!live || !opening?.committed) return;
          if (!sink?.expectGeneratedAudio && Number.isFinite(delayMs))
            tracker?.stage("continuationScheduled", delayMs);
          tracker?.measure("openingGap", gapMs);
          onOpening({ mode: opening.commitAt ?? "segment", gapMs });
        },
      });
      startedAt = now();
      ackCache?.deferPrefetchUntil?.(firstAudio);
      arm();
    },
    /**
     * How this turn opens (see planVoiceOpening). A direct answer gets no
     * waiting clip; a predicted search gets its clip only on a real delay. With
     * `opening`, a recorded opening plays when `commitAt` is reached:
     *   "begin"   right away (only when past turns show the rest arrives in time)
     *   "stream"  when the answer text starts arriving with that opening
     *   "segment" when the first sentence's audio request is answered
     */
    plan({ kind, opening: chosen } = {}) {
      if (!live) return;
      planned = true;
      tracker?.label?.(kind);
      if (kind === "direct") policy.suppress();
      else if (kind === "search") policy.reason("search");
      if (!chosen?.entry || !chosen.clip || wroteAnything) return;
      opening = {
        entry: chosen.entry,
        clip: chosen.clip,
        ready: null,
        // A function decides once the clip's length is known.
        commitAt: typeof chosen.commitAt === "function" ? null : (chosen.commitAt ?? "stream"),
        committed: false,
        committedAt: null,
        streamSeen: false,
      };
      const current = opening;
      void Promise.resolve(chosen.clip).then(
        (clip) => {
          if (opening !== current || !clip) return;
          current.ready = clip;
          // The full signed segment is preferred while the answer is on time.
          // A late turn can still prepare the clip when selecting the starter.
          if (!preferLiveSpeech(clip)) prepareOpening(clip);
          if (current.commitAt === null) current.commitAt = chosen.commitAt(clip.durationMs, clip);
          if (current.commitAt === "begin" || (current.commitAt === "stream" && current.streamSeen))
            commitOpening();
        },
        () => undefined,
      );
    },
    /** Answer text started arriving; it begins with the planned opening when honored. */
    answerText(text) {
      if (!live || !opening || typeof text !== "string") return;
      const honored = text.startsWith(opening.entry.text);
      onOpeningAnswer({ honored });
      if (opening.committed) return;
      if (!honored) {
        if (!wroteAnything) opening = null;
        return;
      }
      opening.streamSeen = true;
      if (opening.commitAt === "stream" || opening.commitAt === "begin") commitOpening();
    },
    /** A search or extended-reasoning delay was detected for this turn. */
    delay(kind) {
      policy.reason(kind);
      if (live && timer && !receivedAudioBytes) arm();
    },
    /** One signed segment from the chat stream; speaks as soon as bytes arrive. */
    segment({ chatId, messageId, index, text, receipt, contentSha256 }) {
      if (!live || closed) return;
      if (!realDispatched) {
        realDispatched = true;
        tracker?.stage("firstSegment");
        if (timer && !receivedAudioBytes) arm();
      }
      const item = {
        chatId,
        messageId,
        index,
        text,
        receipt,
        contentSha256,
        response: null,
        reader: null,
      };
      segments[index] = item;
      queue.push(item);
      launch();
    },
    /** Preserve an already-playing acknowledgment before a whole-reply fallback. */
    async finishAcknowledgment() {
      if (!live || segments.length || ackAudibleAt === null) return;
      closed = true;
      clearTimer(timer);
      timer = null;
      await new Promise((resolve) => {
        drainAck = resolve;
        // A suspended browser audio clock must not hold the generated reply
        // hostage. Stop a stuck acknowledgment without advancing the turn.
        drainTimer = setTimer(() => {
          if (!live) return;
          stop(false);
          onState("idle");
        }, 5000);
        void writeChain
          .then(() => {
            if (live) return sink.end();
          })
          .catch(() => fail("speech_playback_failed"));
      });
    },
    /** No more segments will arrive. Returns false when no generated segments exist. */
    finish() {
      if (!live) return false;
      closed = true;
      if (!segments.length) {
        if (opening?.committed) {
          fail("speech_unavailable");
          return false;
        }
        // An acknowledgment is not the answer. Stop it and let the caller
        // synthesize the authenticated complete reply instead.
        stop(false);
        onState("idle");
        return false;
      }
      void pump();
      return true;
    },
    waitForFirstAudio() {
      // The chat request's timeout is cleared once generation completes.
      // Independently bound the wait for the first segment's audio.
      if (live && resolveFirstAudio && firstAudioTimer === null) {
        firstAudioTimer = setTimer(() => {
          if (live && resolveFirstAudio)
            fail(receivedAudioBytes ? "speech_playback_failed" : "speech_unavailable");
        }, 15000);
      }
      return firstAudio;
    },
    get recoverableFailure() {
      return recoverableFailure;
    },
    get recoveryStarter() {
      return recoveryStarter;
    },
    stop: () => stop(true),
    /** The user spoke over Kova: stop now and record how long silencing took. */
    interrupt() {
      tracker?.interruptRequested();
      stop(true);
    },
    get active() {
      return live;
    },
  };
}
