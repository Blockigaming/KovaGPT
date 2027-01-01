import { classifyVoiceDelay, createAckCache } from "../../src/lib/voice/acknowledgments.mjs";
import { createBargeInDetector } from "../../src/lib/voice/barge-in.mjs";
import {
  createStreamingVoicePlayback,
  parseVoiceSegment,
  predictedDelay,
} from "../../src/lib/voice/streaming-playback.mjs";
import { createVoiceLatencyTracker } from "../../src/lib/voice/voice-latency.mjs";
import * as openingPlan from "../../src/lib/voice/opening-plan.mjs";
import * as responseStarters from "../../src/lib/voice/response-starters.mjs";
import {
  createWebAudioSegmentSink,
  primeVoiceAudio,
  supportsStreamingMp3,
  supportsWebAudio,
} from "../../src/lib/voice/webaudio-sink.mjs";
import * as voicePcm from "../../src/lib/voice-pcm.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as principalStorage from "../../src/lib/principal-browser-storage.mjs";
import { createSpeechPlayback, stopActiveSpeechPlayback } from "../../src/lib/speech-playback.mjs";
import { createVoiceSilenceGate } from "../../src/lib/voice/speech-pause.mjs";
import { createHash, webcrypto } from "node:crypto";
import { createHookHarness, elements, loadUiModule, settle } from "../helpers/ui-state-harness.mjs";

const compiled = ts.transpileModule(
  readFileSync("src/components/ComposerVoiceDialog.tsx", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
).outputText;
const compiledView = ts.transpileModule(
  readFileSync("src/components/ComposerVoiceDialogView.tsx", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
).outputText;
const compiledInlineView = ts.transpileModule(
  readFileSync("src/components/ComposerDictationView.tsx", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
).outputText;
const text = (node) =>
  node == null || typeof node === "boolean"
    ? ""
    : Array.isArray(node)
      ? node.map(text).join("")
      : typeof node === "object"
        ? text(node.props?.children)
        : String(node);
const nodes = (node) =>
  !node || typeof node !== "object"
    ? []
    : Array.isArray(node)
      ? node.flatMap(nodes)
      : [node, ...nodes(node.props?.children)];
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
async function waitForRequest(f, count) {
  const deadline = Date.now() + 5000;
  while (f.requests.length < count && Date.now() < deadline) await f.flush();
  assert.equal(f.requests.length, count, `Expected ${count} authenticated request(s)`);
  return f.requests.at(-1);
}
const configured = {
  configured: true,
  stt: true,
  tts: true,
  sts: false,
  conversation: true,
  voices: [
    { id: "default", label: "Default voice", available: true },
    { id: "warm", label: "Warm voice", available: true },
    { id: "locked", label: "Locked voice", available: false },
  ],
  defaultVoiceId: "default",
};
const voiceKey = (owner) =>
  principalStorage.principalScopedStorageKey("kova-voice-selection-v1", owner);

// Execute actual component callbacks with controlled hooks and web APIs, as in
// the repository's existing component runtime harnesses. No real microphone,
// browser permission, provider call, account, credential, or charge is involved.
function fixture(initial = {}, options = {}) {
  const hooks = [],
    effects = [],
    requests = [],
    microphoneRequests = [],
    recorders = [],
    preparations = [],
    voiceSubmissions = [],
    playbackSinks = [];
  const timers = new Map(),
    urls = [],
    revoked = [],
    submitted = [],
    closed = [],
    dispatched = [],
    storageWrites = [],
    storageReads = [];
  let fakeNow = Date.now();
  let fakeRms = 0;
  const audioContexts = [];
  const storage = options.storage ?? new Map();
  const listeners = new Map();
  const fakeDocument = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const fakeWindow = {
    ...(options.webAudioOutput ? { AudioContext: function SafariAudioContext() {} } : {}),
    get localStorage() {
      if (options.storageUnavailable) throw new Error("Storage getter denied");
      return {
        getItem(key) {
          storageReads.push(key);
          if (options.storageReadError) throw new Error("Storage read denied");
          return storage.get(key) ?? null;
        },
        setItem(key, value) {
          if (options.storageWriteError) throw new Error("Storage full");
          storageWrites.push([key, value]);
          storage.set(key, String(value));
        },
        removeItem(key) {
          if (options.storageRemoveError) throw new Error("Storage removal denied");
          storage.delete(key);
        },
      };
    },
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) {
      listeners.get(type)?.delete(callback);
    },
    dispatchEvent(event) {
      dispatched.push(event);
      for (const listener of listeners.get(event.type) ?? []) listener(event);
      return true;
    },
  };
  let cursor = 0,
    dirty = true,
    tree,
    timerId = 0,
    mounted = true;
  let props = {
    open: true,
    userId: "owner-a",
    contextKey: "chat-a",
    disabled: false,
    isStreaming: false,
    latestAssistantText: "A completed reply.",
    latestAssistantReply: {
      chatId: "chat-a",
      messageId: "saved-assistant-a",
      content: "A completed reply.",
    },
    onTranscript: (value) => submitted.push(value),
    onVoiceSubmit: (value, signal, realtime, events) => {
      const pending = deferred();
      voiceSubmissions.push({ value, signal, realtime, events, ...pending });
      return pending.promise;
    },
    onOpenChange: (value) => closed.push(value),
    ...initial,
  };
  const react = {
    useId() {
      return `voice-id-${cursor++}`;
    },
    useState(initialValue) {
      const index = cursor++;
      hooks[index] ??= { value: initialValue };
      return [
        hooks[index].value,
        (next) => {
          const value = typeof next === "function" ? next(hooks[index].value) : next;
          if (!Object.is(value, hooks[index].value)) {
            hooks[index].value = value;
            dirty = true;
          }
        },
      ];
    },
    useRef(value) {
      const index = cursor++;
      hooks[index] ??= { current: value };
      return hooks[index];
    },
    useCallback(value, dependencies) {
      const index = cursor++,
        prior = hooks[index];
      if (!prior || dependencies.some((value, i) => !Object.is(value, prior.dependencies[i])))
        hooks[index] = { value, dependencies };
      return hooks[index].value;
    },
    useLayoutEffect(run, dependencies) {
      const index = cursor++,
        prior = hooks[index];
      if (!prior || dependencies.some((value, i) => !Object.is(value, prior.dependencies[i]))) {
        hooks[index] = { dependencies, cleanup: prior?.cleanup };
        effects.push(() => {
          hooks[index].cleanup?.();
          hooks[index].cleanup = run();
        });
      }
    },
  };
  const jsx = (type, props) =>
    typeof type === "function" ? type(props ?? {}) : { type, props: props ?? {} };
  class FakeRecorder {
    static isTypeSupported(type) {
      return type.startsWith("audio/webm");
    }
    constructor(stream, options) {
      this.stream = stream;
      this.mimeType = options.mimeType;
      this.state = "inactive";
      recorders.push(this);
    }
    start(timeslice) {
      this.state = "recording";
      this.timeslice = timeslice;
    }
    emit(size = 16) {
      this.ondataavailable?.({ data: new Blob([new Uint8Array(size)], { type: this.mimeType }) });
    }
    pause() {
      this.state = "paused";
    }
    resume() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      queueMicrotask(() => {
        this.emit();
        this.onstop?.();
      });
    }
  }
  class FakeAudioContext {
    constructor() {
      this.state = options.audioStartsSuspended ? "suspended" : "running";
      this.closed = 0;
      this.resumes = 0;
      audioContexts.push(this);
    }
    async resume() {
      this.resumes++;
      if (this.resumes >= 2) this.state = "running";
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    createAnalyser() {
      return {
        fftSize: 1024,
        getFloatTimeDomainData(samples) {
          samples.fill(fakeRms);
        },
      };
    }
    async close() {
      this.closed++;
    }
  }
  const player = {
    paused: 0,
    removed: 0,
    loaded: 0,
    pause() {
      this.paused++;
    },
    removeAttribute() {
      this.removed++;
    },
    load() {
      this.loaded++;
    },
  };
  const modules = {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "lucide-react": {},
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/textarea": { Textarea: "textarea" },
    "./composer-voice.css": {},
    "@/components/ui/popover": Object.fromEntries(
      ["Popover", "PopoverContent", "PopoverTrigger"].map((name) => [name, name]),
    ),
    "@/components/ui/dialog": Object.fromEntries(
      [
        "Dialog",
        "DialogContent",
        "DialogDescription",
        "DialogFooter",
        "DialogHeader",
        "DialogTitle",
      ].map((name) => [name, name]),
    ),
    "@/components/ui/select": Object.fromEntries(
      ["Select", "SelectContent", "SelectItem", "SelectTrigger", "SelectValue"].map((name) => [
        name,
        name,
      ]),
    ),
    "@/lib/principal-browser-storage.mjs": {
      ...principalStorage,
      safeBrowserStorage: (area) => principalStorage.safeBrowserStorage(area, fakeWindow),
    },
    "@/lib/voice/speech-pause.mjs": { createVoiceSilenceGate },
    "@/lib/voice/acknowledgments.mjs": { classifyVoiceDelay, createAckCache },
    "@/lib/voice/barge-in.mjs": { createBargeInDetector },
    "@/lib/voice/streaming-playback.mjs": {
      createStreamingVoicePlayback: options.streamingPlayback ?? createStreamingVoicePlayback,
      parseVoiceSegment,
      predictedDelay,
    },
    "@/lib/voice/voice-latency.mjs": { createVoiceLatencyTracker },
    "@/lib/voice/opening-plan.mjs": openingPlan,
    "@/lib/voice/response-starters.mjs": responseStarters,
    "@/lib/voice/webaudio-sink.mjs": {
      createWebAudioSegmentSink: options.webAudioOutput
        ? (sinkOptions) => {
            const speech = modules["@/lib/speech-playback.mjs"];
            const sink = speech.createReadAloudSpeechSink(sinkOptions);
            sink.webAudio = true;
            return sink;
          }
        : createWebAudioSegmentSink,
      primeVoiceAudio,
      supportsWebAudio: options.webAudioOutput
        ? () => true
        : options.streamingPlayback
          ? () => false
          : supportsWebAudio,
      supportsStreamingMp3: options.webAudioOutput
        ? () => false
        : options.streamingPlayback
          ? () => true
          : supportsStreamingMp3,
    },
    "@/lib/voice-pcm.mjs": voicePcm,
    "@/lib/kova-native": {
      KOVA_NATIVE_AUDIO_INTERRUPTION: "kova-native-audio-interruption",
      nativeDictationHandler: () => undefined,
      nativeKovaPlatform: () => options.nativePlatform ?? null,
      sendNativeKovaMessage: (message) => {
        options.nativeMessages?.push(message);
        return true;
      },
    },
    "@/lib/voice-recording": {
      prepareVoiceRecording(blob, { signal }) {
        const pending = deferred();
        preparations.push({ blob, signal, ...pending });
        if (options.holdPreparation) return pending.promise;
        if (options.preparationError) return Promise.reject(new Error(options.preparationError));
        return Promise.resolve(new Blob(["canonical wav fixture"], { type: "audio/wav" }));
      },
    },
    "@/lib/speech-playback.mjs": {
      createSpeechPlayback,
      stopActiveSpeechPlayback,
      createBrowserSpeechSink(options) {
        return modules["@/lib/speech-playback.mjs"].createReadAloudSpeechSink(options);
      },
      createReadAloudSpeechSink(options) {
        const sink = {
          options,
          writes: [],
          ended: 0,
          disposed: 0,
          async write(bytes) {
            this.writes.push(bytes);
            options.onPlaying();
          },
          async end() {
            this.ended++;
          },
          dispose() {
            this.disposed++;
          },
        };
        playbackSinks.push(sink);
        return sink;
      },
    },
    "@/lib/auth-fetch": {
      authFetch(url, init) {
        const pending = deferred();
        requests.push({ url, init, ...pending });
        return pending.promise;
      },
    },
  };
  modules["@/lib/voice/preference"] = loadUiModule("src/lib/voice/preference.ts", modules);
  modules["@/lib/voice/realtime-client"] = {
    prepareVoiceCapture: options.prepareVoiceCapture ?? (() => undefined),
    listenForVoiceTurn: options.listenForVoiceTurn ?? (() => assert.fail("Unexpected live voice")),
  };
  const viewExports = {};
  vm.runInNewContext(compiledView, {
    exports: viewExports,
    require(name) {
      assert.ok(name in modules, `Unexpected view import: ${name}`);
      return modules[name];
    },
  });
  modules["@/components/ComposerVoiceDialogView"] = viewExports;
  const inlineViewExports = {};
  vm.runInNewContext(compiledInlineView, {
    exports: inlineViewExports,
    require(name) {
      assert.ok(name in modules, `Unexpected inline view import: ${name}`);
      return modules[name];
    },
  });
  modules["@/components/ComposerDictationView"] = inlineViewExports;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require(name) {
      assert.ok(name in modules, `Unexpected import: ${name}`);
      return modules[name];
    },
    AbortController,
    AbortSignal,
    Event,
    Blob,
    File,
    FormData,
    Error,
    performance: { now: () => fakeNow },
    Date: class extends Date {
      static now() {
        return fakeNow;
      }
    },
    AudioContext:
      options.audioAnalysis || options.listenForVoiceTurn ? FakeAudioContext : undefined,
    AudioWorkletNode: options.listenForVoiceTurn ? class {} : undefined,
    crypto: webcrypto,
    TextEncoder,
    Uint8Array,
    console,
    window: fakeWindow,
    document: fakeDocument,
    CustomEvent: class {
      constructor(type, { detail }) {
        this.type = type;
        this.detail = detail;
      }
    },
    MediaRecorder: options.unsupported ? undefined : FakeRecorder,
    navigator: {
      mediaDevices: {
        getUserMedia(constraints) {
          options.onMicrophoneRequest?.();
          const pending = deferred();
          microphoneRequests.push({ constraints, ...pending });
          return pending.promise;
        },
      },
    },
    URL: {
      createObjectURL(blob) {
        const url = `blob:voice-${urls.length}`;
        urls.push({ url, blob });
        return url;
      },
      revokeObjectURL(url) {
        revoked.push(url);
      },
    },
    setTimeout(callback, delay) {
      const id = ++timerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    setInterval(callback, delay) {
      const id = ++timerId;
      timers.set(id, { callback, delay, interval: true });
      return id;
    },
    clearInterval(id) {
      timers.delete(id);
    },
  });
  function render() {
    cursor = 0;
    dirty = false;
    tree = exports.ComposerVoiceDialog(props);
    for (const node of nodes(tree)) if (node.type === "audio") node.props.ref.current = player;
    while (effects.length) effects.shift()();
  }
  async function flush() {
    for (let i = 0; i < 10; i++) {
      await new Promise(setImmediate);
      if (dirty && mounted) render();
    }
  }
  function control(label) {
    const found = nodes(tree).find(
      (node) =>
        node.type === "button" &&
        (node.props["aria-label"] === label || text(node).trim() === label),
    );
    assert.ok(found, `Missing button ${label}; visible: ${text(tree)}`);
    return found.props;
  }
  function trackStream() {
    const tracks = [0, 1].map(() =>
      Object.assign(new EventTarget(), {
        enabled: true,
        stopped: 0,
        stop() {
          this.stopped++;
        },
      }),
    );
    return { tracks, getTracks: () => tracks, getAudioTracks: () => tracks };
  }
  render();
  return {
    requests,
    preparations,
    voiceSubmissions,
    playbackSinks,
    microphoneRequests,
    audioContexts,
    recorders,
    timers,
    urls,
    revoked,
    submitted,
    closed,
    player,
    storage,
    storageWrites,
    storageReads,
    dispatched,
    dispatch: (event) => fakeWindow.dispatchEvent(event),
    setVisibility(visibility) {
      fakeDocument.visibilityState = visibility;
      fakeDocument.dispatchEvent(new Event("visibilitychange"));
    },
    // Voice choice lives in Settings only; the composer must never render a picker.
    hasVoicePicker: () =>
      nodes(tree).some((node) => node.type === "Select" || node.type === "SelectTrigger"),
    flush,
    control,
    text: () => text(tree),
    nodes: () => nodes(tree),
    trackStream,
    async speechLevelAt(rms, now) {
      fakeRms = rms;
      fakeNow = now;
      for (const timer of [...timers.values()]) {
        if (timer.interval && timer.delay === 100) timer.callback();
      }
      await flush();
    },
    async bargeInAt(rms, now) {
      fakeRms = rms;
      fakeNow = now;
      for (const timer of [...timers.values()]) {
        if (timer.interval && timer.delay === 40) timer.callback();
      }
      await flush();
    },
    async ready(value = configured) {
      requests[0].resolve(Response.json(value));
      await flush();
    },
    async click(label) {
      const action = control(label);
      assert.ok(!action.disabled, `${label} should be enabled`);
      action.onClick();
      await flush();
    },
    async update(next) {
      props = { ...props, ...next };
      dirty = true;
      await flush();
    },
    async acquire() {
      const acquired = trackStream();
      microphoneRequests.at(-1).resolve(acquired);
      await flush();
      return acquired;
    },
    async recordToRequest() {
      await this.click(
        this.nodes().some((node) => node.type === "textarea") ? "Record again" : "Start recording",
      );
      const acquired = await this.acquire();
      await this.click("Stop and transcribe");
      return acquired;
    },
    async timer(delay) {
      const [id, timer] =
        [...timers].find(([, timer]) => timer.delay === delay && !timer.interval) ?? [];
      assert.ok(timer, `Missing timer ${delay}`);
      timers.delete(id);
      timer.callback();
      await flush();
    },
    unmount() {
      mounted = false;
      for (const hook of hooks) hook?.cleanup?.();
    },
  };
}

test("opening, guests, missing configuration, and playback-only setup never request a microphone", async () => {
  const guest = fixture({ userId: null });
  await guest.flush();
  assert.equal(guest.requests.length, 0);
  assert.match(guest.text(), /Sign in/);
  const absent = fixture();
  await absent.ready({ configured: false, stt: false, tts: false });
  assert.equal(absent.microphoneRequests.length, 0);
  assert.match(absent.text(), /Voice is not available yet/);
  const playback = fixture();
  await playback.ready({ ...configured, stt: false });
  assert.equal(playback.control("Start recording").disabled, true);
  assert.equal(playback.control("Read latest completed reply").disabled, false);
  playback.control("Start recording").onClick();
  await playback.flush();
  assert.equal(playback.microphoneRequests.length, 0);
  const normal = fixture();
  await normal.ready();
  assert.equal(normal.microphoneRequests.length, 0);
  await normal.click("Start recording");
  assert.equal(normal.microphoneRequests.length, 1);
  guest.unmount();
  absent.unmount();
  playback.unmount();
  normal.unmount();
});

test("recording submits authenticated multipart and inserts dictation directly in the draft", async () => {
  const f = fixture();
  await f.ready();
  const stream = await f.recordToRequest();
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  const call = f.requests.at(-1);
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers["X-Kova-Voice-Owner"], "owner-a");
  assert.equal(call.init.body.get("action"), "stt");
  assert.equal(call.init.priority, "high");
  assert.ok(call.init.body.get("audio") instanceof Blob);
  assert.equal(call.init.body.get("audio").name, "recording.wav");
  assert.equal(call.init.body.get("audio").type, "audio/wav");
  call.resolve(Response.json({ text: "Original text" }));
  await f.flush();
  assert.deepEqual(f.submitted, ["Original text"]);
  assert.deepEqual(f.closed, [false]);
  assert.equal(f.voiceSubmissions.length, 0);
  f.unmount();
});

