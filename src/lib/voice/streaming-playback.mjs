// Plays a reply as it is generated: signed segments are fetched in parallel,
// written in order into one gapless sink, and an optional pre-generated
// acknowledgment is written first only when a real delay occurs. Because every
// byte goes through the single sink, an acknowledgment can never overlap the
// real response, and Stop silences everything at once.
import { createAcknowledgmentPolicy } from "./acknowledgments.mjs";
import { matchResponseStarter } from "./response-starters.mjs";

const MAX_IN_FLIGHT = 3;
const MAX_BYTES = 8 * 1024 * 1024;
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
  let realAudioReady = false;
  let substantiveMarked = false;
  let sinkPlaying = false;
  let writeChain = Promise.resolve();
  let startedAt = 0;
  let drainAck = null;
  let recoverableFailure = false;
  let firstAudio = Promise.resolve(false);
  let resolveFirstAudio = null;
  let firstAudioTimer = null;
  let drainTimer = null;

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
    // Never retry authorization, plan, or quota denials, or repeat audio
    // that may already have been played. Only an early transport/sink failure
    // can be recovered using the independently signed complete reply.
    recoverableFailure =
      !realAudioReady && ["speech_unavailable", "speech_playback_failed"].includes(code);
    stop(false);
    onState("error", code);
  };

  const markSubstantive = () => {
    if (substantiveMarked) return;
    substantiveMarked = true;
    if (ackAudibleAt !== null) {
      const wait = Math.max(0, ackAudibleAt + ackDurationMs - now());
      const epoch = controller;
      setTimer(() => {
        if (live && controller === epoch) tracker?.audible({ substantive: true });
      }, wait);
    } else if (sinkPlaying) tracker?.audible({ substantive: true });
    // Otherwise onPlaying reports it, because no acknowledgment is ahead of it.
  };

  const write = (bytes, pcm = false) => {
    const epoch = controller;
    const target = sink;
    writeChain = writeChain.then(() => {
      if (!live || controller !== epoch) return;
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
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw new Error(STATUS_CODES[response.status] ?? "speech_unavailable");
        }
        const mediaType = response.headers.get("content-type")?.split(";", 1)[0];
        const pcm = mediaType === "audio/pcm" && typeof sink.writePcm === "function";
        if (!response.body || (!pcm && mediaType !== "audio/mpeg"))
          throw new Error("speech_unavailable");
        item.reader = response.body.getReader();
        const selectedStarter = response.headers.get("X-Kova-Speech-Starter");
        if (selectedStarter) {
          // Never emit the prefix until the entire continuation is received,
          // checked and decoded with it. The original answer already contains
          // the prefix, so it is NOT reported as acknowledgment metadata.
          if (nextWrite !== 0 || item.starter?.entry.id !== selectedStarter ||
              response.headers.get("X-Kova-Speech-Model") !== item.starter.clip.modelId ||
              pcm || typeof sink.writeJoined !== "function")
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
          realAudioReady = true;
          wroteAnything = true;
          if (resolveFirstAudio) {
            clearTimer(firstAudioTimer);
            firstAudioTimer = null;
            resolveFirstAudio(true);
            resolveFirstAudio = null;
          }
          markSubstantive();
          nextWrite++;
          continue;
        }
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
          if (!realAudioReady) {
            realAudioReady = true;
            policy.realSpeechStarted();
            clearTimer(timer);
            timer = null;
          }
          if (!wroteAnything) wroteAnything = true;
          await write(value, pcm);
          if (!live || controller !== epoch) return;
          if (resolveFirstAudio) {
            clearTimer(firstAudioTimer);
            firstAudioTimer = null;
            resolveFirstAudio(true);
            resolveFirstAudio = null;
          }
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
        const candidate = item.index === 0 && !wroteAnything && typeof sink?.writeJoined === "function"
          ? matchResponseStarter(item.text) : null;
        if (candidate && voiceId && ackCache?.getStarter) {
          let timerId;
          try {
            const clip = await Promise.race([
              ackCache.getStarter(voiceId, candidate.entry),
              new Promise((resolve) => { timerId = setTimer(() => resolve(null), 180); }),
            ]);
            if (clip && live && controller === epoch && !wroteAnything) item.starter = { entry: candidate.entry, clip };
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
          contentSha256: await sha256Hex(item.text),
          segmentReceipt: item.receipt,
          ...(voiceId ? { voiceId } : {}),
        };
        if (!live || controller !== epoch) throw new Error("speech_unavailable");
        return fetchImpl("/api/speech", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            "X-Kova-Owner": ownerId,
            ...(item.starter
              ? { "X-Kova-Voice-Starter": [
                  item.starter.entry.id, item.starter.clip.modelId, item.starter.clip.voiceFingerprint,
                ].join(":") }
              : typeof sink?.writePcm === "function" ? { Accept: "audio/pcm" } : {}),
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

  const fireAcknowledgment = async () => {
    timer = null;
    const kind = policy.due();
    if (!kind || !live || realAudioReady || !ackCache) return;
    const epoch = controller;
    const clip = await ackCache.get(voiceId, kind);
    // Real audio may have arrived while the clip loaded; then skip it.
    if (!clip || !live || controller !== epoch || realAudioReady || wroteAnything) return;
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
      if (live && controller === epoch) await target.segmentEnd?.();
    });
    await writeChain.catch(() => undefined);
  };

  const stop = (silent = true) => {
    const was = live;
    live = false;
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
      ackAudibleAt = null;
      acknowledgmentText = null;
      acknowledgmentReported = false;
      realDispatched = false;
      realAudioReady = false;
      substantiveMarked = false;
      sinkPlaying = false;
      writeChain = Promise.resolve();
      tracker?.speechEnded(now());
      onState("loading");
      sink = createSink({
        signal: controller.signal,
        onLevel,
        onPlaying: () => {
          if (!live) return;
          sinkPlaying = true;
          if (acknowledgmentText && !acknowledgmentReported) {
            acknowledgmentReported = true;
            onAcknowledgment(acknowledgmentText);
          }
          const substantive = ackAudibleAt === null && realDispatched;
          tracker?.audible({ substantive });
          if (substantive) substantiveMarked = true;
          onState("playing");
        },
        onEnded: () => {
          if (!live) return;
          const acknowledgmentOnly = drainAck !== null;
          stop(false);
          onState("idle");
          if (!acknowledgmentOnly) onEnded();
        },
        onError: () => fail("speech_playback_failed"),
      });
      startedAt = now();
      arm();
    },
    /** A search or extended-reasoning delay was detected for this turn. */
    delay(kind) {
      policy.reason(kind);
      if (live && timer && !realAudioReady) arm();
    },
    /** One signed segment from the chat stream; speaks as soon as bytes arrive. */
    segment({ chatId, messageId, index, text, receipt }) {
      if (!live || closed) return;
      if (!realDispatched) {
        realDispatched = true;
        if (timer && !realAudioReady) arm();
      }
      const item = { chatId, messageId, index, text, receipt, response: null, reader: null };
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
            fail(realAudioReady ? "speech_playback_failed" : "speech_unavailable");
        }, 15000);
      }
      return firstAudio;
    },
    get recoverableFailure() {
      return recoverableFailure;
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
