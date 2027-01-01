import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { fixture, owner } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";
import {
  chooseSettingsSection,
  closeCurrentSettings,
  dismissMobileSidebar,
  openCurrentSettings,
} from "./current-ui";
import { ACK_VARIANTS } from "../../src/lib/voice/acknowledgments.mjs";
import { RESPONSE_STARTERS } from "../../src/lib/voice/response-starters.mjs";

// End-to-end Live Voice in the real app: microphone, streaming speech-to-text,
// chat stream, spoken segments and playback all run through the shipped
// browser code. Only the network services are simulated.

// Avoid continuous video frames and DOM snapshots while timing audio.
// Keep the action trace, explicit screenshots and failure screenshot.
// Keep audio measurements independent of simultaneous glow animation and
// other synthetic microphones in fullyParallel release shards.
test.describe.configure({ mode: "default" });
test.use({
  contextOptions: { reducedMotion: "reduce" },
  serviceWorkers: "block",
  trace: { mode: "retain-on-failure", screenshots: false, snapshots: false },
});

const VOICE = "jessica";
// Non-starter scenarios use only the real waiting recordings. A simulated
// missing manifest would fall back to the 2 MB account-wide inventory.
const bank = JSON.parse(
  readFileSync(new URL(`../../public/voice-acks/${VOICE}/manifest.json`, import.meta.url), "utf8"),
) as { voiceId: string; clips: Record<string, { voiceFingerprint: string; modelId: string }> };
const waitManifest = { ...bank, clips: { ...bank.clips } };
for (const entry of RESPONSE_STARTERS) delete waitManifest.clips[entry.id];
const TOKEN = "voice-e2e-token";
const RECEIPT = `${"r".repeat(40)}.${"s".repeat(43)}`;
const FINGERPRINT = bank.clips["starter-01"].voiceFingerprint;
const SECOND_VOICE = "roger";
const SECOND_FINGERPRINT: string = JSON.parse(
  readFileSync(
    new URL(`../../public/voice-acks/${SECOND_VOICE}/manifest.json`, import.meta.url),
    "utf8",
  ),
).clips["starter-01"].voiceFingerprint;
const STARTER_MODEL = "eleven_flash_v2_5";
const MOCK_CONTINUATION = readFileSync(
  new URL("../fixtures/voice/starter-tone.mp3", import.meta.url),
);
const PCM_RATE = 24_000;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Quiet 16-bit PCM tone, as /api/speech streams it. */
function pcmTone(ms: number, amplitude = 0.05) {
  const samples = Math.round((PCM_RATE * ms) / 1000);
  const out = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    out.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 220 * i) / PCM_RATE) * amplitude * 32767),
      i * 2,
    );
  return out;
}

const delta = (value: Record<string, unknown>) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", ...value } }] })}\n\n`;

type Reply = { text: string; delayMs?: number; speechMs?: number };
type ChatCall = { text: string; opening: string | null; chatId: string; messageId: string };
type SpeechCall = { body: Record<string, unknown>; headers: Record<string, string> };