test("cancelled microphone prompts stop every late-acquired track and do not record", async () => {
  const f = fixture();
  await f.ready();
  await f.click("Start recording");
  await f.click("Cancel");
  const stream = await f.acquire();
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.equal(f.recorders.length, 0);
  assert.equal(f.requests.length, 1);
  f.unmount();
});

test("cancel and unmount stop recording tracks, discard chunks, and prevent transcription", async () => {
  for (const unmount of [false, true]) {
    const f = fixture();
    await f.ready();
    await f.click("Start recording");
    const stream = await f.acquire();
    f.recorders[0].emit();
    if (unmount) {
      f.unmount();
      await f.flush();
    } else await f.click("Cancel");
    assert.equal(f.recorders[0].state, "inactive");
    assert.ok(stream.tracks.every((track) => track.stopped > 0));
    assert.equal(f.requests.length, 1);
    assert.equal(f.timers.size, 0);
    f.unmount();
  }
});

test("cancel aborts transcription and ignores its late success", async () => {
  const f = fixture();
  await f.ready();
  await f.recordToRequest();
  const pending = f.requests.at(-1);
  await f.click("Cancel");
  assert.equal(pending.init.signal.aborted, true);
  pending.resolve(Response.json({ text: "Cancelled transcript" }));
  await f.flush();
  assert.doesNotMatch(f.text(), /Cancelled transcript/);
  assert.deepEqual(f.submitted, []);
  f.unmount();
});

test("59-second capture stays bounded and oversized recordings fail without provider calls", async () => {
  const f = fixture();
  await f.ready();
  await f.click("Start recording");
  const stream = await f.acquire();
  await f.timer(59_000);
  assert.equal(f.recorders[0].state, "inactive");
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.equal(f.requests.length, 2);
  f.requests.at(-1).resolve(Response.json({ text: "Keep this draft" }));
  await f.flush();
  assert.deepEqual(f.submitted, ["Keep this draft"]);
  assert.deepEqual(f.closed, [false]);
  f.unmount();

  const oversized = fixture();
  await oversized.ready();
  await oversized.click("Start recording");
  await oversized.acquire();
  oversized.recorders.at(-1).emit(8 * 1024 * 1024 + 1);
  await oversized.flush();
  assert.match(oversized.text(), /8 MB limit/);
  assert.equal(oversized.requests.length, 1);
  assert.deepEqual(oversized.submitted, []);
  oversized.unmount();
});

