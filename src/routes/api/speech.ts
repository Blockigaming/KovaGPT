import { createFileRoute } from "@tanstack/react-router";
import {
  enforceQuota,
  getCallerTier,
  requireVerifiedUser,
  type HttpAuthedCaller,
} from "@/lib/api-auth.server";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { createSpeechHandler, speechConfiguration } from "@/lib/speech.server.mjs";
import { assertImagePrincipal } from "@/lib/multimodal/image-source.server.mjs";
import { voiceConfiguration } from "@/lib/voice/elevenlabs.server.mjs";
import { liveSpeechModel } from "@/lib/voice/catalog.server.mjs";
import { voiceModelPolicy } from "@/lib/voice/openai-model-eligibility.server.mjs";

// Reuse the existing live-session/deletion-fence check; no new Auth implementation.
// Streaming speech model: Flash v2.5 unless KOVA_VOICE_STREAM_TTS_MODEL names a
// known streaming model (see liveSpeechModel). The voice settings report the same
// choice so the browser knows it before the first reply.

// Keep the bounded per-reply admission ledger across segment HTTP requests.
// Construct lazily so runtime configuration is available on first use.
let speechHandler: ReturnType<typeof createSpeechHandler> | undefined;
// Reuse the plan lookup only within one authenticated HTTP request. Every
// segment still authenticates and resolves its own current plan.
const requestTiers = new WeakMap<HttpAuthedCaller, ReturnType<typeof getCallerTier>>();
function requestTier(auth: HttpAuthedCaller) {
  let tier = requestTiers.get(auth);
  if (!tier) {
    tier = getCallerTier(auth);
    requestTiers.set(auth, tier);
  }
  return tier;
}
const speechPost = () =>
  (speechHandler ??= createSpeechHandler({
    streamModelId: liveSpeechModel(runtimeEnv),
    authenticate: async (request) => {
      const auth = await requireVerifiedUser(request);
      return auth instanceof Response ? auth : { ...auth };
    },
    rateLimit: consumeApplicationRateLimit,
    revalidate: assertImagePrincipal,
    admit: async ({ request, ownerId, chatId, ...input }) => {
      const mode = runtimeEnv("KOVA_GENERATION_ACCEPTANCE_ENABLED");
      if (!mode || mode === "false") return null;
      const { generationAcceptance } = await import("@/lib/generation-acceptance-runtime.server");
      return generationAcceptance.run(
        { ownerId, chatId, operationId: request.headers.get("x-kova-acceptance-operation") ?? "" },
        () => generationAcceptance.speech({ ...input, ownerId, chatId }),
      );
    },
    quota: async (auth, signal) => {
      const { dailyLimit } = voiceConfiguration(runtimeEnv, await requestTier(auth));
      // Fail closed: speech never runs without a configured plan allowance.
      if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1)
        return Response.json(
          { error: "speech_limits_unavailable" },
          { status: 503, headers: { "Cache-Control": "private, no-store" } },
        );
      return enforceQuota(auth, "voice", dailyLimit, 1, signal);
    },
    config: async (auth, input) =>
      speechConfiguration(runtimeEnv, await requestTier(auth), input.voiceId),
    modelPolicy: () => voiceModelPolicy(runtimeEnv),
  }));

export const Route = createFileRoute("/api/speech")({
  server: {
    handlers: {
      POST: ({ request }) => {
        const captureMode = runtimeEnv("KOVA_REQUEST_CAPTURE_ENABLED");
        if (captureMode && captureMode !== "false") {
          return Response.json(
            { error: "Speech is disabled during request capture.", code: "request_capture_denied" },
            { status: 503, headers: { "Cache-Control": "private, no-store" } },
          );
        }
        return speechPost()(request);
      },
    },
  },
});