async function installVoice(
  page: Page,
  options: {
    starters?: boolean;
    tier?: "free" | "plus" | "pro";
    switchVoice?: boolean;
    truncatedTurbo?: boolean;
    holdFirstToken?: Promise<void>;
    holdFirstProcessor?: boolean;
  } = {},
) {
  const modelId =
    options.tier === "free"
      ? "eleven_v4"
      : options.tier || options.truncatedTurbo
        ? "eleven_v4_turbo"
        : STARTER_MODEL;
  const catalog = [
    { id: VOICE, label: "Jessica", available: true, fingerprint: FINGERPRINT },
    ...(options.switchVoice
      ? [{ id: SECOND_VOICE, label: "Roger", available: true, fingerprint: SECOND_FINGERPRINT }]
      : []),
  ];
  const sockets: { ws: WebSocketRoute; url: URL; chunks: number }[] = [];
  const startup = { tokenRequests: 0, loudFrames: 0, silentAfterSpeech: 0, invalidFrames: 0 };
  const replies: Reply[] = [];
  const chats: ChatCall[] = [];
  const speech: SpeechCall[] = [];
  const clipRequests: { url: string; at: number }[] = [];
  const starterLoads: string[] = [];

  // A controllable microphone: silence until the test "speaks".
  await page.addInitScript((holdFirstProcessor: boolean) => {
    let releaseProcessor!: () => void;
    let processorWaiting = false;
    const processorGate = new Promise<void>((resolve) => {
      releaseProcessor = resolve;
    });
    const state: { context?: AudioContext; gain?: GainNode } = {};
    // Every AudioContext the page makes, so a failed run can show which one
    // never started.
    const started = performance.now();
    const debugLog: string[] = [];
    const note = (event: string) =>
      debugLog.push(`${Math.round(performance.now() - started)} ${event}`);
    const contexts: AudioContext[] = [];
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
        // AudioWorklet module loads bypass page.route in some browsers.
        // Delay only the real microphone module. The browser still loads and
        // executes the shipped worklet when this question has finished.
        if (holdFirstProcessor && this.audioWorklet) {
          const load = this.audioWorklet.addModule.bind(this.audioWorklet);
          this.audioWorklet.addModule = async (url, options) => {
            if (String(url).includes("/worklets/voice-pcm.js") && !processorWaiting) {
              processorWaiting = true;
              await processorGate;
            }
            return load(url, options);
          };
        }
        note(`context ${contexts.length} ${this.sampleRate} ${this.state}`);
        this.addEventListener("statechange", () =>
          note(`context ${contexts.indexOf(this) + 1} ${this.state}`),
        );
      }
    };
    const peaks = new Map<string, number>();
    let spoke = false;
    const readLevels = AnalyserNode.prototype.getFloatTimeDomainData;
    AnalyserNode.prototype.getFloatTimeDomainData = function (
      this: AnalyserNode,
      array: Float32Array<ArrayBuffer>,
    ) {
      readLevels.call(this, array);
      if (!spoke) return;
      let energy = 0;
      for (const value of array) energy += value * value;
      const key = `context ${contexts.indexOf(this.context as AudioContext) + 1}`;
      peaks.set(
        key,
        Math.max(peaks.get(key) ?? 0, Math.round(Math.sqrt(energy / array.length) * 1000) / 1000),
      );
    };
    const fakeStreams = new WeakSet<MediaStream>();
    const localGains: GainNode[] = [];
    let level_ = 0;
    const ensure = () => {
      if (!state.context) {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 180;
        gain.gain.value = 0;
        oscillator.connect(gain);
        oscillator.start();
        state.context = context;
        state.gain = gain;
      }
      void state.context.resume().catch(() => undefined);
      return state as Required<typeof state>;
    };
    Object.assign(window, {
      __kovaTestMic: {
        note,
        debug: () => ({
          log: debugLog,
          contexts: contexts.map((c) => c.state),
          // Loudest level each context's analyser read after the test spoke.
          analysers: Object.fromEntries(peaks),
        }),
        state: () =>
          state.context ? `${state.context.sampleRate} ${state.context.state}` : "none",
        // Cold virtual devices can report "running" before the render clock
        // advances. Schedule the full test question on the microphone clock.
        // The token stays blocked throughout, even on the slowest device.
        async firstQuestion() {
          if (holdFirstProcessor && !processorWaiting)
            throw new Error("Missing delayed audio processor");
          const { gain } = ensure();
          const inputs = localGains.length ? localGains : [gain];
          const ends = inputs.map((input) => {
            const start = input.context.currentTime;
            input.gain.setValueAtTime(0.5, start);
            input.gain.setValueAtTime(0, start + 0.48);
            return { clock: input.context, end: start + 0.72 };
          });
          const deadline = performance.now() + 5000;
          while (ends.some(({ clock, end }) => clock.currentTime < end)) {
            if (performance.now() >= deadline) throw new Error("The test microphone clock stalled");
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          releaseProcessor();
        },
        speak(level: number) {
          const { gain, context } = ensure();
          gain.gain.setValueAtTime(level, context.currentTime);
          level_ = level;
          spoke = level > 0;
          for (const local of localGains)
            local.gain.setValueAtTime(level, local.context.currentTime);
        },
      },
    });
    // Patch the prototype too: WebKit keeps calling the real method when only
    // the instance property is replaced.
    const fakeGetUserMedia = async () => {
      note("getUserMedia");
      const { context, gain } = ensure();
      // Firefox delivers no samples from a stream whose context is not running.
      await Promise.race([
        context.resume().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 2_000)),
      ]);
      const destination = context.createMediaStreamDestination();
      gain.connect(destination);
      fakeStreams.add(destination.stream);
      note(`getUserMedia ready, mic context ${context.state}`);
      return destination.stream;
    };
    // Firefox delivers no samples from a Web Audio stream into a different
    // AudioContext, and WebKit does so only some of the time; a real microphone
    // runs into neither. There the test microphone is rebuilt inside the context
    // that asks for it, and Firefox's real rule is kept: only a context at the
    // device's rate may connect.
    const firefox = navigator.userAgent.includes("Firefox");
    const webkit = !firefox && !navigator.userAgent.includes("Chrome");
    if (firefox || webkit) {
      const original = AudioContext.prototype.createMediaStreamSource;
      AudioContext.prototype.createMediaStreamSource = function (
        this: AudioContext,
        stream: MediaStream,
      ) {
        if (!fakeStreams.has(stream)) return original.call(this, stream);
        const { context: device } = ensure();
        if (firefox && this.sampleRate !== device.sampleRate)
          throw new DOMException(
            "AudioContext.createMediaStreamSource: Connecting AudioNodes from AudioContexts with different sample-rate is currently not supported.",
            "NotSupportedError",
          );
        const oscillator = this.createOscillator();
        const local = this.createGain();
        oscillator.frequency.value = 180;
        local.gain.value = level_;
        oscillator.connect(local);
        oscillator.start();
        localGains.push(local);
        return local as unknown as MediaStreamAudioSourceNode;
      };
    }
    for (const target of [MediaDevices.prototype, navigator.mediaDevices]) {
      Object.defineProperty(target, "getUserMedia", {
        configurable: true,
        writable: true,
        value: fakeGetUserMedia,
      });
    }
  }, options.holdFirstProcessor === true);

  // When each chat and speech request was sent and answered, on the page's own
  // clock. The simulated services answer at once, but how fast the browser's
  // request routing delivers them varies with the test machine's load, so the
  // time they spend in flight is measured and kept apart from the browser's own
  // work. "turn" marks the moment the test commits a spoken turn.
  await page.addInitScript(() => {
    const log: { path: string; start: number; end: number }[] = [];
    const native = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const path = new URL(url, location.href).pathname;
      const start = performance.now();
      const response = await native(input, init);
      if (path === "/api/chat" || path === "/api/speech")
        log.push({ path, start, end: performance.now() });
      return response;
    };
    Object.assign(window, {
      __kovaTestFetches: {
        log,
        turn: () => log.push({ path: "turn", start: performance.now(), end: performance.now() }),
      },
    });
  });

  await page.routeWebSocket(/^wss:\/\/api\.elevenlabs\.io\/v1\/speech-to-text\/realtime/, (ws) => {
    const entry = { ws, url: new URL(ws.url()), chunks: 0 };
    sockets.push(entry);
    ws.onMessage((message) => {
      try {
        const frame = JSON.parse(String(message));
        if (frame.message_type !== "input_audio_chunk") return;
        entry.chunks++;
        if (options.holdFirstToken && sockets[0] === entry) {
          // Inspect the actual resampled waveform delivered over the socket.
          // Silent frames or a hard-coded transcript cannot prove early capture.
          const pcm = Buffer.from(frame.audio_base_64, "base64");
          if (pcm.byteLength !== 1280 || frame.sample_rate !== 16000) startup.invalidFrames++;
          let peak = 0;
          for (let i = 0; i + 1 < pcm.length; i += 2)
            peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
          if (peak > 3000) {
            startup.loudFrames++;
            startup.silentAfterSpeech = 0;
          } else if (startup.loudFrames) startup.silentAfterSpeech++;
        }
      } catch {
        // Ignore anything that is not a JSON audio chunk.
      }
    });
    setTimeout(
      () => ws.send(JSON.stringify({ message_type: "session_started", session_id: "e2e" })),
      30,
    );
  });

  await page.route("**/api/voice", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          configured: true,
          stt: true,
          tts: true,
          sts: false,
          conversation: true,
          realtime: true,
          voices: catalog.map(({ id, label, available }) => ({ id, label, available })),
          defaultVoiceId: VOICE,
          // Like /api/voice: the live model and each usable voice's hash.
          speech: {
            modelId,
            voices: catalog.map(({ id, fingerprint }) => ({ id, fingerprint })),
          },
        },
      });
    startup.tokenRequests++;
    if (options.holdFirstToken && startup.tokenRequests === 1) await options.holdFirstToken;
    return route.fulfill({ json: { token: TOKEN } });
  });

  await page.route("**/api/chat", async (route) => {
    const request = route.request();
    const body = JSON.parse(request.postData() ?? "{}");
    const headers = request.headers();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const last = messages.at(-1);
    const call: ChatCall = {
      text: typeof last?.content === "string" ? last.content : JSON.stringify(last ?? body),
      opening: headers["x-kova-voice-opening"] ?? null,
      chatId: String(body.chatId),
      messageId: headers["x-kova-assistant-message-id"],
    };
    const reply = replies.shift() ?? { text: "Okay." };
    chats.push(call);
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
    // Like the server: an accepted opening is the first words of the answer.
    const opening = RESPONSE_STARTERS.find((entry) => entry.id === call.opening);
    const text = opening ? `${opening.text} ${reply.text}` : reply.text;
    const sentences = text.match(/[^.!?]+[.!?]+\s*/gu) ?? [text];
    let sse = delta({ kind: "voice_model_receipt", receipt: RECEIPT });
    sentences.forEach((sentence, index) => {
      sse += delta({ content: sentence });
      sse += delta({
        kind: "voice_segment",
        chatId: call.chatId,
        messageId: call.messageId,
        index,
        text: sentence.trim(),
        contentSha256: sha256(sentence.trim()),
        receipt: RECEIPT,
      });
    });
    sse += "data: [DONE]\n\n";
    (call as ChatCall & { speechMs?: number }).speechMs = reply.speechMs;
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: sse });
  });

  await page.route("**/api/speech", async (route) => {
    const request = route.request();
    const headers = request.headers();
    const body = JSON.parse(request.postData() ?? "{}");
    speech.push({ body, headers });
    const chat = chats.find((item) => item.messageId === body.messageId) as
      (ChatCall & { speechMs?: number }) | undefined;
    const ms = chat?.speechMs ?? 500;
    // Like /api/speech: every live segment names the server's model and voice
    // fingerprint, and a starter is honored only for this exact recording.
    const fingerprint = catalog.find((voice) => voice.id === body.voiceId)?.fingerprint;
    if (!fingerprint) return route.fulfill({ status: 403, json: { error: "speech_not_eligible" } });
    const requested =
      body.mode === "live-reply" ? headers["x-kova-voice-resume"] : headers["x-kova-voice-starter"];
    const starter =
      requested && requested.split(":")[1] === modelId && requested.endsWith(fingerprint)
        ? requested.split(":")
        : undefined;
    const extra: Record<string, string> = {
      "X-Kova-Speech-Model": modelId,
      "X-Kova-Speech-Voice": fingerprint,
      ...(starter ? { "X-Kova-Speech-Starter": starter[0] } : {}),
    };
    // Simulate a truncated 16-bit sample. Only the complete, independently
    // authorized reply can produce playable audio for this turn.
    if (options.truncatedTurbo) {
      const segment = body.mode === "live-segment";
      return route.fulfill({
        status: 200,
        headers: {
          "Content-Type": segment ? "audio/pcm" : "audio/mpeg",
          "Cache-Control": "no-store",
          ...extra,
        },
        body: segment ? Buffer.from([0]) : MOCK_CONTINUATION,
      });
    }
    if (!starter || headers.accept === "audio/pcm")
      return route.fulfill({
        status: 200,
        headers: { "Content-Type": "audio/pcm", "Cache-Control": "no-store", ...extra },
        body: pcmTone(ms),
      });
    return route.fulfill({
      status: 200,
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store", ...extra },
      body: MOCK_CONTINUATION,
    });
  });

  await page.route(`**/voice-acks/${VOICE}/manifest.json`, (route) =>
    route.fulfill({ json: options.starters ? bank : waitManifest }),
  );
  await page.route(`**/voice-acks/${VOICE}/*.mp3`, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    clipRequests.push({ url: name, at: Date.now() });
    if (name.startsWith("starter-")) {
      starterLoads.push(name.replace(/\.mp3$/u, ""));
      if (!options.starters) return route.fulfill({ status: 404, body: "" });
    }
    // Exercise the built server's headers and bytes in every browser suite.
    return route.continue();
  });

  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning")
      console.log(`[voice-page ${message.type()}] ${message.text()}`);
  });
  page.on("pageerror", (error) => console.log(`[voice-page error] ${error.message}`));
  const status = page.locator("#kova-inline-voice [role=status]");
  return {
    sockets,
    startup,
    chats,
    speech,
    clipRequests,
    starterLoads,
    status,
    reply: (value: Reply) => replies.push(value),
    async start() {
      await page.getByTestId("voice-button").click();
      await expect(status).toHaveText("Listening…", { timeout: 15_000 });
    },
    /** Speak into the microphone, stop, and have speech-to-text commit the turn. */
    async say(text: string) {
      const socket = sockets.at(-1)!;
      await expect(status).toHaveText("Listening…");
      await expect.poll(() => socket.chunks).toBeGreaterThan(0);
      // Drive both mic edges and the 120 ms pause on the browser clock.
      // No driver round trips between them. The real worklet and WebSocket
      // delivery still determine the measured speech endpoint.
      await page.evaluate(async () => {
        const { __kovaTestMic: mic, __kovaTestFetches: fetches } = window as unknown as {
          __kovaTestMic: { speak(level: number): void };
          __kovaTestFetches: { turn(): void };
        };
        mic.speak(0.5);
        await new Promise((resolve) => setTimeout(resolve, 400));
        mic.speak(0);
        await new Promise((resolve) => setTimeout(resolve, 120));
        fetches.turn();
      });
      socket.ws.send(JSON.stringify({ message_type: "committed_transcript", text }));
      return Date.now();
    },
    /** Each spoken turn's first-sound time, split into browser and simulated-service time. */
    async shares(kind: string) {
      const { records, log, modes } = await page.evaluate(() => ({
        records: (
          window as unknown as {
            __kovaVoiceLatency: { records(): Record<string, number | string>[] };
          }
        ).__kovaVoiceLatency.records(),
        log: (
          window as unknown as {
            __kovaTestFetches: { log: { path: string; start: number; end: number }[] };
          }
        ).__kovaTestFetches.log,
        modes:
          (
            JSON.parse(localStorage.getItem("kova.voice.openings.v1") ?? "{}") as {
              samples?: { mode: string }[];
            }
          ).samples?.map((sample) => sample.mode) ?? [],
      }));
      return turnShares(records, log, modes, kind);
    },
    latency: () =>
      page.evaluate(() =>
        (
          window as unknown as {
            __kovaVoiceLatency: { records(): Record<string, number | string>[] };
          }
        ).__kovaVoiceLatency.records(),
      ),
  };
}