test("request timeout preserves reviewed text, and errors are readable without leaking raw server content", async () => {
  const f = fixture();
  await f.ready();
  await f.recordToRequest();
  const pending = f.requests.at(-1);
  await f.timer(60_000);
  assert.equal(pending.init.signal.aborted, true);
  pending.reject(new Error("abort"));
  await f.flush();
  assert.match(f.text(), /timed out/);
  assert.deepEqual(f.submitted, []);
  f.unmount();
  for (const [status, error, expected] of [
    [403, "email_verification_required", /Verify your email/],
    [409, "account_changed", /account changed/],
    [429, "quota_exceeded", /usage limit/],
    [503, "voice_not_configured", /Voice is not available yet/],
    [502, "secret-provider-key", /unavailable/],
  ]) {
    const failed = fixture();
    failed.requests[0].resolve(Response.json({ error }, { status }));
    await failed.flush();
    assert.match(failed.text(), expected);
    assert.doesNotMatch(failed.text(), new RegExp(error));
    failed.unmount();
  }
});

test("unsupported browsers and denied permission fail without a recording or upload", async () => {
  const unsupported = fixture({}, { unsupported: true });
  await unsupported.ready();
  await unsupported.click("Start recording");
  assert.match(unsupported.text(), /does not support/);
  assert.equal(unsupported.microphoneRequests.length, 0);
  unsupported.unmount();
  const denied = fixture();
  await denied.ready();
  await denied.click("Start recording");
  denied.microphoneRequests[0].reject(
    Object.assign(new Error("denied"), { name: "NotAllowedError" }),
  );
  await denied.flush();
  assert.match(denied.text(), /access was denied/);
  assert.equal(denied.requests.length, 1);
  assert.equal(denied.recorders.length, 0);
  denied.unmount();
});

test("Dictate reads only the exact saved model-proven reply and stops playback on scope changes", async () => {
  for (const change of [
    { open: false },
    { contextKey: "new-chat" },
    { userId: "new-owner" },
    { latestAssistantText: "A newer completed reply.", latestAssistantReply: undefined },
  ]) {
    const f = fixture();
    await f.ready({ ...configured, stt: false });
    assert.equal(f.requests.length, 1);
    await f.click("Read latest completed reply");
    const call = await waitForRequest(f, 2);
    assert.equal(call.url, "/api/speech");
    assert.deepEqual(JSON.parse(call.init.body), {
      ownerId: "owner-a",
      chatId: "chat-a",
      messageId: "saved-assistant-a",
      contentSha256: createHash("sha256").update("A completed reply.").digest("hex"),
      voiceId: "default",
    });
    call.resolve(
      new Response(new Uint8Array([1, 2]), { headers: { "content-type": "audio/mpeg" } }),
    );
    await f.flush();
    const sink = f.playbackSinks[0];
    assert.equal(sink.writes.length, 1);
    await f.update(change);
    assert.equal(call.init.signal.aborted, true);
    assert.ok(sink.disposed > 0);
    f.unmount();
  }
  const long = fixture({
    latestAssistantText: "x".repeat(4001),
    latestAssistantReply: {
      chatId: "chat-a",
      messageId: "saved-assistant-a",
      content: "x".repeat(4001),
    },
  });
  await long.ready();
  await long.click("Read latest completed reply");
  assert.equal(long.requests.length, 1);
  assert.match(long.text(), /4,000 characters/);
  long.unmount();
});

test("late saved speech after a scope change cannot play audio", async () => {
  const f = fixture();
  await f.ready();
  await f.click("Read latest completed reply");
  const call = await waitForRequest(f, 2);
  await f.update({ contextKey: "elsewhere" });
  assert.equal(call.init.signal.aborted, true);
  call.resolve(new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } }));
  await f.flush();
  assert.equal(f.playbackSinks[0].writes.length, 0);
  f.unmount();
});

test("Dictate Cancel stops speaking and ignores the ended callback", async () => {
  const f = fixture();
  await f.ready();
  await f.click("Read latest completed reply");
  const request = await waitForRequest(f, 2);
  request.resolve(new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } }));
  await f.flush();
  const sink = f.playbackSinks[0];
  assert.equal(sink.writes.length, 1);
  assert.equal(
    f.nodes().find((node) => node.type === "DialogContent").props["data-voice-phase"],
    "speaking",
  );
  await f.click("Cancel");
  assert.equal(request.init.signal.aborted, true);
  assert.equal(sink.disposed, 1);
  sink.options.onEnded();
  await f.flush();
  assert.equal(
    f.nodes().find((node) => node.type === "DialogContent").props["data-voice-phase"],
    "idle",
  );
  assert.equal(f.requests.length, 2);
  f.unmount();
});

test("a different response player stops Dictate speech without leaving it busy", async () => {
  const f = fixture();
  await f.ready();
  await f.click("Read latest completed reply");
  const request = await waitForRequest(f, 2);
  request.resolve(new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } }));
  await f.flush();
  const sink = f.playbackSinks[0];
  assert.equal(sink.writes.length, 1);
  stopActiveSpeechPlayback();
  await f.flush();
  assert.equal(sink.disposed, 1);
  assert.equal(
    f.nodes().find((node) => node.type === "DialogContent").props["data-voice-phase"],
    "idle",
  );
  assert.equal(f.control("Read latest completed reply").disabled, false);
  f.unmount();
});

test("Dictate cannot read a reply without matching saved message proof", async () => {
  for (const latestAssistantReply of [
    undefined,
    { chatId: "chat-a", messageId: "saved-assistant-a", content: "Other reply." },
    { chatId: "chat-a", messageId: "", content: "A completed reply." },
  ]) {
    const f = fixture({ latestAssistantReply });
    await f.ready();
    assert.equal(f.control("Read latest completed reply").disabled, true);
    assert.equal(f.requests.length, 1);
    f.unmount();
  }
});

test("normalization failure retains the original recording for explicit retry without a new microphone request", async () => {
  const options = {
    preparationError: "This recording could not be prepared. Your recording is still available.",
  };
  const f = fixture({}, options);
  await f.ready();
  await f.recordToRequest();
  assert.equal(f.requests.length, 1);
  assert.equal(f.preparations.length, 1);
  assert.match(f.text(), /still available/);
  assert.equal(f.control("Retry transcription").disabled, false);
  options.preparationError = null;
  await f.click("Retry transcription");
  assert.equal(f.microphoneRequests.length, 1);
  assert.equal(f.requests.length, 2);
  assert.equal(f.preparations[0].blob, f.preparations[1].blob);
  f.requests.at(-1).resolve(Response.json({ text: "Recovered recording" }));
  await f.flush();
  assert.deepEqual(f.submitted, ["Recovered recording"]);
  assert.deepEqual(f.closed, [false]);
  assert.ok(
    !f
      .nodes()
      .some((node) => node.type === "button" && text(node).trim() === "Retry transcription"),
  );
  f.unmount();
});

test("late audio conversion cannot upload after cancel, close, account/context changes, or unmount", async () => {
  for (const change of [
    "cancel",
    "unmount",
    { open: false },
    { userId: "owner-b" },
    { contextKey: "chat-b" },
  ]) {
    const f = fixture({}, { holdPreparation: true });
    await f.ready();
    await f.recordToRequest();
    const pending = f.preparations[0];
    assert.ok(pending);
    assert.equal(f.requests.length, 1);
    if (change === "cancel") await f.click("Cancel");
    else if (change === "unmount") f.unmount();
    else await f.update(change);
    assert.equal(pending.signal.aborted, true);
    pending.resolve(new Blob(["late converted audio"], { type: "audio/wav" }));
    await f.flush();
    assert.equal(f.requests.filter((request) => request.init.method === "POST").length, 0);
    assert.ok(
      !f
        .nodes()
        .some((node) => node.type === "button" && text(node).trim() === "Retry transcription"),
    );
    f.unmount();
  }
});

test("provider failure retains retryable audio and recovery inserts transcript directly", async () => {
  const f = fixture();
  await f.ready();
  await f.recordToRequest();
  f.requests
    .at(-1)
    .resolve(Response.json({ error: "voice_provider_unavailable" }, { status: 502 }));
  await f.flush();
  assert.equal(f.control("Retry transcription").disabled, false);
  assert.deepEqual(f.submitted, []);
  await f.click("Retry transcription");
  f.requests.at(-1).resolve(Response.json({ text: "Recovered draft" }));
  await f.flush();
  assert.deepEqual(f.submitted, ["Recovered draft"]);
  assert.deepEqual(f.closed, [false]);
  f.unmount();
});

test("repeated recording and TTS clicks are serialized before a rerender", async () => {
  const f = fixture();
  await f.ready();
  const record = f.control("Start recording");
  record.onClick();
  record.onClick();
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1);
  await f.click("Cancel");
  const read = f.control("Read latest completed reply");
  read.onClick();
  read.onClick();
  await waitForRequest(f, 2);
  f.unmount();
});

test("the chat voice screen has no voice picker and speaks with the voice saved in Settings", async () => {
  for (const mode of ["dictate", "voice"]) {
    const f = fixture({ mode });
    await f.ready();
    assert.equal(f.hasVoicePicker(), false, mode);
    assert.doesNotMatch(f.text(), /Reply voice|Choose a voice|View plans/, mode);
    f.unmount();
  }
  const saved = fixture({}, { storage: new Map([[voiceKey("owner-a"), "warm"]]) });
  await saved.ready();
  await saved.click("Read latest completed reply");
  await waitForRequest(saved, 2);
  assert.equal(JSON.parse(saved.requests.at(-1).init.body).voiceId, "warm");
  assert.equal(saved.storageWrites.length, 0, "The composer never writes the voice choice");
  saved.unmount();
});

test("a stored voice that is locked, unknown or malformed is discarded for the plan default", async () => {
  for (const savedChoice of ["unknown-provider-id", "locked", "", "x".repeat(1000)]) {
    const storage = new Map([[voiceKey("owner-a"), savedChoice]]);
    const f = fixture({}, { storage });
    await f.ready({ ...configured, defaultVoiceId: "default" });
    await f.click("Read latest completed reply");
    await waitForRequest(f, 2);
    assert.equal(JSON.parse(f.requests.at(-1).init.body).voiceId, "default");
    assert.equal(storage.has(voiceKey("owner-a")), false);
    f.unmount();
  }
  const guest = fixture({ userId: null });
  await guest.flush();
  assert.equal(guest.storageReads.length, 0);
  assert.equal(guest.storageWrites.length, 0);
  guest.unmount();
});

