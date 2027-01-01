import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { VOICE_RECORDING_PLAN } from "../../src/lib/voice/acknowledgments.mjs";

// Needs real ffmpeg. The provider is mocked; no real account is contacted.
const recover = fileURLToPath(
  new URL("../../scripts/voice/recover-from-history.mjs", import.meta.url),
);
const generate = fileURLToPath(new URL("../../scripts/generate-voice-acks.mjs", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("already generated clips come back from account history without new synthesis", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-history-fixture-"));
  try {
    const tone = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=0.4",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        "-ar",
        "44100",
        "-id3v2_version",
        "0",
        "-f",
        "mp3",
        "pipe:1",
      ],
      { timeout: 10000, maxBuffer: 256 * 1024 },
    );
    await writeFile(join(directory, "tone.mp3"), tone);
    const wait = VOICE_RECORDING_PLAN.find((entry) => !entry.id.startsWith("starter-"));
    const starter = VOICE_RECORDING_PLAN.find((entry) => entry.id.startsWith("starter-"));
    const history = [
      {
        history_item_id: "h1",
        voice_id: "fixture-voice",
        model_id: "eleven_multilingual_v2",
        text: wait.text,
      },
      // A starter made with a non-streaming model cannot join a live answer.
      {
        history_item_id: "h2",
        voice_id: "fixture-voice",
        model_id: "eleven_multilingual_v2",
        text: starter.text,
      },
      {
        history_item_id: "h3",
        voice_id: "fixture-voice",
        model_id: "eleven_flash_v2_5",
        text: starter.text,
      },
      {
        history_item_id: "h4",
        voice_id: "someone-else",
        model_id: "eleven_flash_v2_5",
        text: wait.text,
      },
    ];
    await writeFile(join(directory, "history.json"), JSON.stringify(history));
    const mock = join(directory, "mock.mjs");
    await writeFile(
      mock,
      `import { readFileSync } from "node:fs";
const dir = ${JSON.stringify(directory)};
globalThis.fetch = async (url, options) => {
  if (options?.method && options.method !== "GET") throw new Error("Unexpected synthesis");
  const u = new URL(url);
  if (u.pathname === "/v1/history") {
    if (u.searchParams.get("voice_id") !== "fixture-voice") throw new Error("wrong voice");
    return Response.json({ history: JSON.parse(readFileSync(dir + "/history.json", "utf8")), has_more: false });
  }
  const id = u.pathname.split("/")[3];
  // A valid ID3v2.3 title frame distinguishes each take without appending
  // corrupt trailing bytes rejected by strict ffmpeg decoders.
  const title = Buffer.from("\0" + id, "ascii");
  const frame = Buffer.alloc(10);
  frame.write("TIT2");
  frame.writeUInt32BE(title.length, 4);
  const size = frame.length + title.length;
  const tag = Buffer.from([73, 68, 51, 3, 0, 0, (size >>> 21) & 127, (size >>> 14) & 127, (size >>> 7) & 127, size & 127]);
  return new Response(Buffer.concat([tag, frame, title, readFileSync(dir + "/tone.mp3")]), {
    headers: { "content-type": "audio/mpeg" },
  });
};
`,
    );
    const catalog = [
      {
        id: "jessica",
        label: "Jessica",
        providerVoiceId: "fixture-voice",
        allowedPlans: ["free", "plus", "pro"],
      },
    ];
    const env = {
      ...process.env,
      ELEVENLABS_API_KEY: "fixture-no-real-provider-key",
      KOVA_VOICE_CATALOG: JSON.stringify(catalog),
      KOVA_VOICE_DEFAULT_ID: "jessica",
      KOVA_ACK_TTS_MODEL: "eleven_flash_v2_5",
      KOVA_STARTER_TTS_MODEL: "eleven_flash_v2_5",
    };
    const run = (script, args) =>
      spawnSync(process.execPath, ["--import", mock, script, ...args], {
        cwd: directory,
        encoding: "utf8",
        timeout: 60000,
        env,
      });

    const preview = run(recover, []);
    assert.equal(preview.status, 0, preview.stderr);
    const previewReport = JSON.parse(preview.stdout);
    assert.equal(previewReport.foundInHistory, 2);
    assert.equal(previewReport.recovered, 0);
    assert.equal(previewReport.missing, VOICE_RECORDING_PLAN.length - 2);

    const written = run(recover, ["--write"]);
    assert.equal(written.status, 0, written.stderr);
    assert.equal(JSON.parse(written.stdout).recovered, 2);
    const manifest = JSON.parse(
      await readFile(join(directory, "public/voice-acks/manifest.json"), "utf8"),
    );
    assert.equal(manifest.jessica[wait.id].modelId, "eleven_multilingual_v2");
    assert.equal(manifest.jessica[starter.id].modelId, "eleven_flash_v2_5");
    const bytes = await readFile(join(directory, "public/voice-acks/jessica", starter.id + ".mp3"));
    assert.equal(manifest.jessica[starter.id].sha256, hash(bytes));
    assert.equal(manifest.jessica[starter.id].voiceFingerprint, hash("fixture-voice"));

    // The generator reuses recovered takes and budgets only the rest.
    const budget = run(generate, ["--voice=jessica"]);
    assert.equal(budget.status, 0, budget.stderr);
    const report = JSON.parse(budget.stdout);
    assert.equal(report.reusableClips, 2);
    assert.equal(report.clipsToGenerate, VOICE_RECORDING_PLAN.length - 2);
    // New waiting clips are made in the recovered clips' model, so the voice's
    // bank stays one model and verifies.
    assert.deepEqual(report.voiceModels, [{ id: "jessica", modelId: "eleven_multilingual_v2" }]);

    const again = run(recover, []);
    assert.equal(JSON.parse(again.stdout).alreadyPresent, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the free preview runs without ffmpeg, and downloading still requires it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-history-noffmpeg-"));
  try {
    const mock = join(directory, "mock.mjs");
    await writeFile(
      mock,
      `globalThis.fetch = async () => Response.json({ history: [], has_more: false });\n`,
    );
    const env = {
      // A PATH holding only the empty fixture folder hides ffmpeg; node itself is
      // started by absolute path.
      PATH: directory,
      ELEVENLABS_API_KEY: "fixture-no-real-provider-key",
      KOVA_VOICE_CATALOG: JSON.stringify([
        {
          id: "jessica",
          label: "Jessica",
          providerVoiceId: "fixture-voice",
          allowedPlans: ["free", "plus", "pro"],
        },
      ]),
      KOVA_VOICE_DEFAULT_ID: "jessica",
    };
    const run = (args) =>
      spawnSync(process.execPath, ["--import", mock, recover, ...args], {
        cwd: directory,
        encoding: "utf8",
        timeout: 60000,
        env,
      });
    const preview = run([]);
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(JSON.parse(preview.stdout).missing, VOICE_RECORDING_PLAN.length);
    const written = run(["--write"]);
    assert.notEqual(written.status, 0);
    assert.match(written.stderr, /ffmpeg is required/);
    // A static ffmpeg outside PATH (as in a cloud shell's home directory) is
    // named with FFMPEG; the generator accepts the same setting.
    const ffmpeg = execFileSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).trim();
    const named = spawnSync(process.execPath, ["--import", mock, recover, "--write"], {
      cwd: directory,
      encoding: "utf8",
      timeout: 60000,
      env: { ...env, FFMPEG: ffmpeg },
    });
    assert.equal(named.status, 0, named.stderr);
    const verify = spawnSync(process.execPath, [generate, "--voice=jessica", "--verify"], {
      cwd: directory,
      encoding: "utf8",
      timeout: 60000,
      env: { ...env, FFMPEG: ffmpeg },
    });
    assert.doesNotMatch(verify.stderr, /ffmpeg is required/);
    assert.match(verify.stderr, /Recording bank is incomplete/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("review fix: recovery keeps one model per voice so the bank still verifies", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-history-models-"));
  try {
    const waits = VOICE_RECORDING_PLAN.filter((entry) => !entry.id.startsWith("starter-"));
    const history = [
      { model: "eleven_multilingual_v2", entry: waits[0] },
      { model: "eleven_multilingual_v2", entry: waits[1] },
      { model: "eleven_flash_v2_5", entry: waits[2] },
    ].map(({ model, entry }, index) => ({
      history_item_id: "m" + index,
      voice_id: "fixture-voice",
      model_id: model,
      text: entry.text,
    }));
    const mock = join(directory, "mock.mjs");
    await writeFile(
      mock,
      `globalThis.fetch = async () => Response.json({ history: ${JSON.stringify(history)}, has_more: false });\n`,
    );
    const result = spawnSync(process.execPath, ["--import", mock, recover], {
      cwd: directory,
      encoding: "utf8",
      timeout: 60000,
      env: {
        ...process.env,
        ELEVENLABS_API_KEY: "fixture-no-real-provider-key",
        KOVA_VOICE_CATALOG: JSON.stringify([
          {
            id: "jessica",
            label: "Jessica",
            providerVoiceId: "fixture-voice",
            allowedPlans: ["free", "plus", "pro"],
          },
        ]),
        KOVA_VOICE_DEFAULT_ID: "jessica",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const [voice] = JSON.parse(result.stdout).perVoice;
    assert.equal(voice.waitModel, "eleven_multilingual_v2");
    assert.equal(voice.found, 2, "only takes in the voice's main model are used");
    assert.equal(voice.otherModelTakes, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("pass 12: a line whose history audio won't play counts once, as missing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-history-unusable-"));
  try {
    const waits = VOICE_RECORDING_PLAN.filter((entry) => !entry.id.startsWith("starter-"));
    const history = [
      {
        history_item_id: "bad",
        voice_id: "fixture-voice",
        model_id: "eleven_flash_v2_5",
        text: waits[0].text,
      },
    ];
    const mock = join(directory, "mock.mjs");
    await writeFile(
      mock,
      `globalThis.fetch = async (url) => new URL(url).pathname === "/v1/history"
  ? Response.json({ history: ${JSON.stringify(history)}, has_more: false })
  : new Response("not audio");\n`,
    );
    const result = spawnSync(process.execPath, ["--import", mock, recover, "--write"], {
      cwd: directory,
      encoding: "utf8",
      timeout: 60000,
      env: {
        ...process.env,
        ELEVENLABS_API_KEY: "fixture-no-real-provider-key",
        KOVA_VOICE_CATALOG: JSON.stringify([
          {
            id: "jessica",
            label: "Jessica",
            providerVoiceId: "fixture-voice",
            allowedPlans: ["free", "plus", "pro"],
          },
        ]),
        KOVA_VOICE_DEFAULT_ID: "jessica",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    const [voice] = report.perVoice;
    assert.equal(voice.recovered, 0);
    assert.equal(voice.found, 0, "an unplayable take is not a found clip");
    assert.equal(voice.unusable, 1);
    assert.equal(voice.missing, VOICE_RECORDING_PLAN.length);
    assert.equal(voice.present + voice.found + voice.missing, VOICE_RECORDING_PLAN.length);
    assert.equal(report.unusable, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("pass 18: a damaged recovered clip is downloaded again from history", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-history-repair-"));
  try {
    const tone = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=0.4",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        "-id3v2_version",
        "0",
        "-f",
        "mp3",
        "pipe:1",
      ],
      { timeout: 10000, maxBuffer: 256 * 1024 },
    );
    await writeFile(join(directory, "tone.mp3"), tone);
    const wait = VOICE_RECORDING_PLAN.find((entry) => !entry.id.startsWith("starter-"));
    const history = [
      {
        history_item_id: "h1",
        voice_id: "fixture-voice",
        model_id: "eleven_flash_v2_5",
        text: wait.text,
      },
    ];
    const mock = join(directory, "mock.mjs");
    await writeFile(
      mock,
      `import { readFileSync } from "node:fs";
globalThis.fetch = async (url) => new URL(url).pathname === "/v1/history"
  ? Response.json({ history: ${JSON.stringify(history)}, has_more: false })
  : new Response(readFileSync(${JSON.stringify(join(directory, "tone.mp3"))}), {
      headers: { "content-type": "audio/mpeg" },
    });\n`,
    );
    const run = () =>
      spawnSync(process.execPath, ["--import", mock, recover, "--write"], {
        cwd: directory,
        encoding: "utf8",
        timeout: 60000,
        env: {
          ...process.env,
          ELEVENLABS_API_KEY: "fixture-no-real-provider-key",
          KOVA_VOICE_CATALOG: JSON.stringify([
            {
              id: "jessica",
              label: "Jessica",
              providerVoiceId: "fixture-voice",
              allowedPlans: ["free", "plus", "pro"],
            },
          ]),
          KOVA_VOICE_DEFAULT_ID: "jessica",
        },
      });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.equal(JSON.parse(first.stdout).recovered, 1);
    const clip = join(directory, "public/voice-acks/jessica", wait.id + ".mp3");
    // The file on disk is damaged (cut short), so its hash no longer matches.
    await writeFile(clip, tone.subarray(0, 100));
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    const report = JSON.parse(second.stdout);
    assert.equal(report.recovered, 1, "the same take repairs the damaged clip");
    assert.equal(report.unusable, 0);
    assert.equal(hash(await readFile(clip)), hash(tone));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
