import { readUtf8BodyBounded, readResponseBytesBounded } from "./endpoint-reliability.mjs";
export async function audioPreview(
  request,
  { env, verify, banned, limit, send = fetch, subscription = fetch },
) {
  const fail = (status) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (
    env("AZURE_ENVIRONMENT") !== "staging" ||
    env("KOVA_AUDIO_PREVIEW") !== "true" ||
    env("KOVA_GENERATION_DISABLED") === "true" ||
    !env("ELEVENLABS_API_KEY") ||
    !env("KOVA_AUDIO_REVIEWER_ID")
  )
    return fail(404);
  if (
    request.headers.get("origin") !== env("KOVA_PUBLIC_URL") ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return fail(403);
  const auth = await verify(request);
  if (auth instanceof Response) return auth;
  if (auth.userId !== env("KOVA_AUDIO_REVIEWER_ID")) return fail(403);
  const blocked = await banned(auth);
  if (blocked) return blocked;
  try {
    let data;
    try {
      data = JSON.parse(await readUtf8BodyBounded(request, 4096));
    } catch {
      return fail(400);
    }
    const { kind, prompt, seconds } = data ?? {};
    const music = kind === "music";
    if (
      (!music && kind !== "effect") ||
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 500 ||
      !(music
        ? Number.isInteger(seconds) && seconds >= 90 && seconds <= 300
        : [10, 20, 30].includes(seconds))
    )
      return fail(400);
    const credits = await subscription("https://api.elevenlabs.io/v1/user/subscription", {
      headers: { "xi-api-key": env("ELEVENLABS_API_KEY") },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!credits.ok) return fail(402);
    const plan = await credits.json();
    if (
      plan.max_credit_limit_extension !== 0 ||
      !Number.isSafeInteger(plan.character_count) ||
      !Number.isSafeInteger(plan.character_limit) ||
      plan.character_count >= plan.character_limit
    )
      return fail(402);
    const grant = await limit({
      identity: "user:" + auth.userId,
      action: "audio_preview",
      limit: 3,
      windowSeconds: 3600,
    });
    if (!grant.allowed) return fail(grant.status === "unavailable" ? 503 : 429);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(240000)]);
    const result = await send(
      "https://api.elevenlabs.io/v1/" +
        (music ? "music" : "sound-generation") +
        "?output_format=mp3_44100_128",
      {
        method: "POST",
        redirect: "error",
        signal,
        headers: { "xi-api-key": env("ELEVENLABS_API_KEY"), "Content-Type": "application/json" },
        body: JSON.stringify(
          music
            ? {
                prompt:
                  "Original instrumental, natural dynamics and clear stereo production. " + prompt,
                music_length_ms: seconds * 1000,
                force_instrumental: true,
              }
            : {
                text: prompt,
                duration_seconds: seconds,
                loop: true,
                model_id: "eleven_text_to_sound_v2",
              },
        ),
      },
    );
    if (!result.ok || !result.headers.get("content-type")?.startsWith("audio/"))
      return fail(result.status === 422 ? 422 : 502);
    const bytes = await readResponseBytesBounded(result, 8000000, { signal, timeoutMs: 30000 });
    if (!bytes.byteLength) return fail(502);
    return new Response(bytes, {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" },
    });
  } catch {
    return fail(502);
  }
}