test("Voice conversations speak with the Settings voice and Stop rejects late audio", async () => {
  const f = fixture({ mode: "voice" }, { storage: new Map([[voiceKey("owner-a"), "warm"]]) });
  await f.ready();
  const { submission } = await voiceTurn(f);
  submission.resolve(savedVoiceReply());
  await f.flush();
  const oldSpeech = f.requests.at(-1);
  assert.equal(oldSpeech.url, "/api/speech");
  assert.deepEqual(JSON.parse(oldSpeech.init.body), {
    ownerId: "owner-a",
    chatId: "chat-a",
    messageId: "new-voice-assistant",
    contentSha256: "a".repeat(64),
    voiceId: "warm",
  });
  await f.click("Stop");
  assert.equal(oldSpeech.init.signal.aborted, true);
  oldSpeech.resolve(
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
  );
  const oldSink = f.playbackSinks[0];
  oldSink.options.onEnded();
  await f.flush();
  assert.equal(oldSink.writes.length, 0, "The old voice never reaches playback after Stop");
  assert.ok(oldSink.disposed > 0);
  assert.equal(f.microphoneRequests.length, 1, "The old voice cannot begin another turn");
  f.unmount();
});

test("empty, locked-only and malformed catalogs never enable unauthorized TTS", async () => {
  for (const voices of [
    [],
    configured.voices.filter((voice) => !voice.available),
    [{ id: "bad/id", label: "Bad", available: true }],
    [{ id: "safe", label: "Bad\nlabel", available: true }],
    [{ id: "safe", label: "Safe", available: "true" }],
    [configured.voices[0], configured.voices[0]],
  ]) {
    const f = fixture();
    await f.ready({ ...configured, voices });
    assert.equal(f.control("Read latest completed reply").disabled, true);
    f.control("Read latest completed reply").onClick();
    await f.flush();
    assert.equal(f.requests.length, 1);
    f.unmount();
  }
});

test("voice canvas keeps processor details contextual and secondary controls out of the main flow", async () => {
  const model = { type: "button", props: { children: "Existing model control" } };
  const f = fixture({ conversationModelControl: model });
  await f.ready();
  const dialog = f.nodes().find((node) => node.type === "DialogContent");
  assert.equal(dialog.props["data-voice-availability"], "ready");
  assert.equal(dialog.props["data-voice-phase"], "idle");
  assert.equal(dialog.props.className, "kova-voice-dialog");
  assert.ok(!f.nodes().some((node) => node.type === "details"));
  assert.ok(
    f
      .nodes()
      .some((node) => node.type === "div" && node.props["aria-label"] === "Conversation model"),
  );
  assert.ok(
    f
      .nodes()
      .some(
        (node) =>
          node.type === "button" && node.props["aria-label"] === "How your audio is processed",
      ),
  );
  const disclosure = f
    .nodes()
    .find((node) => node.type === "PopoverContent" && text(node).includes("ElevenLabs"));
  assert.ok(disclosure);
  assert.ok(
    !f
      .nodes()
      .some(
        (node) => node.type === "PopoverContent" && text(node).includes("Existing model control"),
      ),
  );
  assert.match(text(disclosure), /When you stop or reach 59 seconds/);
  assert.match(text(disclosure), /Cancel before stopping to discard audio/);
  const outsidePopoverText = (node) =>
    node == null || typeof node === "boolean"
      ? ""
      : Array.isArray(node)
        ? node.map(outsidePopoverText).join("")
        : typeof node === "object"
          ? node.type === "PopoverContent"
            ? ""
            : outsidePopoverText(node.props?.children)
          : String(node);
  assert.doesNotMatch(outsidePopoverText(dialog), /ElevenLabs|Conversation settings/);
  assert.equal(
    f.nodes().filter((node) => node.type === "button" && text(node).trim() === "Close").length,
    1,
  );
  assert.equal(f.control("Start recording").title, "Start recording");
  const mark = f
    .nodes()
    .find((node) => node.type === "svg" && node.props.className === "kova-voice-mark");
  assert.equal(mark.props["aria-hidden"], "true");
  assert.equal(mark.props.focusable, "false");
  assert.equal(f.microphoneRequests.length, 0);
  assert.equal(f.requests.length, 1);
  f.unmount();
});

test("unavailable canvas has no pretend microphone and playback-only copy does not invite recording", async () => {
  const f = fixture();
  await f.ready({ configured: false, stt: false, tts: false });
  assert.equal(
    f.nodes().find((node) => node.type === "DialogContent").props["data-voice-availability"],
    "unconfigured",
  );
  assert.ok(
    !f.nodes().some((node) => node.type === "button" && /record|transcrib|reply/i.test(text(node))),
  );
  assert.match(f.text(), /Voice is not available yet/);
  await f.click("Close");
  assert.deepEqual(f.closed, [false]);
  assert.equal(f.microphoneRequests.length, 0);
  f.unmount();

  const playback = fixture();
  await playback.ready({ ...configured, stt: false });
  assert.match(playback.text(), /Hear a reply/);
  assert.doesNotMatch(
    playback.text(),
    /Ready to talk|Record a message|Record a thought|Speak, review/,
  );
  assert.equal(playback.control("Start recording").disabled, true);
  playback.unmount();
});

test("presentation boundary cannot initiate media, requests, storage or timers", () => {
  const view = readFileSync("src/components/ComposerVoiceDialogView.tsx", "utf8");
  assert.doesNotMatch(
    view,
    /authFetch|getUserMedia|MediaRecorder|localStorage|sessionStorage|\bfetch\s*\(|setTimeout|setInterval|useEffect|useLayoutEffect/,
  );
  const styles = readFileSync("src/components/composer-voice.css", "utf8");
  const restingOrb = styles.match(/\.kova-voice-mark\s*\{([^}]+)\}/)?.[1];
  assert.ok(restingOrb);
  assert.doesNotMatch(restingOrb, /animation\s*:/, "Idle voice never pretends to be recording");
  assert.match(
    styles,
    /\.kova-voice-dialog:is\(\[data-voice-phase="recording"\], \[data-voice-phase="speaking"\]\)[\s\S]*?\.kova-voice-mark\s*\{[^}]*animation:/,
  );
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.kova-voice-mark\s*\{\s*animation: none/,
  );
  assert.match(styles, /safe-area-inset-top/);
  assert.match(styles, /safe-area-inset-bottom/);
  assert.match(styles, /focus-visible/);
});

test("idle status is visually quiet while actual recording progress stays announced", async () => {
  const f = fixture();
  await f.ready();
  const idleStatus = f.nodes().find((node) => node.props?.role === "status");
  assert.match(idleStatus.props.className, /sr-only/);
  assert.equal(idleStatus.props["aria-live"], "polite");
  await f.click("Start recording");
  await f.acquire();
  const recordingStatus = f.nodes().find((node) => node.props?.role === "status");
  assert.doesNotMatch(recordingStatus.props.className, /sr-only/);
  assert.match(text(recordingStatus), /Recording · 0s of 59s/);
  assert.equal(recordingStatus.props["aria-live"], "polite");
  f.unmount();
});

test("an operation error replaces the ready hero and appears before recovery controls", async () => {
  const f = fixture();
  await f.ready();
  await f.recordToRequest();
  f.requests
    .at(-1)
    .resolve(Response.json({ error: "voice_provider_unavailable" }, { status: 502 }));
  await f.flush();
  const dialog = f.nodes().find((node) => node.type === "DialogContent");
  assert.equal(dialog.props["data-voice-error"], "true");
  assert.equal(dialog.props["data-voice-content-first"], "true");
  assert.equal(dialog.props["data-voice-compact"], "true");
  assert.equal(text(f.nodes().find((node) => node.type === "h2")), "Voice needs attention");
  assert.doesNotMatch(f.text(), /Ready to talk|Ready when you are/);
  assert.ok(!f.nodes().some((node) => node.props?.className === "kova-voice-mark"));
  const canvas = f.nodes().find((node) => node.props?.className === "kova-voice-canvas");
  assert.ok(nodes(canvas).some((node) => node.props?.role === "alert"));
  assert.match(text(canvas), /voice service is unavailable/i);
  const alertIndex = f.nodes().findIndex((node) => node.props?.role === "alert");
  const retryIndex = f
    .nodes()
    .findIndex((node) => node.type === "button" && text(node) === "Retry transcription");
  assert.ok(alertIndex < retryIndex);
  assert.equal(f.control("Retry transcription").disabled, false);
  f.unmount();
});

test("transcript and playback prioritize their content while inactive voice uses a compact panel", async () => {
  const f = fixture();
  await f.ready();
  await f.recordToRequest();
  f.requests.at(-1).resolve(Response.json({ text: "A transcript that remains fully editable." }));
  await f.flush();
  assert.deepEqual(f.submitted, ["A transcript that remains fully editable."]);
  assert.deepEqual(f.closed, [false]);
  f.unmount();

  const playback = fixture();
  await playback.ready();
  await playback.click("Read latest completed reply");
  const request = await waitForRequest(playback, 2);
  request.resolve(new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } }));
  await playback.flush();
  assert.equal(
    playback.nodes().find((node) => node.type === "DialogContent").props[
      "data-voice-content-first"
    ],
    "true",
  );
  assert.ok(!playback.nodes().some((node) => node.props?.className === "kova-voice-mark"));
  assert.equal(playback.playbackSinks.at(-1).writes.length, 1);
  assert.ok(!playback.nodes().some((node) => node.type === "audio"));
  playback.unmount();

  const absent = fixture();
  await absent.ready({ configured: false, stt: false, tts: false });
  assert.equal(
    absent.nodes().find((node) => node.type === "DialogContent").props["data-voice-compact"],
    "true",
  );
  absent.unmount();
  const styles = readFileSync("src/components/composer-voice.css", "utf8");
  assert.match(
    styles,
    /\[data-voice-content-first="true"\] \.kova-voice-canvas\s*\{[^}]*min-height: 0;[^}]*flex: 0 0 auto;/,
  );
  assert.match(styles, /\.kova-voice-dialog\[data-voice-compact="true"\]\s*\{[^}]*height: auto;/);
});

const savedVoiceReply = (change = {}) => ({
  ownerId: "owner-a",
  chatId: "chat-a",
  messageId: "new-voice-assistant",
  content: "A saved response to this voice turn.",
  contentSha256: "a".repeat(64),
  ...change,
});
async function voiceTurn(f) {
  await f.ready();
  await f.click("Start");
  const acquired = await f.acquire();
  await f.click("Finish turn");
  f.requests.at(-1).resolve(Response.json({ text: "  Spoken current turn  " }));
  await f.flush();
  assert.equal(f.voiceSubmissions.length, 1);
  return { acquired, submission: f.voiceSubmissions[0] };
}
test("chat window limit asks the default ElevenLabs voice to speak the reset time", async () => {
  const f = fixture({ mode: "voice" });
  const { submission } = await voiceTurn(f);
  submission.reject({
    code: "message_window_limit",
    resetsAt: new Date(Date.now() + 82.5 * 60_000).toISOString(),
  });
  await f.flush();
  const tts = f.requests.at(-1);
  assert.equal(tts.url, "/api/voice");
  assert.deepEqual(JSON.parse(tts.init.body), {
    action: "tts",
    text: "Whoops! You've hit your usage limit, although we can talk again in 1 hour and 23 minutes.",
  });
  tts.resolve(Response.json({}, { status: 503 }));
  await f.flush();
  assert.match(f.text(), /1 hour and 23 minutes/);
  assert.equal(f.microphoneRequests.length, 1);
  f.unmount();
});

