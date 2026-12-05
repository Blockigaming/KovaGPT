import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import {
  executeVoice,
  parseVoiceRequest,
  publicVoiceConfiguration,
  voiceConfiguration,
} from "@/lib/voice/elevenlabs.server.mjs";
import { selectCatalogVoice } from "@/lib/voice/catalog.server.mjs";
import { inspectVoicePcm } from "@/lib/voice-pcm.mjs";
import {
  prepareEnterpriseFeature,
  readEnterpriseExecutionScope,
} from "@/lib/enterprise-feature-metering.server";
import { enterpriseProviderQuote } from "@/lib/enterprise-provider-pricing.server";
import { enterpriseMp3Seconds } from "@/lib/enterprise-provider-pricing.mjs";
import { runEnterpriseFeature } from "@/lib/enterprise-feature-execution.mjs";
import {
  EnterpriseRequestError,
  enterpriseErrorResponse,
  recheckEnterprisePrincipal,
} from "@/lib/enterprise-principal.server";

function configuration() {
  const key = runtimeEnv("KOVA_ENTERPRISE_ELEVENLABS_API_KEY");
  if (
    runtimeEnv("KOVA_ENTERPRISE_ELEVENLABS_NO_TRAINING_VERIFIED") !== "true" ||
    !key ||
    key.length < 16
  )
    throw new EnterpriseRequestError("enterprise_voice_unavailable");
  const env = (name: string) => (name === "ELEVENLABS_API_KEY" ? key : runtimeEnv(name));
  // The voice entitlement grants the configured catalog. It does not grant a
  // personal Pro subscription or bypass the organization's duration allowance.
  const config = voiceConfiguration(env, "pro");
  if (!config.configured) throw new EnterpriseRequestError("enterprise_voice_unavailable");
  config.realtime = false;
  config.conversation = false;
  return config;
}

export async function handleEnterpriseVoice(request: Request) {
  if (request.method === "POST" && isCrossSiteMutation(request))
    return enterpriseErrorResponse(new EnterpriseRequestError("cross_site_request_blocked", 403));
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]);
  try {
    const organizationId = z.uuid().parse(request.headers.get("x-kova-organization-id"));
    if (request.headers.get("x-kova-voice-owner") !== auth.userId)
      throw new EnterpriseRequestError("enterprise_session_changed", 409);
    const db = auth.supabaseAdmin as unknown as SupabaseClient;
    const scopeInput = {
      db,
      actorId: auth.userId,
      organizationId,
      feature: "voice" as const,
      signal,
    };
    await recheckEnterprisePrincipal(request, auth, "voice");
    await readEnterpriseExecutionScope(scopeInput);
    const config = configuration();
    if (request.method === "GET")
      return Response.json(publicVoiceConfiguration(config), {
        headers: { "Cache-Control": "no-store", Vary: "Cookie, Authorization" },
      });
    const requestId = z.uuid().parse(request.headers.get("x-kova-request-id"));
    const rate = await consumeApplicationRateLimit({
      identity: `user:${auth.userId}`,
      action: "enterprise_voice",
      limit: 12,
      windowSeconds: 60,
    });
    if (!rate.allowed)
      throw new EnterpriseRequestError(
        "enterprise_voice_rate_limited",
        rate.status === "limited" ? 429 : 503,
      );
    const input = await parseVoiceRequest(request);
    // A bearer credential permitting unbounded client-side provider execution
    // cannot supply an authoritative workspace receipt. Use metered STT/TTS/STS.
    if (input.action === "realtime")
      throw new EnterpriseRequestError("enterprise_voice_use_metered_audio", 400);
    if (!config[input.action]) throw new EnterpriseRequestError("enterprise_voice_unavailable");
    if (input.action !== "stt") {
      const selected = selectCatalogVoice(config.catalog, input.voiceId);
      if ("error" in selected) throw new EnterpriseRequestError(selected.error, selected.status);
      config.voiceId = selected.providerVoiceId;
      config.modelId = selected.modelId;
    }
    if (input.action === "tts" && [...input.text].length > 1000)
      throw new EnterpriseRequestError("enterprise_voice_text_limit", 400);
    const inputSeconds =
      input.action === "tts"
        ? 0
        : Math.ceil(
            inspectVoicePcm(new Uint8Array(await input.audio.arrayBuffer())).durationSeconds,
          );
    const maximumSeconds =
      input.action === "tts" ? 600 : input.action === "sts" ? 65 : inputSeconds;
    const model =
      input.action === "stt"
        ? "scribe_v2"
        : input.action === "sts"
          ? "eleven_multilingual_sts_v2"
          : config.modelId;
    const dimensions: Record<string, number> =
      input.action === "tts"
        ? { characters: [...input.text].length }
        : { audio_seconds: inputSeconds };
    const quote = await enterpriseProviderQuote({
      db,
      organizationId,
      provider: "elevenlabs",
      model,
      capability: `voice_${input.action}`,
      maximumUsage: dimensions,
      signal,
    });
    let metering: Awaited<ReturnType<typeof prepareEnterpriseFeature>>;
    const recheck = async () => {
      await recheckEnterprisePrincipal(request, auth, "voice");
      const current = configuration();
      if (current.apiKey !== config.apiKey || !current[input.action])
        throw new EnterpriseRequestError("enterprise_voice_unavailable");
      if (input.action !== "stt") {
        const selected = selectCatalogVoice(current.catalog, input.voiceId);
        if (
          "error" in selected ||
          selected.providerVoiceId !== config.voiceId ||
          selected.modelId !== config.modelId
        )
          throw new EnterpriseRequestError("enterprise_voice_catalog_changed", 409);
      }
      await metering.recheck();
      await quote.recheck();
    };
    const result = await runEnterpriseFeature({
      signal,
      units: { voiceSeconds: maximumSeconds },
      reserve: async () => {
        metering = await prepareEnterpriseFeature({
          ...scopeInput,
          requestId,
          units: { voiceSeconds: maximumSeconds },
          costMicros: quote.maximumCost,
        });
      },
      recheck,
      dispatch: () => metering.dispatch(),
      finish: (units, cost) => metering.finish(units, cost),
      execute: async () => {
        const response = await executeVoice(input, config, { signal });
        const actualSeconds =
          input.action === "stt"
            ? inputSeconds
            : Math.max(
                inputSeconds,
                enterpriseMp3Seconds(new Uint8Array(await response.clone().arrayBuffer())),
              );
        if (actualSeconds > maximumSeconds) {
          await response.body?.cancel().catch(() => {});
          throw new EnterpriseRequestError("enterprise_voice_receipt_exceeded");
        }
        return {
          value: response,
          units: { voiceSeconds: actualSeconds },
          costMicros: quote.settle(dimensions),
        };
      },
    });
    result.headers.set("X-Kova-Enterprise-Request", requestId);
    result.headers.set("Vary", "Cookie, Authorization");
    return result;
  } catch (error) {
    if (error instanceof z.ZodError)
      return enterpriseErrorResponse(
        new EnterpriseRequestError("enterprise_voice_request_invalid", 400),
      );
    return enterpriseErrorResponse(error);
  }
}
