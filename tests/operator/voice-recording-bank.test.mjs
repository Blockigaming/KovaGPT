import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { ACK_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";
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

test("complete short MP3 banks verify with prefix phrase IDs and reject changed audio", async () => {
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
          modelId: "eleven_flash_v2_5",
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
    const result = spawnSync(
      process.execPath,
      ["--import", noNetwork, script, "--voice=jessica", "--verify"],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 60000,
        env: {
          ...process.env,
          ELEVENLABS_API_KEY: "",
          KOVA_VOICE_CATALOG: JSON.stringify(catalog),
          KOVA_VOICE_DEFAULT_ID: "jessica",
          KOVA_ACK_TTS_MODEL: "eleven_flash_v2_5",
        },
      },
    );
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.verifiedClips, 100);
    assert.equal(report.clipsToGenerate, 0);
    assert.equal(report.generate, false);
    const published = await verifyRecordingBank(root);
    assert.equal(published.voices, 15);
    assert.equal(published.clips, 1500);
    const alteredPath = join(root, "jessica", "check.mp3");
    const altered = await readFile(alteredPath);
    altered[altered.length - 1] ^= 1;
    await writeFile(alteredPath, altered);
    await assert.rejects(verifyRecordingBank(root), /Invalid or duplicate recording/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