async function voiceReply(f) {
  const turn = await voiceTurn(f);
  turn.submission.resolve(savedVoiceReply());
  await f.flush();
  const speech = f.requests.at(-1);
  assert.equal(speech.url, "/api/speech");
  speech.resolve(
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
  );
  await f.flush();
  return { ...turn, speech, sink: f.playbackSinks[0] };
}

test("hands-free Voice sends only after sustained speech and a genuine pause", async () => {
  const f = fixture({ mode: "voice", autoStartVoice: true }, { audioAnalysis: true });
  await f.ready();
  const stream = await f.acquire();
  assert.equal(f.audioContexts.length, 1);
  assert.equal(
    f.nodes().some((n) => n.props?.["aria-label"] === "Finish turn"),
    false,
  );
  await f.speechLevelAt(0.03, 100);
  await f.speechLevelAt(0.03, 350);
  await f.speechLevelAt(0.001, 900);
  assert.equal(f.requests.length, 1, "A short pause must not send a transcript");
  await f.speechLevelAt(0.001, 1510);
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.equal(f.requests[1]?.url, "/api/voice", "Silence after speech submits STT");
  assert.equal(f.requests[1]?.init?.method, "POST");
  assert.equal(f.audioContexts[0].closed, 1, "Audio analysis stops before upload");
  f.unmount();
});

test("hands-free Voice never sends a billable empty recording after idle timeout", async () => {
  const f = fixture({ mode: "voice", autoStartVoice: true }, { audioAnalysis: true });
  await f.ready();
  await f.acquire();
  await f.speechLevelAt(0.001, 100);
  await f.timer(59_000);
  assert.equal(f.requests.length, 1, "No provider POST without detected speech");
  assert.equal(f.audioContexts[0].closed, 1);
  assert.match(f.text(), /No speech detected/);
  f.unmount();
});

test("empty-composer Voice begins exactly once after the authorized ElevenLabs capability check", async () => {
  const f = fixture({ mode: "voice", autoStartVoice: true });
  assert.equal(f.requests[0].url, "/api/voice");
  assert.match(f.text(), /Starting Voice…/);
  assert.equal(f.requests[0].init.priority, "high");
  assert.doesNotMatch(f.text(), /Checking voice|Ready to talk|Latest saved reply/);
  assert.equal(f.microphoneRequests.length, 0, "No microphone access before server authorization");
  await f.ready();
  assert.equal(f.microphoneRequests.length, 1, "Approved Voice click starts recording");
  assert.match(f.text(), /Starting Voice…/, "The same screen remains during microphone startup");
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1, "Rerenders must not restart the microphone");
  const acquired = await f.acquire();
  await f.click("Finish turn");
  assert.ok(acquired.tracks.every((track) => track.stopped > 0));
  f.unmount();
});

test("Voice keeps the startup screen during one transient capability retry", async () => {
  const f = fixture({ mode: "voice", autoStartVoice: true });
  f.requests[0].resolve(new Response(null, { status: 502 }));
  const retry = await waitForRequest(f, 2);
  assert.match(f.text(), /Starting Voice…/);
  assert.equal(f.microphoneRequests.length, 0);
  retry.resolve(Response.json(configured));
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1);
  f.unmount();
});

test("the waveform starts recorded ElevenLabs Voice when realtime cannot connect", async () => {
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    {
      async listenForVoiceTurn({ getToken }) {
        assert.equal(await getToken(), "fixture-token");
        throw new Error("The realtime connection dropped before listening");
      },
    },
  );
  await f.ready({ ...configured, realtime: true });
  const realtime = await waitForRequest(f, 2);
  assert.deepEqual(JSON.parse(realtime.init.body), { action: "realtime" });
  assert.equal(realtime.init.priority, "high");
  realtime.resolve(Response.json({ token: "fixture-token" }));
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1);
  assert.match(f.text(), /Starting Voice…/);
  assert.doesNotMatch(f.text(), /Realtime connection failed|Latest saved reply|Original/);
  await f.acquire();
  assert.match(f.text(), /Listening…/);
  assert.doesNotMatch(f.text(), /Starting Voice…/);
  await f.speechLevelAt(0.03, 100);
  await f.speechLevelAt(0.03, 350);
  await f.speechLevelAt(0.001, 900);
  await f.speechLevelAt(0.001, 1510);
  const stt = await waitForRequest(f, 3);
  assert.equal(stt.url, "/api/voice");
  assert.equal(stt.init.body.get("action"), "stt");
  stt.resolve(Response.json({ text: "A voice turn" }));
  await f.flush();
  assert.equal(f.voiceSubmissions[0].value, "A voice turn");
  f.unmount();
});

test("the waveform does not retry recording after a realtime rate limit", async () => {
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    { listenForVoiceTurn: async ({ getToken }) => getToken() },
  );
  await f.ready({ ...configured, realtime: true });
  const realtime = await waitForRequest(f, 2);
  realtime.resolve(Response.json({ error: "voice_provider_rate_limited" }, { status: 429 }));
  await f.flush();
  assert.equal(f.requests.length, 2);
  assert.equal(f.microphoneRequests.length, 0);
  assert.match(f.text(), /Voice is busy right now/);
  f.unmount();
});

test("automatic Voice never requests a microphone for unavailable conversation configuration", async () => {
  const f = fixture({ mode: "voice", autoStartVoice: true });
  await f.ready({ ...configured, conversation: false });
  assert.equal(f.microphoneRequests.length, 0);
  assert.equal(f.requests.length, 1, "Only the safe configuration GET is allowed");
  f.unmount();
});

test("Voice requires explicit Start and uses STT before the existing chat callback; Dictate never submits chat", async () => {
  const f = fixture({ mode: "voice" });
  await f.ready();
  assert.equal(f.microphoneRequests.length, 0);
  assert.equal(f.hasVoicePicker(), false, "Voice choice is only changed in Settings");
  assert.doesNotMatch(f.text(), /Read latest completed reply/);
  await f.click("Start");
  const acquired = await f.acquire();
  await f.click("Finish turn");
  assert.ok(acquired.tracks.every((t) => t.stopped > 0));
  assert.equal(f.voiceSubmissions.length, 0);
  f.requests.at(-1).resolve(Response.json({ text: "Spoken input" }));
  await f.flush();
  assert.equal(f.voiceSubmissions[0].value, "Spoken input");
  assert.equal(f.submitted.length, 0, "Voice must not overwrite the composer draft");
  assert.match(f.text(), /reply and saved history/);
  await f.update({ isStreaming: true, latestAssistantText: "A partially streamed unrelated text" });
  assert.equal(
    f.voiceSubmissions[0].signal.aborted,
    false,
    "Own chat stream does not reset the Voice session",
  );
  assert.equal(
    f.requests.length,
    2,
    "Stream updates do not recheck capabilities or speak arbitrary latest text",
  );
  await f.click("Stop");
  assert.equal(f.voiceSubmissions[0].signal.aborted, true);
  f.unmount();
});

test("known unavailable Voice conversation never records, transcribes or submits chat", async () => {
  for (const value of [
    {
      ...configured,
      tts: false,
      conversation: false,
      voices: configured.voices.filter((voice) => !voice.available),
      defaultVoiceId: null,
    },
    { ...configured, conversation: false },
    { ...configured, conversation: undefined },
    { ...configured, voices: [], defaultVoiceId: null },
  ]) {
    const f = fixture({ mode: "voice" });
    await f.ready(value);
    assert.equal(
      f.nodes().find((node) => node.type === "DialogContent").props["data-voice-availability"],
      "unconfigured",
    );
    assert.match(f.text(), /Spoken replies are not available/);
    assert.match(f.text(), /Use Dictate/);
    assert.doesNotMatch(f.text(), /Microphone transcription is not configured/);
    assert.ok(!f.nodes().some((node) => node.type === "button" && text(node).trim() === "Start"));
    assert.equal(f.microphoneRequests.length, 0);
    assert.equal(f.preparations.length, 0);
    assert.equal(f.voiceSubmissions.length, 0);
    assert.equal(f.requests.length, 1, "Only the capability GET runs; no STT/chat/speech requests");
    f.unmount();
  }
});

test("Dictate still produces a composer draft when conversation speech is unavailable", async () => {
  const f = fixture();
  await f.ready({
    ...configured,
    tts: false,
    conversation: false,
    voices: configured.voices.filter((voice) => !voice.available),
    defaultVoiceId: null,
  });
  await f.recordToRequest();
  assert.equal(f.requests.at(-1).url, "/api/voice");
  assert.equal(f.requests.at(-1).init.body.get("action"), "stt");
  f.requests.at(-1).resolve(Response.json({ text: "Available dictation" }));
  await f.flush();
  assert.deepEqual(f.submitted, ["Available dictation"]);
  assert.equal(f.voiceSubmissions.length, 0);
  assert.equal(f.requests.filter((request) => request.url === "/api/speech").length, 0);
  f.unmount();
});

test("Voice speaks the exact saved receipt and begins the next turn only after actual audio ended", async () => {
  const f = fixture({ mode: "voice" });
  const { speech, sink } = await voiceReply(f);
  assert.deepEqual(JSON.parse(speech.init.body), {
    ownerId: "owner-a",
    chatId: "chat-a",
    messageId: "new-voice-assistant",
    contentSha256: "a".repeat(64),
    voiceId: "default",
  });
  assert.equal(speech.init.headers["X-Kova-Owner"], "owner-a");
  assert.equal(sink.ended, 1, "The whole byte stream reached the audio sink");
  assert.equal(f.microphoneRequests.length, 1, "Buffer completion does not reopen microphone");
  assert.equal(f.submitted.length, 0);
  sink.options.onEnded();
  await f.flush();
  assert.equal(
    f.microphoneRequests.length,
    2,
    "An actual ended event advances the explicit Voice session",
  );
  assert.ok(sink.disposed > 0);
  await f.click("Stop");
  const late = await f.acquire();
  assert.ok(late.tracks.every((t) => t.stopped > 0));
  assert.equal(f.recorders.length, 1);
  f.unmount();
});

test("external shared Stop rejects a synchronous stale sink-ended event before the idle microtask", async () => {
  const f = fixture({ mode: "voice" });
  const { sink } = await voiceReply(f);
  stopActiveSpeechPlayback();
  // A browser/device can queue ended during teardown. The shared manager must
  // reject it before the dialog's external-Stop idle microtask has run.
  sink.options.onEnded();
  await f.flush();
  assert.equal(
    f.microphoneRequests.length,
    1,
    "A stopped sink cannot start the next listening turn",
  );
  assert.ok(sink.disposed > 0);
  f.unmount();
});

