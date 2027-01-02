import { audioReply, parseAudio } from "../../src/lib/chat-audio.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { audioPreview } from "../../src/lib/audio-preview.server.mjs";
const env = {
  AZURE_ENVIRONMENT: "staging",
  KOVA_PUBLIC_URL: "https://preview.invalid",
  ELEVENLABS_API_KEY: "test",
  KOVA_AUDIO_PREVIEW: "true",
  KOVA_AUDIO_REVIEWER_ID: "review",
};
function run(data, overrides = {}) {
  return audioPreview(
    new Request("https://preview.invalid/api/audio-preview", {
      method: "POST",
      headers: {
        origin: env.KOVA_PUBLIC_URL,
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
    }),
    {
      env: (k) => env[k],
      verify: async () => ({ userId: "review" }),
      banned: async () => null,
      limit: async () => ({ allowed: true }),
      send: async () => {
        throw Error("unplanned");
      },
      subscription: async () =>
        Response.json({
          max_credit_limit_extension: 0,
          character_count: 0,
          character_limit: 1000,
        }),
      ...overrides,
    },
  );
}
const input = { kind: "music", seconds: 90, prompt: "piano" };
for (const [label, options, status] of [
  ["production", { env: (k) => (k === "AZURE_ENVIRONMENT" ? "production" : env[k]) }, 404],
  ["other account", { verify: async () => ({ userId: "other" }) }, 403],
  ["rate limited", { limit: async () => ({ allowed: false }) }, 429],
  ["banned", { banned: async () => new Response(null, { status: 403 }) }, 403],
  ["upstream error", {}, 502],
])
  test(label, async () => assert.equal((await run(input, options)).status, status));
test("reject bad duration and blank descriptions", async () => {
  for (const change of [
    { seconds: 89 },
    { seconds: 301 },
    { seconds: 90.5 },
    { prompt: " " },
    { kind: "unknown" },
  ])
    assert.equal((await run({ ...input, ...change })).status, 400);
});
for (const kind of ["music", "effect"])
  test(kind, async () => {
    const r = await run(
      { ...input, kind, seconds: kind === "music" ? 180 : 30 },
      {
        send: async (url, options) => {
          assert.equal(
            new URL(url).pathname,
            kind === "music" ? "/v1/music" : "/v1/sound-generation",
          );
          const body = JSON.parse(options.body);
          if (kind === "effect") assert.equal(body.loop, true);
          assert.equal(
            kind === "music" ? body.music_length_ms : body.duration_seconds,
            kind === "music" ? 180000 : 30,
          );
          return new Response("test", {
            headers: { "content-type": "audio/mpeg" },
          });
        },
      },
    );
    assert.equal(r.status, 200);
    assert.equal(await r.text(), "test");
  });

test("no provider generation with overages enabled or unknown", async () => {
  for (const cap of [undefined, 1, "unlimited"])
    assert.equal(
      (
        await run(input, {
          subscription: async () =>
            Response.json({
              max_credit_limit_extension: cap,
              character_count: 0,
              character_limit: 50,
            }),
        })
      ).status,
      402,
    );
});

test("five minutes of music fits the bounded MP3 response", async () => {
  const r = await run(
    { ...input, seconds: 300 },
    {
      send: async () =>
        new Response(new Uint8Array(4800000), {
          headers: { "content-type": "audio/mpeg" },
        }),
    },
  );
  assert.equal(r.status, 200);
});

for (const seconds of [10, 20, 30])
  test("send requested " + seconds + " second loop to provider", async () => {
    const request = parseAudio(
      "Create a " + seconds + " second sound effect of gentle rain on a wooden roof.",
    );
    assert.equal(request.seconds, seconds);
    assert.match(
      audioReply(request),
      new RegExp(seconds + "-second loop around gentle rain on a wooden roof"),
    );
    let sent;
    const result = await run(request, {
      send: async (_, options) => {
        sent = JSON.parse(options.body);
        return new Response("fixture", {
          headers: { "content-type": "audio/mpeg" },
        });
      },
    });
    assert.equal(result.status, 200);
    assert.equal(sent.duration_seconds, seconds);
    assert.equal(sent.loop, true);
  });
test("effect durations and music replies", () => {
  assert.equal(parseAudio("Generate a rain sound").seconds, 30);
  assert.equal(parseAudio("Generate a 0:10 sound effect").seconds, 10);
  assert.equal(parseAudio("Make a 20-second soundscape").seconds, 20);
  assert.ok(parseAudio("Make a 15 second sound effect").error);
  assert.match(audioReply(parseAudio("Compose a 1:30 piano instrumental")), /1:30.*piano/);
});
