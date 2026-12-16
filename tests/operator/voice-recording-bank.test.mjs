import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { VOICE_RECORDING_PLAN as ACK_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";
import { VOICE_IDS_BY_PLAN } from "../../src/lib/voice/catalog.server.mjs";
import { verifyRecordingBank } from "../../scripts/voice/verify-recording-bank.mjs";

// This operator regression needs real ffmpeg. Synthetic tones live only in a
// temporary fixture directory; they are never published as provider recordings.
const script = fileURLToPath(new URL("../../scripts/generate-voice-acks.mjs", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";

function titleTag(title) {
  const text = Buffer.from("\0" + title, "ascii");
  const frame = Buffer.alloc(10);
  frame.write("TIT2");
  frame.writeUInt32BE(text.length, 4);
  const size = frame.length + text.length;
  return Buffer.concat([
    Buffer.from([
      73,
      68,
      51,
      3,
      0,
      0,
      (size >>> 21) & 127,
      (size >>> 14) & 127,
      (size >>> 7) & 127,
      size & 127,
    ]),
    frame,
    text,
  ]);
}

test("complete short MP3 banks generate, reuse and verify each reviewed voice model", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-ack-fixture-"));
  try {
    const tone = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=0.18",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        "-ar",
        "44100",
        "-write_xing",
        "0",
        "-id3v2_version",
        "0",
        "-f",
        "mp3",
        "pipe:1",
      ],
      { timeout: 10000, maxBuffer: 256 * 1024 },
    );
    const pcm = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-xerror",
        "-f",
        "mp3",
        "-i",
        "pipe:0",
        "-f",
        "s16le",
        "-ac",
        "1",
        "-ar",
        "16000",
        "pipe:1",
      ],
      { input: tone, timeout: 10000, maxBuffer: 256 * 1024 },
    );
    const durationMs = Math.round(pcm.byteLength / 32);
    assert.ok(durationMs >= 200 && durationMs <= 250);
    const catalog = VOICE_IDS_BY_PLAN.plus.map((id) => ({
      id,
      label: id,
      providerVoiceId: "fixture-never-live-" + id,
      allowedPlans: ["free", "plus", "pro"],
    }));
    const root = join(directory, "public", "voice-acks");
    const manifest = {};
    const overrides = JSON.stringify({ jessica: "eleven_multilingual_v2" });
    for (const voice of catalog) {
      const bank = {};
      await mkdir(join(root, voice.id), { recursive: true });
      for (const entry of ACK_RECORDING_PLAN) {
        const bytes = Buffer.concat([titleTag(voice.id + "/" + entry.id), tone]);
        assert.ok(bytes.byteLength < 4000);
        bank[entry.id] = {
          bytes: bytes.byteLength,
          durationMs,
          provider: "elevenlabs",
          modelId:
            voice.id === "jessica" && !entry.id.startsWith("starter-")
              ? "eleven_multilingual_v2"
              : "eleven_flash_v2_5",
          voiceFingerprint: hash(voice.providerVoiceId),
          text: entry.text,
          sha256: hash(bytes),
        };
        await writeFile(join(root, voice.id, entry.id + ".mp3"), bytes);
      }
      manifest[voice.id] = bank;
      await writeFile(
        join(root, voice.id, "manifest.json"),
        json({ voiceId: voice.id, clips: bank }),
      );
    }
    await writeFile(join(root, "manifest.json"), json(manifest));
    const noNetwork = join(directory, "no-network.mjs");
    await writeFile(
      noNetwork,
      'globalThis.fetch = () => { throw new Error("Unexpected provider request"); };\n',
    );
    const fixtureAudio = join(directory, "fixture-audio.mp3");
    const fixtureRequest = join(directory, "fixture-request.json");
    const run = (args, { preload = noNetwork, modelOverrides = "{}", key = "" } = {}) =>
      spawnSync(process.execPath, ["--import", preload, script, ...args], {
        cwd: directory,
        encoding: "utf8",
        timeout: 60000,
        env: {
          ...process.env,
          ELEVENLABS_API_KEY: key,
          KOVA_VOICE_CATALOG: JSON.stringify(catalog),
          KOVA_VOICE_DEFAULT_ID: "jessica",
          KOVA_ACK_TTS_MODEL: "eleven_flash_v2_5",
          KOVA_STARTER_TTS_MODEL: "eleven_flash_v2_5",
          KOVA_ACK_MODEL_OVERRIDES: modelOverrides,
          KOVA_ACK_GENERATION_MAX_CHARACTERS: String(ACK_RECORDING_PLAN[0].text.length),
          KOVA_ACK_TEST_AUDIO: fixtureAudio,
          KOVA_ACK_TEST_REQUEST: fixtureRequest,
        },
      });
    const wrongModel = run(["--voice=jessica", "--verify"]);
    assert.notEqual(wrongModel.status, 0);
    assert.match(wrongModel.stderr, /Recording bank is incomplete/);
    const reused = run(["--voice=jessica"], { modelOverrides: overrides });
    assert.equal(reused.status, 0, reused.stderr);
    const reuseReport = JSON.parse(reused.stdout);
    assert.equal(reuseReport.reusableClips, 150);
    assert.equal(reuseReport.verifiedClips, 0);
    assert.equal(reuseReport.characters, 0);
    assert.deepEqual(reuseReport.charactersByModel, {
      eleven_multilingual_v2: 0,
      eleven_flash_v2_5: 0,
    });

    const generatedPath = join(root, "jessica", "check.mp3");
    await writeFile(fixtureAudio, await readFile(generatedPath));
    await rm(generatedPath);
    const mockProvider = join(directory, "mock-provider.mjs");
    await writeFile(
      mockProvider,
      `
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
globalThis.fetch = async (url, options) => {
  assert.equal(url, "https://api.elevenlabs.io/v1/text-to-speech/fixture-never-live-jessica?output_format=mp3_44100_128");
  assert.equal(options.method, "POST");
  const request = JSON.parse(options.body);
  assert.equal(request.model_id, "eleven_multilingual_v2");
  assert.equal(request.text, "Let me check that.");
  assert.equal(existsSync(process.env.KOVA_ACK_TEST_REQUEST), false);
  writeFileSync(process.env.KOVA_ACK_TEST_REQUEST, JSON.stringify(request));
  return new Response(readFileSync(process.env.KOVA_ACK_TEST_AUDIO), {
    headers: { "content-type": "audio/mpeg" },
  });
};
`,
    );
    const generated = run(["--voice=jessica", "--limit=1", "--generate"], {
      preload: mockProvider,
      modelOverrides: overrides,
      key: "fixture-no-real-provider-key",
    });
    assert.equal(generated.status, 0, generated.error?.message ?? generated.stderr);
    const request = JSON.parse(await readFile(fixtureRequest, "utf8"));
    assert.equal(request.model_id, "eleven_multilingual_v2");
    const updated = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
    assert.equal(updated.jessica.check.modelId, "eleven_multilingual_v2");
    assert.deepEqual(updated.jessica.check, manifest.jessica.check);

    const result = run(["--voice=jessica", "--verify"], { modelOverrides: overrides });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.verifiedClips, 150);
    assert.equal(report.clipsToGenerate, 0);
    assert.equal(report.generate, false);
    const published = await verifyRecordingBank(root);
    assert.equal(published.voices, 15);
    assert.equal(published.clips, 2250);
    const alteredPath = join(root, "jessica", "check.mp3");
    const altered = await readFile(alteredPath);
    altered[altered.length - 1] ^= 1;
    await writeFile(alteredPath, altered);
    await assert.rejects(verifyRecordingBank(root), /Invalid or duplicate recording/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