for (const change of [
  "Stop",
  "Close",
  "logout",
  "chat",
  "pagehide",
  "principal-clear",
  "unmount",
]) {
  test(`Voice chat wait aborts and ignores late saved reply on ${change}`, async () => {
    const f = fixture({ mode: "voice" });
    const { submission } = await voiceTurn(f);
    if (change === "Stop" || change === "Close") await f.click(change);
    else if (change === "logout") await f.update({ userId: null });
    else if (change === "chat") await f.update({ contextKey: "another-chat" });
    else if (change === "unmount") f.unmount();
    else
      f.dispatch(
        change === "pagehide"
          ? { type: "pagehide" }
          : {
              type: principalStorage.PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
              detail: { principal: "user:owner-a" },
            },
      );
    await f.flush();
    assert.equal(submission.signal.aborted, true);
    submission.resolve(savedVoiceReply());
    await f.flush();
    assert.equal(f.requests.filter((r) => r.url === "/api/speech").length, 0);
    assert.equal(f.microphoneRequests.length, 1);
    assert.equal(f.submitted.length, 0);
    f.unmount();
  });
}

for (const change of [
  "Stop",
  "Close",
  "logout",
  "chat",
  "pagehide",
  "principal-clear",
  "unmount",
]) {
  test(`Voice playback releases audio and late ended cannot reopen mic on ${change}`, async () => {
    const f = fixture({ mode: "voice" });
    const { speech, sink } = await voiceReply(f);
    if (change === "Stop" || change === "Close") await f.click(change);
    else if (change === "logout") await f.update({ userId: null });
    else if (change === "chat") await f.update({ contextKey: "another-chat" });
    else if (change === "unmount") f.unmount();
    else
      f.dispatch(
        change === "pagehide"
          ? { type: "pagehide" }
          : {
              type: principalStorage.PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
              detail: { principal: "user:owner-a" },
            },
      );
    await f.flush();
    assert.equal(speech.init.signal.aborted, true);
    assert.ok(sink.disposed > 0);
    sink.options.onEnded();
    await f.flush();
    assert.equal(f.microphoneRequests.length, 1);
    f.unmount();
  });
}

test("iOS Voice lets an active reply finish while hidden without reopening the microphone", async () => {
  const nativeMessages = [];
  const f = fixture({ mode: "voice" }, { nativePlatform: "ios", nativeMessages });
  const { speech, sink } = await voiceReply(f);
  const lease = nativeMessages[0];
  assert.equal(lease.action, "voice-reply-begin");
  assert.match(lease.id, /^[a-f0-9-]{36}$/u);
  f.setVisibility("hidden");
  assert.equal(speech.init.signal.aborted, false);
  sink.options.onEnded();
  await f.flush();
  assert.equal(nativeMessages.at(-1).action, "voice-reply-end");
  assert.equal(nativeMessages.at(-1).id, lease.id);
  f.setVisibility("visible");
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1);
  f.unmount();
});

test("Android background lifecycle keeps a submitted reply and prevents microphone restart", async () => {
  const f = fixture({ mode: "voice" }, { nativePlatform: "android" });
  const { speech, sink } = await voiceReply(f);
  f.dispatch({ type: "kova-native-background" });
  assert.equal(speech.init.signal.aborted, false);
  sink.options.onEnded();
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1);
  f.unmount();
});

test("Android Voice continues while its foreground service runs and stops with its notification", async () => {
  const nativeMessages = [];
  const f = fixture({ mode: "voice" }, { nativePlatform: "android", nativeMessages });
  const { sink } = await voiceReply(f);
  const service = nativeMessages.find((message) => message.action === "android-voice-start");
  assert.ok(service);
  f.dispatch({ type: "kova-android-voice-service", detail: { id: service.id, running: true } });
  f.dispatch({ type: "kova-native-background" });
  f.setVisibility("hidden");
  sink.options.onEnded();
  await f.flush();
  assert.equal(f.microphoneRequests.length, 2);
  const stream = f.trackStream();
  f.microphoneRequests[1].resolve(stream);
  await f.flush();
  f.dispatch({ type: "kova-android-voice-service", detail: { id: service.id, running: false } });
  await f.flush();
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.equal(f.voiceSubmissions.length, 1);
  f.unmount();
});

test("native Voice stops active microphone capture when hidden", async () => {
  const f = fixture({ mode: "voice" }, { nativePlatform: "ios" });
  await f.ready();
  await f.click("Start");
  const stream = f.trackStream();
  f.microphoneRequests[0].resolve(stream);
  await f.flush();
  f.setVisibility("hidden");
  await f.flush();
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.equal(f.voiceSubmissions.length, 0);
  f.unmount();
});

test("native audio interruption releases the microphone without submitting a turn", async () => {
  const f = fixture({ mode: "voice" }, { nativePlatform: "android" });
  await f.ready();
  await f.click("Start");
  const stream = f.trackStream();
  f.microphoneRequests[0].resolve(stream);
  await f.flush();
  f.dispatch({ type: "kova-native-audio-interruption" });
  await f.flush();
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.match(f.text(), /Audio was interrupted/);
  assert.equal(f.voiceSubmissions.length, 0);
});

test("mobile Voice mutes capture, resumes it explicitly, and handles a disconnected input", async () => {
  const f = fixture({ mode: "voice" });
  await f.ready();
  await f.click("Start");
  const stream = await f.acquire();
  const recorder = f.recorders.at(-1);
  await f.click("Mute microphone");
  assert.equal(recorder.state, "paused");
  assert.ok(stream.tracks.every((track) => !track.enabled));
  assert.equal(f.control("Unmute microphone")["aria-pressed"], true);
  assert.match(f.text(), /Microphone muted/);

  await f.click("Unmute microphone");
  assert.equal(recorder.state, "recording");
  assert.ok(stream.tracks.every((track) => track.enabled));
  stream.tracks[0].dispatchEvent(new Event("ended"));
  await f.flush();
  assert.ok(stream.tracks.every((track) => track.stopped));
  assert.match(f.text(), /The microphone disconnected/);
  assert.equal(f.voiceSubmissions.length, 0);
  assert.equal(f.requests.length, 1, "An interrupted capture never starts transcription");
  f.unmount();
});

test("Voice Stop cancels pending microphone and transcription without late submission", async () => {
  const pending = fixture({ mode: "voice" });
  await pending.ready();
  await pending.click("Start");
  await pending.click("Stop");
  const late = await pending.acquire();
  assert.ok(late.tracks.every((t) => t.stopped > 0));
  assert.equal(pending.recorders.length, 0);
  pending.unmount();
  const f = fixture({ mode: "voice" });
  await f.ready();
  await f.click("Start");
  await f.acquire();
  await f.click("Finish turn");
  const stt = f.requests.at(-1);
  await f.click("Stop");
  assert.equal(stt.init.signal.aborted, true);
  stt.resolve(Response.json({ text: "Late cancelled transcript" }));
  await f.flush();
  assert.equal(f.voiceSubmissions.length, 0);
  f.unmount();
});

test("Voice refuses missing callback, wrong owner, malformed receipt, oversize reply and failed history without automatic retries", async () => {
  const absent = fixture({ mode: "voice", onVoiceSubmit: undefined });
  await absent.ready();
  assert.equal(absent.control("Start").disabled, true);
  absent.control("Start").onClick();
  await absent.flush();
  assert.equal(absent.microphoneRequests.length, 0);
  absent.unmount();
  for (const invalid of [
    { ownerId: "another-owner" },
    { contentSha256: "bad" },
    { messageId: "" },
    { content: "x".repeat(4001) },
    null,
  ]) {
    const f = fixture({ mode: "voice" });
    const { submission } = await voiceTurn(f);
    if (invalid === null) submission.reject(Error("secret provider output"));
    else submission.resolve(savedVoiceReply(invalid));
    await f.flush();
    assert.equal(f.requests.filter((r) => r.url === "/api/speech").length, 0);
    assert.match(f.text(), /could not be completed and saved|too long to speak/);
    assert.doesNotMatch(f.text(), /secret provider output/);
    assert.equal(f.microphoneRequests.length, 1);
    f.unmount();
  }
});

test("Voice speech failure is visible and neither error nor external playback Stop starts another turn", async () => {
  const failed = fixture({ mode: "voice" });
  const { submission } = await voiceTurn(failed);
  submission.resolve(savedVoiceReply());
  await failed.flush();
  failed.requests
    .at(-1)
    .resolve(Response.json({ error: "private upstream detail" }, { status: 503 }));
  await failed.flush();
  assert.match(failed.text(), /Read aloud is not configured/);
  assert.doesNotMatch(failed.text(), /private upstream detail/);
  assert.equal(failed.microphoneRequests.length, 1);
  failed.unmount();
  const f = fixture({ mode: "voice" });
  await voiceReply(f);
  const outside = createSpeechPlayback({
    fetchImpl: async () => new Response(null, { status: 503 }),
    createSink: () => ({ dispose() {} }),
    onState() {},
  });
  await outside.start({
    ownerId: "other",
    chatId: "other",
    messageId: "other",
    contentSha256: "b".repeat(64),
  });
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1);
  assert.equal(f.nodes().find((n) => n.type === "DialogContent").props["data-voice-phase"], "idle");
  outside.stop();
  f.unmount();
});

test("Voice chat deadline aborts a stalled callback and ignores a late receipt", async () => {
  const f = fixture({ mode: "voice" });
  const { submission } = await voiceTurn(f);
  await f.timer(120_000);
  assert.equal(submission.signal.aborted, true);
  assert.match(f.text(), /voice turn timed out/);
  submission.resolve(savedVoiceReply());
  await f.flush();
  assert.equal(f.requests.filter((r) => r.url === "/api/speech").length, 0);
  f.unmount();
});

test("principal clear and pagehide release Dictate capture and abort pending preparation", async () => {
  for (const event of [
    { type: "pagehide" },
    {
      type: principalStorage.PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
      detail: { principal: "user:owner-a" },
    },
  ]) {
    const f = fixture({}, { holdPreparation: true });
    await f.ready();
    const acquired = await f.recordToRequest();
    const conversion = f.preparations[0];
    f.dispatch(event);
    await f.flush();
    assert.equal(conversion.signal.aborted, true);
    assert.ok(acquired.tracks.every((t) => t.stopped > 0));
    conversion.resolve(new Blob(["late"], { type: "audio/wav" }));
    await f.flush();
    assert.equal(f.requests.length, 1);
    assert.equal(f.submitted.length, 0);
    f.unmount();
  }
});

test("pagehide and principal clear immediately release live Dictate/Voice microphone and close the dialog", async () => {
  for (const mode of ["dictate", "voice"]) {
    for (const event of [
      { type: "pagehide" },
      {
        type: principalStorage.PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
        detail: { principal: "user:owner-a" },
      },
    ]) {
      const f = fixture({ mode });
      await f.ready();
      await f.click(mode === "voice" ? "Start" : "Start recording");
      const acquired = await f.acquire();
      f.dispatch(event);
      await f.flush();
      assert.ok(acquired.tracks.every((t) => t.stopped > 0));
      assert.equal(f.recorders[0].state, "inactive");
      assert.equal(f.requests.length, 1, "Cancelled live recording cannot transcribe");
      assert.deepEqual(f.closed, [false]);
      assert.equal(f.timers.size, 0);
      f.unmount();
    }
  }
});