type TurnShare = {
  total: number;
  endpoint: number;
  services: number;
  browser: number;
  mode?: string;
};

/**
 * Splits each turn's time to its first real sound (from the end of speech) into
 * the simulated speech-to-text endpoint, the time the simulated chat and speech
 * services were in flight on the path to that sound, and the browser's own work.
 * A direct answer waits on the chat reply and then its speech; a recorded opening
 * waits only on the chat reply, and only when the device has not yet learned to
 * begin the opening by itself ("begin"). Waiting is counted from the turn's mark,
 * a little before the page received the turn, so the browser's share is never
 * understated.
 */
function turnShares(
  records: Record<string, number | string>[],
  log: { path: string; start: number; end: number }[],
  modes: string[],
  kind: string,
): TurnShare[] {
  const turns: Record<string, number | string>[][] = [];
  for (const record of records) {
    if ("endpoint" in record) turns.push([]);
    turns.at(-1)?.push(record);
  }
  const marks = log.flatMap((entry, index) => (entry.path === "turn" ? [index] : []));
  expect(marks.length, "one mark for each spoken turn").toBe(turns.length);
  const shares: TurnShare[] = [];
  let starterTurns = 0;
  turns.forEach((turn, index) => {
    const value = (metric: string) =>
      Number(turn.find((record) => metric in record)?.[metric] ?? NaN);
    const isKind = turn.some((record) => record.kind === kind);
    const mode = turn.some((record) => record.kind === "starter")
      ? modes[starterTurns++]
      : undefined;
    const total = value("firstSubstantive");
    if (!isKind || !Number.isFinite(total)) return;
    const endpoint = value("endpoint");
    const from = log[marks[index]].start;
    const until = from + (total - endpoint);
    const within = log
      .slice(marks[index] + 1, marks[index + 1] ?? log.length)
      .filter((entry) =>
        kind === "direct" || (kind === "starter" && !Number.isFinite(value("opening")))
          ? entry.path === "/api/chat" || entry.path === "/api/speech"
          : entry.path === "/api/chat" && mode !== "begin",
      )
      .map((entry) => [Math.max(entry.start, from), Math.min(entry.end, until)] as const)
      .filter(([start, end]) => end > start)
      .sort((a, b) => a[0] - b[0]);
    let services = 0;
    let reached = -Infinity;
    for (const [start, end] of within) {
      const begin = Math.max(start, reached);
      if (end > begin) services += end - begin;
      reached = Math.max(reached, end);
    }
    shares.push({
      total,
      endpoint,
      services: Math.round(services * 10) / 10,
      browser: Math.round((total - endpoint - services) * 10) / 10,
      ...(mode ? { mode } : {}),
    });
  });
  return shares;
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("the server delivers intact Voice recordings as MP3 audio", async ({ request }) => {
  for (const file of [
    `voice-acks/${VOICE}/check.mp3`,
    `voice-openings/eleven_v4/${VOICE}/starter-01.mp3`,
    `voice-openings/eleven_v4_turbo/${VOICE}/starter-01.mp3`,
  ]) {
    const response = await request.get(`/${file}`);
    expect(response.status(), file).toBe(200);
    expect(response.headers()["content-type"]?.split(";")[0], file).toBe("audio/mpeg");
    const expected = readFileSync(new URL(`../../public/${file}`, import.meta.url));
    expect((await response.body()).equals(expected), file).toBe(true);
  }
});

test("this browser can capture the microphone for Live Voice", async ({ page }, info) => {
  await fixture(page, "dark");
  await installVoice(page);
  await page.goto("/");
  await waitForKovaHydration(page);
  // A real click gives the page the user activation that audio needs.
  await page.getByRole("textbox", { name: "Message KovaGPT" }).click();
  const steps = await page.evaluate(async () => {
    const result: Record<string, string> = {
      mediaRecorder: typeof MediaRecorder,
      audioWorklet: typeof AudioWorkletNode,
    };
    const within = <T>(promise: Promise<T>, ms: number) =>
      Promise.race([
        promise,
        new Promise<string>((resolve) => setTimeout(() => resolve("timeout"), ms)),
      ]);
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      result.mic = String(mic.getAudioTracks().length);
      let context = new AudioContext({ sampleRate: 16000 });
      result.context = `${context.sampleRate} ${context.state}`;
      try {
        context.createMediaStreamSource(mic);
        result.source = "16000";
      } catch (error) {
        result.source16 = `${(error as Error).name}: ${(error as Error).message}`;
        void context.close();
        context = new AudioContext();
        context.createMediaStreamSource(mic);
        result.source = String(context.sampleRate);
      }
      result.module = String(
        await within(
          context.audioWorklet.addModule("/worklets/voice-pcm.js").then(() => "ok"),
          5_000,
        ),
      );
      const node = new AudioWorkletNode(context, "kova-voice-pcm", {
        processorOptions: { inputRate: context.sampleRate },
      });
      result.resume = String(
        await within(
          context.resume().then(() => context.state),
          3_000,
        ),
      );
      // Same graph as the app: a worklet that reaches no output is not run.
      context.createMediaStreamSource(mic).connect(node).connect(context.destination);
      node.onprocessorerror = () => (result.processorError = "yes");
      result.micContext = (
        window as unknown as { __kovaTestMic: { state(): string } }
      ).__kovaTestMic.state();
      result.chunk = String(
        await within(
          new Promise<string>((resolve) => {
            node.port.onmessage = ({ data }) =>
              resolve(`${(data as ArrayBuffer).byteLength} bytes`);
          }),
          3_000,
        ),
      );
      if (result.chunk === "timeout") {
        // Separate "the worklet never runs" from "the microphone stream is empty".
        const direct = new AudioWorkletNode(context, "kova-voice-pcm", {
          processorOptions: { inputRate: context.sampleRate },
        });
        const tone = context.createOscillator();
        tone.connect(direct).connect(context.destination);
        tone.start();
        result.direct = String(
          await within(
            new Promise<string>((resolve) => {
              direct.port.onmessage = ({ data }) =>
                resolve(`${(data as ArrayBuffer).byteLength} bytes`);
            }),
            3_000,
          ),
        );
        result.micContextAfter = (
          window as unknown as { __kovaTestMic: { state(): string } }
        ).__kovaTestMic.state();
      }
      const socket = new WebSocket(
        "wss://api.elevenlabs.io/v1/speech-to-text/realtime?token=probe",
      );
      result.socket = String(
        await within(
          new Promise<string>((resolve) => {
            socket.onmessage = ({ data }) => resolve(String(data));
            socket.onerror = () => resolve("error");
            socket.onclose = () => resolve("closed");
          }),
          3_000,
        ),
      );
      socket.close();
      void context.close();
    } catch (error) {
      result.error = `${(error as Error).name}: ${(error as Error).message}`;
    }
    return result;
  });
  console.log(`[voice-probe] ${info.project.name} ${JSON.stringify(steps)}`);
  expect(steps.error).toBeUndefined();
  expect(steps.module).toBe("ok");
  expect(steps.resume).toBe("running");
  expect(steps.chunk).toBe("3200 bytes");
  expect(steps.socket).toContain("session_started");
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme}: Live Voice`, () => {
    test("chat storage recovery restores Voice controls at accessible reflow sizes", async ({
      page,
    }) => {
      await fixture(page, theme);
      const voice = await installVoice(page);
      await page.addInitScript(() => {
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function (name, ...args) {
          if (name === "kovagpt-chat-history-v1" && !sessionStorage.getItem("allowHistory"))
            throw new DOMException("Storage interrupted", "InvalidStateError");
          return open.call(this, name, ...args);
        };
      });
      await page.goto("/");
      await waitForKovaHydration(page);
      const retry = page.getByRole("button", { name: "Retry chat sync", exact: true });
      await expect(retry).toBeVisible({ timeout: 15000 });
      const size = page.viewportSize()!;
      // Browser zoom reduces the available CSS viewport. Exercise equivalent
      // layout widths down to the WCAG reflow floor, without scaling the DOM.
      for (const contrast of ["more", "no-preference"] as const) {
        for (const reducedMotion of ["no-preference", "reduce"] as const) {
          await page.emulateMedia({ contrast, reducedMotion });
          for (const zoom of [0.8, 1.25, 1.5, 2, 4, 1]) {
            await page.setViewportSize({
              width: Math.max(320, Math.round(size.width / zoom)),
              height: Math.max(256, Math.round(size.height / zoom)),
            });
            await noHorizontalOverflow(page);
            await expect(retry).toBeEnabled();
            const rect = await retry.boundingBox();
            expect(rect!.x).toBeGreaterThanOrEqual(-1);
            expect(rect!.x + rect!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
          }
        }
      }
      await page.evaluate(() => sessionStorage.setItem("allowHistory", "1"));
      await retry.click();
      await expect(retry).toHaveCount(0);
      const saved = await page.evaluate(
        (id) =>
          new Promise<boolean>((resolve, reject) => {
            const request = indexedDB.open("kovagpt-chat-history-v1");
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const db = request.result;
              const read = db.transaction("meta").objectStore("meta").get(id);
              read.onerror = () => reject(read.error);
              read.onsuccess = () => resolve(read.result?.ownerId === id);
              db.close();
            };
          }),
        owner,
      );
      expect(saved).toBe(true);
      await voice.start();
      await noHorizontalOverflow(page);
      await page.getByRole("button", { name: "Stop voice", exact: true }).click();
      await expect(page.getByTestId("voice-button")).toHaveAttribute("aria-label", "Voice");
    });

    for (const holdFirstProcessor of [false, true]) {
      const delay = holdFirstProcessor ? "a delayed token and audio processor" : "a delayed token";
      test(`the first question survives ${delay} and is answered exactly once`, async ({
        page,
      }) => {
        await fixture(page, theme);
        let release!: () => void;
        const holdFirstToken = new Promise<void>((resolve) => {
          release = resolve;
        });
        const voice = await installVoice(page, { holdFirstToken, holdFirstProcessor });
        await page.goto("/");
        await waitForKovaHydration(page);
        voice.reply({ text: "Forty two." });
        await page.getByTestId("voice-button").click();
        try {
          await expect.poll(() => voice.startup.tokenRequests, { timeout: 15_000 }).toBe(1);
          // Finish speaking entirely before the token or provider session exists.
          await page.evaluate(async () => {
            const mic = (
              window as unknown as {
                __kovaTestMic: { firstQuestion(): Promise<void> };
              }
            ).__kovaTestMic;
            await mic.firstQuestion();
          });
          expect(voice.sockets).toHaveLength(0);
          expect(voice.chats).toHaveLength(0);
        } finally {
          release();
        }
        await expect
          .poll(() => voice.startup.silentAfterSpeech, { timeout: 15_000 })
          .toBeGreaterThanOrEqual(2);
        expect(voice.startup.invalidFrames).toBe(0);
        expect(voice.startup.loudFrames).toBeGreaterThanOrEqual(6);
        expect(voice.sockets).toHaveLength(1);
        const text = "What is six times seven?";
        voice.sockets[0].ws.send(JSON.stringify({ message_type: "committed_transcript", text }));
        await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(2);
        await expect(voice.status).toHaveText("Listening…");
        expect(voice.chats).toHaveLength(1);
        expect(voice.chats[0].text).toContain(text);
        expect(voice.speech).toHaveLength(1);
        expect(voice.speech[0].body).toMatchObject({ mode: "live-segment", text: "Forty two." });
        const records = await voice.latency();
        const turn = Object.assign({}, ...records);
        expect(turn.endpoint).toBeGreaterThan(0);
        expect(turn.firstGenerated).toBeGreaterThanOrEqual(turn.endpoint);
      });
    }

    test("simple questions are answered directly with no filler, and it listens again", async ({
      page,
    }, info) => {
      await fixture(page, theme);
      const voice = await installVoice(page);
      await page.goto("/");
      await waitForKovaHydration(page);
      await voice.start();
      expect(voice.sockets[0].url.searchParams.get("token")).toBe(TOKEN);
      expect(voice.sockets[0].url.searchParams.get("audio_format")).toBe("pcm_16000");
      await noHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`voice-listening-${theme}.png`) });

      voice.reply({ text: "It's 3:15 in the afternoon." });
      await voice.say("What time is it?");
      // Let playback finish and listening resume before DOM queries force layout.
      await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(2);
      await expect.poll(() => voice.chats.length).toBe(1);
      expect(voice.chats[0].text).toContain("What time is it?");
      expect(voice.chats[0].opening).toBeNull();
      await expect(page.getByText("It's 3:15 in the afternoon.").first()).toBeVisible();
      await expect.poll(() => voice.speech.length).toBeGreaterThan(0);
      const first = voice.speech[0];
      expect(first.body).toMatchObject({
        ownerId: owner,
        chatId: voice.chats[0].chatId,
        messageId: voice.chats[0].messageId,
        mode: "live-segment",
        segmentIndex: 0,
        text: "It's 3:15 in the afternoon.",
        contentSha256: sha256("It's 3:15 in the afternoon."),
        segmentReceipt: RECEIPT,
        voiceId: VOICE,
      });
      expect(first.headers["x-kova-owner"]).toBe(owner);
      expect(first.headers["x-kova-voice-starter"]).toBeUndefined();

      await expect(voice.status).toHaveText("Listening…");
      const direct = (await voice.latency()).filter((record) => record.kind === "direct");
      const firstSound = direct.find((record) => "firstSubstantive" in record);
      console.log(`[voice-latency] direct ${info.project.name} ${JSON.stringify(direct)}`);
      expect(firstSound, "the direct answer was heard").toBeTruthy();
      // Keep both budgets. The full simulated turn includes endpointing and
      // service time. The browser also has its own, smaller budget.
      const directShares = await voice.shares("direct");
      console.log(`[voice-share] direct ${info.project.name} ${JSON.stringify(directShares)}`);
      expect(directShares.length).toBeGreaterThan(0);
      for (const share of directShares) {
        expect(share.services, "the simulated services were measured").toBeGreaterThan(0);
        expect(share.total).toBeLessThan(500);
        expect(share.browser).toBeLessThan(200);
      }

      // A short question with a slow reply still gets no waiting clip.
      const before = voice.clipRequests.length;
      voice.reply({ text: "Hi there. What can I do for you?", delayMs: 2_200 });
      await voice.say("Hey Kova");
      await expect(page.getByText("What can I do for you?").first()).toBeVisible({
        timeout: 10_000,
      });
      expect(voice.clipRequests.slice(before)).toEqual([]);
      await expect(page.locator("[data-voice-acknowledgment]")).toHaveCount(0);
      await noHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`voice-direct-${theme}.png`) });
    });

    for (const scenario of [
      "on a direct answer",
      "on a spoken calculation",
      "on a fast explanation",
      "after a recorded opening",
    ]) {
      test(`an incomplete Turbo sample recovers once ${scenario} and resumes listening`, async ({
        page,
      }) => {
        await fixture(page, theme, true, false, "pro");
        const voice = await installVoice(page, { truncatedTurbo: true });
        await page.goto("/");
        await waitForKovaHydration(page);
        await voice.start();
        const recorded = scenario === "after a recorded opening";
        const direct = scenario === "on a direct answer" || scenario === "on a spoken calculation";
        const answer = direct ? "The answer is forty two." : "Ice is less dense than water.";
        voice.reply({ text: answer, delayMs: recorded ? 550 : 0 });
        await voice.say(
          scenario === "on a spoken calculation"
            ? "What is six times seven?"
            : direct
              ? "What is 6 times 7?"
              : "Why does ice float?",
        );
        await expect.poll(() => voice.speech.length, { timeout: 10_000 }).toBe(2);
        await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(2);
        await expect(voice.status).toHaveText("Listening…");
        expect(voice.chats).toHaveLength(1);
        expect(voice.speech.map(({ body }) => body.mode)).toEqual(["live-segment", "live-reply"]);
        const opening = RESPONSE_STARTERS.find((entry) => entry.id === voice.chats[0].opening);
        const resume = voice.speech[1].headers["x-kova-voice-resume"];
        if (recorded) {
          expect(opening).toBeDefined();
          expect(resume).toBe(`${opening!.id}:eleven_v4_turbo:${FINGERPRINT}`);
          expect(voice.speech[0].headers["x-kova-voice-starter"]).toBe(resume);
        } else {
          if (direct) expect(voice.chats[0].opening).toBeNull();
          else expect(opening).toBeDefined();
          expect(voice.speech[0].headers["x-kova-voice-starter"]).toBeUndefined();
          expect(resume).toBeUndefined();
        }
        const text = opening ? `${opening.text} ${answer}` : answer;
        expect(voice.speech[1].body).toMatchObject({
          ownerId: owner,
          chatId: voice.chats[0].chatId,
          messageId: voice.chats[0].messageId,
          voiceModelReceipt: RECEIPT,
          voiceId: VOICE,
          contentSha256: sha256(text),
          text,
        });
      });
    }
    for (const tier of ["free", "plus", "pro"] as const) {
      const expectedModel = tier === "free" ? "eleven_v4" : "eleven_v4_turbo";
      test(`${tier}: fast ${tier === "free" ? "v4" : "Turbo"} explanations stream the full answer under 500 ms without prerecorded playback`, async ({
        page,
      }, info) => {
        await fixture(page, theme, true, false, tier);
        const voice = await installVoice(page, { tier });
        await page.goto("/?voiceTiming=1");
        await waitForKovaHydration(page);
        await voice.start();
        const answer = "Air scatters blue light more strongly than red light.";
        voice.reply({ text: answer });
        await voice.say("Why is the sky blue?");
        await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(2);
        await expect(voice.status).toHaveText("Listening…");
        const opening = RESPONSE_STARTERS.find((entry) => entry.id === voice.chats[0].opening);
        expect(opening).toBeDefined();
        expect(voice.speech).toHaveLength(1);
        expect(voice.speech[0].headers["x-kova-voice-starter"]).toBeUndefined();
        const text = `${opening!.text} ${answer}`;
        expect(voice.speech[0].body).toMatchObject({
          mode: "live-segment",
          text,
          contentSha256: sha256(text),
        });
        const records = await voice.latency();
        console.log(`[voice-latency] ${tier} ${info.project.name} ${JSON.stringify(records)}`);
        expect(records.some((record) => "opening" in record)).toBe(false);
        const turn = Object.assign({}, ...records);
        expect(turn.endpoint).toBeGreaterThanOrEqual(0);
        expect(turn.firstSubstantive).toBeGreaterThanOrEqual(turn.firstAudioBytes);
        expect(turn.firstSubstantive).toBeLessThan(500);
        expect(turn.speechModel).toBe(expectedModel);
        expect(turn.firstGenerated).toBeGreaterThanOrEqual(turn.firstAudioBytes);
        expect(turn.firstGenerated).toBeLessThan(500);
        // Old QA links must never inject developer output above the composer.
        const assertCleanComposer = async (generated: number) => {
          const timing = await page.evaluate(() =>
            (
              window as unknown as {
                __kovaVoiceLatency: { currentTurn(): Record<string, unknown> };
              }
            ).__kovaVoiceLatency.currentTurn(),
          );
          expect(timing.speechModel).toBe(expectedModel);
          expect(timing.firstGenerated).toBe(generated);
          const inline = page.locator("#kova-inline-voice");
          await expect(inline.locator("small")).toHaveCount(0);
          await expect(inline).not.toContainText(
            /Server model|Generated playback|Audio data|\d+ ms/,
          );
        };
        await assertCleanComposer(turn.firstGenerated);
        const firstShares = await voice.shares("starter");
        expect(firstShares).toHaveLength(1);
        expect(firstShares[0].browser).toBeLessThan(200);

        // A second turn in the same session must deliver an actual answer
        // with no opening at all, on the same plan and model.
        const directAnswer = "Forty two.";
        voice.reply({ text: directAnswer });
        await voice.say("What is 6 times 7?");
        await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(3);
        await expect(voice.status).toHaveText("Listening…");
        expect(voice.chats[1].opening).toBeNull();
        expect(voice.speech).toHaveLength(2);
        expect(voice.speech[1].body).toMatchObject({
          mode: "live-segment",
          voiceId: VOICE,
          text: directAnswer,
          contentSha256: sha256(directAnswer),
        });
        expect(voice.speech[1].headers["x-kova-voice-starter"]).toBeUndefined();
        const direct = (await voice.latency()).filter((record) => record.kind === "direct");
        console.log(
          `[voice-latency] ${tier}-direct ${info.project.name} ${JSON.stringify(direct)}`,
        );
        expect(direct.filter((record) => "firstGenerated" in record)).toHaveLength(1);
        const next = Object.assign({}, ...direct);
        expect(next.speechModel).toBe(expectedModel);
        expect(next.opening).toBeUndefined();
        expect(next.endpoint).toBeGreaterThanOrEqual(0);
        expect(next.firstGenerated).toBeGreaterThanOrEqual(next.firstAudioBytes);
        expect(next.firstGenerated).toBeLessThan(500);
        const stats = await page.evaluate(() =>
          (
            window as unknown as {
              __kovaVoiceLatency: { generatedStats(): Record<string, number> };
            }
          ).__kovaVoiceLatency.generatedStats(),
        );
        expect(stats).toMatchObject({
          turns: 2,
          measured: 2,
          unmeasured: 0,
          under500: 2,
          atOrOver500: 0,
        });
        expect(stats.meanMs).toBeLessThan(500);
        expect(stats.maxMs).toBeLessThan(500);
        const directShares = await voice.shares("direct");
        expect(directShares).toHaveLength(1);
        expect(directShares[0].total).toBeLessThan(500);
        expect(directShares[0].browser).toBeLessThan(200);
        await assertCleanComposer(next.firstGenerated);
        await noHorizontalOverflow(page);
      });
    }

    test("switching reply voices in Settings changes the next spoken turn", async ({ page }) => {
      await fixture(page, theme, true, false, "plus");
      const voice = await installVoice(page, { tier: "plus", switchVoice: true });
      await page.goto("/");
      await waitForKovaHydration(page);
      for (const [index, voiceId] of [VOICE, SECOND_VOICE].entries()) {
        if (index) {
          await openCurrentSettings(page);
          const panel = await chooseSettingsSection(page, "Live Voice");
          const picker = panel.getByLabel("Reply voice");
          await expect(picker).toHaveValue(VOICE);
          await picker.selectOption(voiceId);
          await expect(picker).toHaveValue(voiceId);
          await closeCurrentSettings(page);
          // On a phone Settings returns to the open navigation drawer.
          if (
            await page.getByRole("dialog", { name: "Primary navigation", exact: true }).isVisible()
          )
            await dismissMobileSidebar(page);
        }
        const before = voice.sockets.length;
        await voice.start();
        voice.reply({ text: "The answer is forty two." });
        await voice.say("What is 6 times 7?");
        await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(before + 2);
        await expect(voice.status).toHaveText("Listening…");
        expect(voice.speech).toHaveLength(index + 1);
        expect(voice.speech[index].body).toMatchObject({ voiceId, mode: "live-segment" });
        await expect(page.getByText(/Generated playback estimate/)).toHaveCount(0);
        await page.getByRole("button", { name: "Stop voice", exact: true }).click();
        await expect(page.locator("#kova-inline-voice")).toHaveCount(0);
        await noHorizontalOverflow(page);
      }
    });

    test("explanations open with a recorded starter that joins the streamed answer", async ({
      page,
    }, info) => {
      await fixture(page, theme);
      const voice = await installVoice(page, { starters: true });
      await page.goto("/");
      await waitForKovaHydration(page);
      await voice.start();
      const why = ["starter-18", "starter-37", "starter-01", "starter-03", "starter-04"];
      await expect
        .poll(() => why.every((id) => voice.starterLoads.includes(id)), { timeout: 15_000 })
        .toBe(true);

      voice.reply({ text: "Sunlight scatters off the air, and blue light scatters most." });
      await voice.say("Why is the sky blue?");
      // Let playback finish and listening resume before DOM queries force layout.
      await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(2);
      await expect.poll(() => voice.chats.length).toBe(1);
      const opening = voice.chats[0].opening;
      expect(why).toContain(opening);
      const entry = RESPONSE_STARTERS.find((item) => item.id === opening)!;
      // The opening is shown as the start of the same answer, not a separate message.
      await expect(
        page.getByText(`${entry.text} Sunlight scatters off the air`, { exact: false }).first(),
      ).toBeVisible();
      await expect(page.locator("[data-voice-acknowledgment]")).toHaveCount(0);
      await expect.poll(() => voice.speech.length).toBeGreaterThan(0);
      expect(voice.speech[0].headers["x-kova-voice-starter"]).toBe(
        `${opening}:${STARTER_MODEL}:${FINGERPRINT}`,
      );

      // The next explanation uses a different opening.
      voice.reply({ text: "It is mostly a sign that they feel safe and relaxed." });
      await voice.say("Why do cats purr?");
      await expect.poll(() => voice.chats.length).toBe(2);
      expect(why).toContain(voice.chats[1].opening);
      expect(voice.chats[1].opening).not.toBe(opening);
      await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(3);

      const records = await voice.latency();
      console.log(`[voice-latency] starter ${info.project.name} ${JSON.stringify(records)}`);
      const gaps = records
        .filter((record) => "openingGap" in record)
        .map((record) => Number(record.openingGap));
      expect(gaps.length, "the opening joined a continuation").toBeGreaterThan(0);
      expect(records.filter((record) => "continuationScheduled" in record)).toHaveLength(
        gaps.length,
      );
      const generated = records.filter((record) => "firstGenerated" in record);
      expect(generated).toHaveLength(2);
      const continuations = records.filter((record) => "continuationScheduled" in record);
      for (const [index, record] of generated.entries()) {
        expect(record.speechModel).toBe(STARTER_MODEL);
        expect(
          Math.abs(
            Number(record.firstGenerated) - Number(continuations[index].continuationScheduled),
          ),
        ).toBeLessThan(5);
      }
      for (const gap of gaps) expect(gap).toBeLessThan(100);
      // Both a cold opening and one already learned on this device must pass
      // the full simulated turn budget, including all service time.
      const starterShares = await voice.shares("starter");
      console.log(`[voice-share] starter ${info.project.name} ${JSON.stringify(starterShares)}`);
      expect(starterShares.length, "the opening was heard").toBe(2);
      for (const share of starterShares) {
        expect(share.total).toBeLessThan(500);
        expect(share.browser).toBeLessThan(200);
      }
      // The voice settings named the server's voice, so even the first turn on
      // this new device started the opening with the answer text.
      const modes = await page.evaluate(
        () =>
          (
            JSON.parse(localStorage.getItem("kova.voice.openings.v1") ?? "{}") as {
              samples?: { mode: string }[];
            }
          ).samples?.map((sample) => sample.mode) ?? [],
      );
      expect(modes[0]).toBe("stream");
      await noHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`voice-starter-${theme}.png`) });
    });

    test("longer work plays a waiting clip only after a real delay and shows it with the answer", async ({
      page,
    }, info) => {
      await fixture(page, theme);
      const voice = await installVoice(page);
      await page.goto("/");
      await waitForKovaHydration(page);
      await voice.start();
      voice.reply({
        text: "Leaves drift down in red and gold. The air turns crisp and cold.",
        delayMs: 2_600,
      });
      await voice.say("Write a short poem about autumn");
      const spoken = page.locator("[data-voice-acknowledgment]");
      await expect(spoken).toHaveCount(1, { timeout: 10_000 });
      const texts = ACK_VARIANTS.generic.map((item) => item.text);
      expect(texts).toContain((await spoken.textContent())?.trim());
      await expect(page.getByText("Leaves drift down in red and gold.").first()).toBeVisible();
      await expect.poll(() => voice.sockets.length, { timeout: 15_000 }).toBe(2);
      const records = (await voice.latency()).filter((record) => record.kind === "wait");
      console.log(`[voice-latency] wait ${info.project.name} ${JSON.stringify(records)}`);
      const clip = records.find((record) => "firstFeedback" in record);
      const answer = records.find((record) => "firstSubstantive" in record);
      // The waiting clip is heard only after a real delay, and before the answer.
      expect(Number(clip?.firstFeedback)).toBeGreaterThanOrEqual(1_200);
      expect(Number(answer?.firstSubstantive)).toBeGreaterThan(Number(clip?.firstFeedback));
      const generated = records.find((record) => "firstGenerated" in record);
      expect(Number(generated?.firstGenerated)).toBeGreaterThan(Number(clip?.firstFeedback));
      await noHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`voice-waiting-${theme}.png`) });
    });

    test("speaking over Kova stops the audio at once, and Stop ends Voice", async ({
      page,
    }, info) => {
      await fixture(page, theme);
      const voice = await installVoice(page);
      await page.goto("/");
      await waitForKovaHydration(page);
      await voice.start();
      voice.reply({
        text: "Here is a long answer that keeps going for a while so you can interrupt it.",
        speechMs: 6_000,
      });
      await voice.say("Tell me something long");
      await expect(voice.status).toHaveText("Kova is speaking…", { timeout: 10_000 });
      await page.evaluate(() =>
        (window as unknown as { __kovaTestMic: { note: (e: string) => void } }).__kovaTestMic.note(
          "test sees speaking",
        ),
      );
      await page.screenshot({ path: info.outputPath(`voice-speaking-${theme}.png`) });
      await page.waitForTimeout(700);
      const sockets = voice.sockets.length;
      await page.evaluate(() =>
        (
          window as unknown as { __kovaTestMic: { speak(level: number): void } }
        ).__kovaTestMic.speak(0.6),
      );
      await page.evaluate(() =>
        (
          window as unknown as { __kovaTestMic: { note?: (e: string) => void } }
        ).__kovaTestMic.note?.("test speaks"),
      );
      try {
        await expect(voice.status).toHaveText(/Listening…|Starting Voice…/u, { timeout: 2_000 });
      } finally {
        const debug = await page.evaluate(() =>
          (window as unknown as { __kovaTestMic: { debug(): unknown } }).__kovaTestMic.debug(),
        );
        console.log(`[voice-bargein] ${info.project.name} ${theme} ${JSON.stringify(debug)}`);
      }
      await expect.poll(() => voice.sockets.length, { timeout: 5_000 }).toBeGreaterThan(sockets);
      await page.evaluate(() =>
        (
          window as unknown as { __kovaTestMic: { speak(level: number): void } }
        ).__kovaTestMic.speak(0),
      );
      const interrupts = (await voice.latency())
        .filter((record) => "interrupt" in record)
        .map((record) => Number(record.interrupt));
      console.log(`[voice-latency] interrupt ${info.project.name} ${JSON.stringify(interrupts)}`);
      expect(interrupts.length).toBeGreaterThan(0);
      expect(Math.max(...interrupts)).toBeLessThan(200);

      await expect(voice.status).toHaveText("Listening…", { timeout: 10_000 });
      await page.getByRole("button", { name: "Stop voice", exact: true }).click();
      await expect(page.locator("#kova-inline-voice")).toHaveCount(0);
      await expect(page.getByTestId("voice-button")).toHaveAttribute("aria-label", "Voice");
    });
  });
}
