import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const source = readFileSync("ios-native/Sources/KovaGPTApp.swift", "utf8");
const script = source.match(/private static let voiceObserver = """([\s\S]*?)"""/u)[1];

function fixture({ origin = "https://kovagpt.com", subframe = false } = {}) {
  const sent = [];
  let observed;
  let pagehide;
  let phase = null;
  let failed = false;
  const window = {
    webkit: {
      messageHandlers: {
        kovaVoiceActivity: { postMessage: (value) => sent.push(JSON.parse(JSON.stringify(value))) },
      },
    },
    addEventListener(name, callback) {
      if (name === "pagehide") pagehide = callback;
    },
  };
  window.top = subframe ? {} : window;
  const document = {
    documentElement: {},
    querySelector(selector) {
      assert.equal(selector, '#kova-inline-voice, .kova-voice-dialog[data-voice-mode="voice"]');
      return phase === null
        ? null
        : {
            getClientRects: () => [1],
            // The page's inline voice panel publishes only data-phase.
            getAttribute: (name) =>
              name === "data-voice-error" ? String(failed) : name === "data-phase" ? phase : null,
          };
    },
  };
  class MutationObserver {
    constructor(callback) {
      observed = callback;
    }
    observe() {}
  }
  vm.runInNewContext(script, { window, document, MutationObserver, location: { origin } });
  return {
    sent,
    phase(value) {
      phase = value;
      observed();
    },
    error(value) {
      failed = value;
      observed();
    },
    hide() {
      pagehide();
    },
  };
}

test("native voice activity observes real DOM phases with no audio/transcript collection", () => {
  const f = fixture();
  assert.deepEqual(f.sent, [{ phase: "inactive" }]);
  f.phase("recording");
  f.phase("recording");
  f.phase("transcribing");
  f.phase("speaking");
  f.phase(null);
  assert.deepEqual(f.sent, [
    { phase: "inactive" },
    { phase: "recording" },
    { phase: "transcribing" },
    { phase: "speaking" },
    { phase: "inactive" },
  ]);
  f.hide();
  assert.deepEqual(f.sent.at(-1), { phase: "inactive" });
});
test("voice activity cannot publish from a subframe or another website", () => {
  assert.deepEqual(fixture({ subframe: true }).sent, []);
  assert.deepEqual(fixture({ origin: "https://kovagpt.com.attacker.invalid" }).sent, []);
  assert.deepEqual(fixture({ origin: "http://kovagpt.com" }).sent, []);
});

test("a real Voice error ends native activity metadata instead of displaying a ready microphone", () => {
  const f = fixture();
  f.phase("recording");
  f.error(true);
  assert.deepEqual(f.sent.at(-1), { phase: "inactive" });
});

test("both native apps block account switching while the current voice panels are open", () => {
  const composer = readFileSync("src/components/ComposerVoiceDialog.tsx", "utf8");
  assert.match(composer, /id="kova-inline-voice"[^>]*data-phase=\{phase\}/u);
  const android = readFileSync(
    "android-native/app/src/main/java/com/kovagpt/mobile/MainActivity.java",
    "utf8",
  );
  for (const app of [source, android])
    assert.match(app, /'\.kova-voice-dialog, #kova-inline-voice, #kova-inline-dictation'/u);
});