test("a separate chat stream interrupts Voice recording instead of reusing the microphone session", async () => {
  const f = fixture({ mode: "voice" });
  await f.ready();
  await f.click("Start");
  const acquired = await f.acquire();
  await f.update({ isStreaming: true });
  assert.ok(acquired.tracks.every((t) => t.stopped > 0));
  assert.equal(f.recorders[0].state, "inactive");
  assert.equal(f.requests.length, 1);
  assert.equal(f.voiceSubmissions.length, 0);
  f.unmount();
});

// Exercise the actual response toolbar's onState callback through the shared
// manager. Only the browser audio sink/network is controlled by this harness.
async function playingResponseSpeech(events) {
  const hooks = createHookHarness();
  const calls = [];
  const requested = deferred();
  const playing = deferred();
  const ready = async (promise, stage) => {
    let timer;
    try {
      await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Response speech never reached ${stage}`)),
            5000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const props = {
    ownerId: "owner-a",
    chatId: "chat-a",
    messageId: "prior-assistant",
    content: "A prior completed reply.",
  };
  const { ResponseSpeechButton } = loadUiModule(
    "src/components/ResponseSpeechButton.tsx",
    {
      react: hooks.react,
      "lucide-react": {},
      "@/lib/principal-browser-storage.mjs": principalStorage,
      "@/lib/auth-fetch": {
        authFetch: (url, init) => {
          const pending = deferred();
          calls.push({ url, init, ...pending });
          requested.resolve();
          return pending.promise;
        },
      },
      "@/lib/speech-playback.mjs": {
        createSpeechPlayback: (options) =>
          createSpeechPlayback({
            ...options,
            createSink: (callbacks) => ({
              async write() {
                callbacks.onPlaying();
                playing.resolve();
              },
              async end() {},
              dispose() {
                events.push("speech-disposed");
              },
            }),
          }),
      },
    },
    {
      window: { addEventListener() {}, removeEventListener() {} },
      crypto: webcrypto,
      TextEncoder,
      Uint8Array,
    },
  );
  const render = () => hooks.render(ResponseSpeechButton, props);
  let tree = render();
  elements(tree, (n) => n.type === "button")[0].props.onClick();
  // SHA-256 runs on the host worker pool; event-loop turns are not a deadline
  // under the full concurrent CI suite. Await the actual transport transition.
  await ready(requested.promise, "the authenticated speech request");
  assert.equal(calls.length, 1);
  calls[0].resolve(
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
  );
  await ready(playing.promise, "audio playback");
  tree = render();
  assert.equal(
    elements(tree, (n) => n.type === "button")[0].props["aria-label"],
    "Stop reading aloud",
  );
  return { calls, render, unmount: () => hooks.unmount() };
}

for (const mode of ["dictate", "voice"]) {
  test(`${mode} explicit Start stops prior response Read aloud before microphone capture and resets its real toolbar state`, async () => {
    const events = [];
    const response = await playingResponseSpeech(events);
    const f = fixture({ mode }, { onMicrophoneRequest: () => events.push("microphone-requested") });
    try {
      await f.ready();
      await f.click(mode === "voice" ? "Start" : "Start recording");
      assert.equal(response.calls[0].init.signal.aborted, true);
      assert.ok(events.indexOf("speech-disposed") >= 0);
      assert.ok(events.indexOf("speech-disposed") < events.indexOf("microphone-requested"));
      const button = elements(response.render(), (n) => n.type === "button")[0];
      assert.equal(button.props["aria-label"], "Read aloud");
      assert.equal(button.props["aria-pressed"], false);
      assert.equal(response.calls.length, 1, "Starting capture never posts another speech request");
      assert.equal(f.requests.length, 1, "Only the existing voice capability GET has run");
    } finally {
      f.unmount();
      response.unmount();
    }
  });
}

test("inline dictation starts once after the explicit open, adds reviewed text only, and closes safely", async () => {
  const f = fixture({ inlineDictation: true });
  assert.equal(f.microphoneRequests.length, 0, "capability check precedes microphone request");
  await f.ready();
  assert.equal(f.microphoneRequests.length, 1);
  await f.flush();
  assert.equal(f.microphoneRequests.length, 1, "rerenders do not request the microphone again");
  const stream = await f.acquire();
  assert.ok(f.nodes().some((node) => node.props.id === "kova-inline-dictation"));
  await f.click("Stop and transcribe");
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  f.requests.at(-1).resolve(Response.json({ text: "A dictated message." }));
  await f.flush();
  assert.deepEqual(f.submitted, ["A dictated message."]);
  assert.equal(f.voiceSubmissions.length, 0, "Dictation must not send chat automatically");
  assert.deepEqual(f.closed, [false]);
  assert.equal(f.voiceSubmissions.length, 0);
  f.unmount();
});

test("canceling inline dictation rejects late microphone access and stops all acquired tracks", async () => {
  const f = fixture({ inlineDictation: true });
  await f.ready();
  const cancel = f.nodes().find((node) => node.props["aria-label"] === "Cancel dictation");
  cancel.props.onClick();
  await f.flush();
  const late = await f.acquire();
  assert.ok(late.tracks.every((track) => track.stopped > 0));
  assert.equal(f.recorders.length, 0);
  assert.equal(f.requests.length, 1, "cancelled capture cannot upload audio");
  assert.deepEqual(f.closed, [false]);
  f.unmount();
});

test("a slow long task can play an acknowledgment and signed reply while its own chat stream is active", async () => {
  let fireAck;
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    {
      async listenForVoiceTurn({ onListening }) {
        onListening();
        return "Write me a detailed study plan for my history quiz on the American Revolution.";
      },
      streamingPlayback: (opts) =>
        createStreamingVoicePlayback({
          ...opts,
          ackCache: {
            async get() {
              return { bytes: new Uint8Array([1, 2, 3]), durationMs: 200 };
            },
          },
          setTimer(fn) {
            fireAck = fn;
            return 1;
          },
          clearTimer() {},
        }),
    },
  );
  try {
    await f.ready({ ...configured, realtime: true });
    assert.equal(f.voiceSubmissions.length, 1);
    const submission = f.voiceSubmissions[0];
    assert.equal(submission.realtime, true);
    assert.equal(
      submission.value,
      "Write me a detailed study plan for my history quiz on the American Revolution.",
    );
    await f.update({ isStreaming: true });
    fireAck();
    await f.flush();
    const sink = f.playbackSinks[0];
    assert.equal(sink.writes.length, 1, "slow long tasks may receive feedback");
    assert.equal(submission.signal.aborted, false);
    submission.events.onStream({
      kind: "voice_segment",
      chatId: "chat-a",
      messageId: "new-voice-assistant",
      index: 0,
      text: "Here is a five day plan.",
      receipt: "a".repeat(20) + "." + "b".repeat(43),
    });
    const speech = await waitForRequest(f, 2);
    assert.equal(speech.url, "/api/speech");
    assert.equal(JSON.parse(speech.init.body).mode, "live-segment");
    speech.resolve(
      new Response(new Uint8Array([4, 5, 6]), { headers: { "content-type": "audio/mpeg" } }),
    );
    await f.flush();
    assert.equal(sink.writes.length, 2, "substantive speech starts before chat completes");
    submission.resolve(savedVoiceReply({ content: "Here is a five day plan." }));
    await f.flush();
    assert.equal(sink.ended, 1, "speaking does not invalidate the owned chat request");
    assert.equal(submission.signal.aborted, false);
    assert.equal(f.requests.length, 2, "no duplicate whole-reply synthesis");
    await f.update({ isStreaming: false });
  } finally {
    f.unmount();
  }
});

test("a greeting gets the answer itself with no waiting clip", async () => {
  let fireAck;
  const progress = [];
  const f = fixture(
    { mode: "voice", autoStartVoice: true, onVoicePlaybackProgress: (v) => progress.push(v) },
    {
      async listenForVoiceTurn({ onListening }) {
        onListening();
        return "Hello?";
      },
      streamingPlayback: (opts) =>
        createStreamingVoicePlayback({
          ...opts,
          ackCache: {
            async get() {
              return { bytes: new Uint8Array([1, 2, 3]), durationMs: 200 };
            },
          },
          setTimer(fn) {
            fireAck = fn;
            return 1;
          },
          clearTimer() {},
        }),
    },
  );
  try {
    await f.ready({ ...configured, realtime: true });
    const submission = f.voiceSubmissions[0];
    await f.update({ isStreaming: true });
    fireAck?.();
    await f.flush();
    assert.equal(f.playbackSinks[0]?.writes.length ?? 0, 0, "no filler before a simple answer");
    submission.events.onStream({
      kind: "voice_segment",
      chatId: "chat-a",
      messageId: "new-voice-assistant",
      index: 0,
      text: "Hi, how can I help you today?",
      receipt: "a".repeat(20) + "." + "b".repeat(43),
    });
    const speech = await waitForRequest(f, 2);
    assert.equal(JSON.parse(speech.init.body).mode, "live-segment");
    speech.resolve(
      new Response(new Uint8Array([4, 5, 6]), { headers: { "content-type": "audio/mpeg" } }),
    );
    await f.flush();
    assert.equal(f.playbackSinks[0].writes.length, 1, "the first sound is the answer");
    const { onProgress } = f.playbackSinks[0].options;
    const before = progress.length;
    for (const elapsed of [0, 0.01, 0.05, 0.1, 0.3, 0.31, 0.5]) onProgress(elapsed, 2.8);
    assert.deepEqual(
      progress.slice(before).map((fraction) => Math.ceil(fraction * 7)),
      [1, 2],
      "only a new visible word should rerender the transcript",
    );
    submission.resolve(savedVoiceReply({ content: "Hi, how can I help you today?" }));
    await f.flush();
    await f.update({ isStreaming: false });
  } finally {
    f.unmount();
  }
});

test("speaking over a live reply cancels its chat and audio, then reuses the microphone", async () => {
  const listening = [];
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    {
      async listenForVoiceTurn(options) {
        listening.push(options);
        options.onListening();
        if (listening.length === 1) return "Hello";
        return new Promise((resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(options.signal.reason), {
            once: true,
          });
        });
      },
      streamingPlayback: createStreamingVoicePlayback,
    },
  );
  try {
    await f.ready({ ...configured, realtime: true });
    const turn = f.voiceSubmissions[0];
    await f.update({ isStreaming: true });
    turn.events.onStream({
      kind: "voice_segment",
      chatId: "chat-a",
      messageId: "new-voice-assistant",
      index: 0,
      text: "Here is the answer.",
      receipt: "a".repeat(20) + "." + "b".repeat(43),
    });
    const speech = await waitForRequest(f, 2);
    speech.resolve(
      new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
    );
    await f.flush();
    const microphone = await f.acquire();
    const start = Date.now();
    await f.bargeInAt(0.4, start + 500);
    await f.bargeInAt(0.4, start + 800);
    assert.equal(turn.signal.aborted, true);
    assert.equal(speech.init.signal.aborted, true);
    assert.ok(f.playbackSinks[0].disposed > 0);
    assert.equal(listening.length, 1, "wait for the cancelled chat state to settle");
    turn.resolve(savedVoiceReply());
    await f.update({ isStreaming: false });
    assert.equal(listening.length, 2);
    assert.equal(listening[1].stream, microphone);
    assert.equal(f.microphoneRequests.length, 1, "no second microphone permission request");
    assert.equal(f.requests.length, 2, "old reply cannot restart synthesis");
  } finally {
    f.unmount();
  }
});

test("talking over Kova still works when the browser starts the level monitor suspended", async () => {
  const listening = [];
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    {
      async listenForVoiceTurn(options) {
        listening.push(options);
        options.onListening();
        if (listening.length === 1) return "Hello";
        return new Promise((resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(options.signal.reason), {
            once: true,
          });
        });
      },
      streamingPlayback: createStreamingVoicePlayback,
      audioStartsSuspended: true,
    },
  );
  try {
    await f.ready({ ...configured, realtime: true });
    const turn = f.voiceSubmissions[0];
    await f.update({ isStreaming: true });
    turn.events.onStream({
      kind: "voice_segment",
      chatId: "chat-a",
      messageId: "new-voice-assistant",
      index: 0,
      text: "Here is the answer.",
      receipt: "a".repeat(20) + "." + "b".repeat(43),
    });
    const speech = await waitForRequest(f, 2);
    speech.resolve(
      new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
    );
    await f.flush();
    const microphone = await f.acquire();
    const start = Date.now();
    await f.bargeInAt(0.4, start + 500);
    await f.bargeInAt(0.4, start + 800);
    assert.equal(turn.signal.aborted, false, "nothing is read while the monitor is suspended");
    assert.ok(f.audioContexts.at(-1).resumes >= 2, "the monitor keeps asking to start");
    await f.bargeInAt(0.4, start + 900);
    await f.bargeInAt(0.4, start + 1200);
    assert.equal(turn.signal.aborted, true);
    assert.equal(speech.init.signal.aborted, true);
    assert.ok(f.playbackSinks[0].disposed > 0);
    assert.equal(listening.length, 1, "wait for the cancelled chat state to settle");
    turn.resolve(savedVoiceReply());
    await f.update({ isStreaming: false });
    assert.equal(listening.length, 2);
    assert.equal(listening[1].stream, microphone);
    assert.equal(f.microphoneRequests.length, 1, "no second microphone permission request");
    assert.equal(f.requests.length, 2, "old reply cannot restart synthesis");
  } finally {
    f.unmount();
  }
});

test("recorded Safari Voice uses gesture-unlocked Web Audio for the saved reply", async () => {
  const f = fixture({ mode: "voice" }, { webAudioOutput: true });
  const { speech, sink, submission } = await voiceReply(f);
  assert.equal(submission.realtime, false);
  assert.equal(sink.webAudio, true);
  assert.equal(sink.writes.length, 1);
  assert.equal(JSON.parse(speech.init.body).messageId, "new-voice-assistant");
  assert.equal(f.microphoneRequests.length, 1, "bytes alone cannot resume listening");
  sink.options.onEnded();
  await f.flush();
  assert.equal(f.microphoneRequests.length, 2, "natural audio end resumes the voice session");
  f.unmount();
});

for (const failureAfterReply of [false, true]) {
  test(`signed voice fallback after reply completion: ${failureAfterReply}`, async () => {
    const f = fixture(
      { mode: "voice", autoStartVoice: true },
      {
        async listenForVoiceTurn({ onListening }) {
          onListening();
          return "What is the answer?";
        },
        streamingPlayback: createStreamingVoicePlayback,
      },
    );
    try {
      await f.ready({ ...configured, realtime: true });
      const turn = f.voiceSubmissions[0];
      turn.events.onStream({
        kind: "voice_segment",
        chatId: "chat-a",
        messageId: "new-voice-assistant",
        index: 0,
        text: "Here is the answer.",
        receipt: "a".repeat(20) + "." + "b".repeat(43),
      });
      const failed = await waitForRequest(f, 2);
      if (failureAfterReply) {
        turn.resolve(savedVoiceReply());
        await f.flush();
      }
      failed.resolve(new Response(null, { status: 502 }));
      await f.flush();
      assert.equal(turn.signal.aborted, false, "do not cancel the valid chat");
      if (!failureAfterReply) turn.resolve(savedVoiceReply());
      const fallback = await waitForRequest(f, 3);
      assert.equal(fallback.url, "/api/speech");
      assert.equal(JSON.parse(fallback.init.body).mode, "live-reply");
      assert.equal(JSON.parse(fallback.init.body).messageId, "new-voice-assistant");
      fallback.resolve(
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
      );
      await f.flush();
      assert.equal(f.playbackSinks.at(-1).writes.length, 1);
      assert.equal(f.requests.length, 3, "only one fallback");
    } finally {
      f.unmount();
    }
  });
}

test("inline Voice releases the mic and retries a failed upload only on request", async () => {
  const f = fixture({ mode: "voice", autoStartVoice: true });
  await f.ready();
  const stream = await f.acquire();
  await f.click("Finish turn");
  f.requests.at(-1).resolve(Response.json({ error: "voice_stt_connection" }, { status: 502 }));
  await f.flush();
  assert.match(f.text(), /Retry your recording/);
  assert.ok(stream.tracks.every((track) => track.stopped > 0));
  assert.equal(f.requests.length, 2);
  await f.click("Retry transcription");
  assert.equal(f.requests.length, 3);
  assert.equal(f.microphoneRequests.length, 1);
  f.requests.at(-1).resolve(Response.json({ text: "Recovered speech" }));
  await f.flush();
  assert.equal(f.voiceSubmissions.length, 1);
  f.unmount();
});

for (const reason of [
  "voice_history_unavailable_before_send",
  "voice_history_not_saved",
  "voice_history_not_synced",
  "voice_history_unavailable",
]) {
  test("inline history failure retries only confirmed unsent speech: " + reason, async () => {
    const f = fixture({ mode: "voice", autoStartVoice: true });
    await f.ready();
    await f.acquire();
    await f.click("Finish turn");
    f.requests.at(-1).resolve(Response.json({ text: "Keep these words" }));
    await f.flush();
    f.voiceSubmissions[0].events.onHistoryWait(true);
    await f.flush();
    const status = f.nodes().find((node) => node.props?.role === "status");
    assert.match(text(status), /Waiting for chat history before sending/);
    assert.equal(status.props.className, "sr-only");
    assert.equal(status.props["aria-live"], "polite");
    f.voiceSubmissions[0].reject(new Error(reason));
    await f.flush();
    assert.equal(f.voiceSubmissions.length, 1);
    if (reason.endsWith("_before_send")) {
      assert.match(f.text(), /hasn’t been sent/);
      assert.equal(
        f.nodes().find((node) => node.props?.role === "status").props.className,
        undefined,
      );
      await f.click("Retry sending");
      assert.equal(f.voiceSubmissions.length, 2);
      assert.equal(f.voiceSubmissions[1].value, "Keep these words");
      assert.equal(f.microphoneRequests.length, 1);
      assert.equal(f.requests.length, 2);
    } else assert.doesNotMatch(f.text(), /Retry sending/);
    f.unmount();
  });
}

test("auto-start prepares the processor during authorization and discards it when unavailable or closed", async () => {
  for (const cancel of [true, false]) {
    let prepared = 0;
    let disposed = 0;
    const f = fixture(
      { mode: "voice", autoStartVoice: true },
      {
        prepareVoiceCapture() {
          prepared++;
          return {
            dispose() {
              disposed++;
            },
          };
        },
        listenForVoiceTurn: () => assert.fail("unavailable Voice must not start"),
      },
    );
    assert.equal(prepared, 1);
    assert.equal(f.microphoneRequests.length, 0);
    if (cancel) await f.update({ open: false });
    await f.ready({ ...configured, conversation: false });
    assert.equal(disposed, 1);
    assert.equal(f.requests.length, 1);
    assert.equal(f.microphoneRequests.length, 0);
    f.unmount();
    assert.equal(disposed, 1);
  }
});

test("a recovered first question uses the original WAV once without a new microphone request", async () => {
  const prepared = { dispose() {} };
  const original = voicePcm.packVoicePcm([new Int16Array(3200).fill(8100).buffer]);
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    {
      prepareVoiceCapture: () => prepared,
      streamingPlayback: createStreamingVoicePlayback,
      async listenForVoiceTurn(options) {
        assert.equal(options.prepared, prepared);
        await assert.rejects(options.getToken());
        assert.ok(options.onRecordedFallback());
        return new Blob([original], { type: "audio/wav" });
      },
    },
  );
  await f.ready({ ...configured, realtime: true });
  const token = await waitForRequest(f, 2);
  token.resolve(new Response(null, { status: 502 }));
  const upload = await waitForRequest(f, 3);
  assert.equal(upload.init.body.get("action"), "stt");
  assert.deepEqual(new Uint8Array(await upload.init.body.get("audio").arrayBuffer()), original);
  assert.equal(f.microphoneRequests.length, 0);
  assert.equal(f.recorders.length, 0);
  upload.resolve(Response.json({ text: "My first question" }));
  await f.flush();
  assert.equal(f.voiceSubmissions.length, 1);
  const submission = f.voiceSubmissions[0];
  assert.equal(submission.value, "My first question");
  assert.equal(submission.realtime, true);
  submission.events.onStream({
    kind: "voice_segment",
    chatId: "chat-a",
    messageId: "new-voice-assistant",
    index: 0,
    text: "Here is the answer.",
    receipt: "a".repeat(20) + "." + "b".repeat(43),
  });
  const speech = await waitForRequest(f, 4);
  assert.equal(speech.url, "/api/speech");
  assert.equal(JSON.parse(speech.init.body).mode, "live-segment");
  speech.resolve(
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
  );
  await f.flush();
  assert.equal(
    f.playbackSinks[0].writes.length,
    1,
    "no wait for the full answer after STT recovery",
  );
  submission.resolve(savedVoiceReply({ content: "Here is the answer." }));
  await f.flush();
  assert.equal(f.requests.length, 4);
  f.unmount();
});

test("a rate limit on the first token forbids both recorded recovery paths", async () => {
  let allowed;
  const f = fixture(
    { mode: "voice", autoStartVoice: true },
    {
      async listenForVoiceTurn(options) {
        try {
          await options.getToken();
        } catch (error) {
          allowed = options.onRecordedFallback();
          throw error;
        }
      },
    },
  );
  await f.ready({ ...configured, realtime: true });
  const token = await waitForRequest(f, 2);
  token.resolve(Response.json({ error: "voice_provider_rate_limited" }, { status: 429 }));
  await f.flush();
  assert.equal(allowed, false);
  assert.equal(f.requests.length, 2);
  assert.equal(f.recorders.length, 0);
  assert.equal(f.microphoneRequests.length, 0);
  f.unmount();
});
