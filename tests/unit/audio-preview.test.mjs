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
  get KOVA_AUDIO_REVIEW_HOUR() {
    return String(Math.floor(Date.now() / 3600000));
  },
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

for (const [prompt, seconds] of [
  ["Make a ten-second sound effect of rain", 10],
  ["Create a 20‑second ocean soundscape", 20],
  ["Generate a 2m30s piano instrumental", 150],
  ["Make a two minute and thirty second piano instrumental", 150],
  ["Make a 5 minute track with a 10 second fade", 300],
  ["Create a ninety second song", 90],
])
  test(prompt, () => {
    const clip = parseAudio(prompt);
    assert.equal(clip.seconds, seconds);
    assert.equal(clip.prompt, prompt);
    assert.doesNotMatch(audioReply(clip), /around and |around 2m30s/);
  });
test("unsupported lengths cannot silently trigger an effect", () => {
  for (const length of ["fifteen", "twenty-five", "10.5", "zero"])
    assert.ok(parseAudio("Create a " + length + " second sound effect").error);
});

test("negative credit usage cannot authorize a generation", async () => {
  const response = await run(input, {
    subscription: async () =>
      Response.json({
        max_credit_limit_extension: 0,
        character_count: -1,
        character_limit: 100,
      }),
  });
  assert.equal(response.status, 402);
});

test("a non-MP3 response must not be relabeled as MP3", async () => {
  const response = await run(input, {
    send: async () => new Response("wrong format", { headers: { "Content-Type": "audio/wav" } }),
  });
  assert.equal(response.status, 502);
  assert.equal(await response.text(), "");
});

for (const stop of ["cancel", "expire"]) {
  for (const stage of ["before", "credit", "quota"]) {
    test(stop + " at " + stage + " stops the next audio operation", async (t) => {
      const controller = new AbortController();
      const now = Date.UTC(2027, 0, 1, 23, 59, 59);
      let time = now;
      t.mock.method(Date, "now", () => time);
      const config = { ...env };
      const calls = [];
      const interrupt = () => {
        if (stop === "cancel") controller.abort();
        else time += 1000;
      };
      if (stage === "before") interrupt();
      const response = await audioPreview(
        new Request(env.KOVA_PUBLIC_URL + "/api/audio-preview", {
          method: "POST",
          headers: {
            origin: env.KOVA_PUBLIC_URL,
            "Content-Type": "application/json; charset=utf-8",
          },
          body: JSON.stringify(input),
          signal: controller.signal,
        }),
        {
          env: (k) => config[k],
          verify: async () => ({ userId: "review" }),
          banned: async () => null,
          subscription: async () => {
            calls.push("credit");
            if (stage === "credit") interrupt();
            return Response.json({
              max_credit_limit_extension: 0,
              character_count: 0,
              character_limit: 100,
            });
          },
          limit: async () => {
            calls.push("quota");
            if (stage === "quota") interrupt();
            return { allowed: true };
          },
          send: async () => {
            calls.push("send");
            throw Error("unexpected generation");
          },
        },
      );
      assert.equal(response.status, stop === "cancel" ? 499 : 410);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      assert.deepEqual(
        calls,
        stage === "before" ? [] : stage === "credit" ? ["credit"] : ["credit", "quota"],
      );
    });
  }
}

test("reject a non-JSON media type even if it starts with application/json", async () => {
  const result = await audioPreview(
    new Request(env.KOVA_PUBLIC_URL + "/api/audio-preview", {
      method: "POST",
      headers: { origin: env.KOVA_PUBLIC_URL, "Content-Type": "application/jsonfoo" },
      body: JSON.stringify(input),
    }),
    {
      env: (k) => env[k],
      verify: async () => {
        throw Error("unexpected verification");
      },
    },
  );
  assert.equal(result.status, 403);
});

test("text requests never start paid generation", () => {
  for (const text of [
    "Make it sound like a professor",
    "Make a table of music theory ideas",
    "Create a workout to beat my personal record",
    "Make a note of this song title",
    "Make a short description of the music",
    "Make a chart to track progress",
    "Explain this song",
  ])
    assert.equal(parseAudio(text), null, text);
});
test("duration formatting and requests that need clarification", () => {
  assert.equal(parseAudio("Generate 20 second SFX").seconds, 20);
  assert.equal(parseAudio("Compose a two and a half minute piano instrumental").seconds, 150);
  for (const text of [
    "Make a three hour song",
    "Make a 10-20 second sound effect",
    "Make a 10s or 20s sound effect",
    "Generate a 1:30 or 2:00 instrumental",
    "Make a 0:10:30 track",
  ])
    assert.ok(parseAudio(text).error);
  assert.match(
    audioReply(parseAudio("Create a sound effect of rain for 10 seconds")),
    /loop around rain\./,
  );
  assert.match(
    audioReply(parseAudio("Make a track that is 1 minute and 30 seconds long")),
    /1:30 instrumental\./,
  );
});
