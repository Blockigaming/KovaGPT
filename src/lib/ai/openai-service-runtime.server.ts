import { HOSTED_MODEL_MAP } from "./kova-hosted-inference.server.mjs";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { modelForPolicy } from "@/lib/ai/model-catalog.server";
import {
  createOpenAiServiceClient,
  createOpenAiServices,
  OpenAiServiceError,
} from "./openai-services.server.mjs";

export function openAiServices(
  model = modelForPolicy("normal").id,
  options: { maxOutputTokens?: number; instructions?: string } = {},
) {
  if (runtimeEnv("KOVA_GENERATION_DISABLED") === "true")
    throw new OpenAiServiceError("generation_disabled", 503);
  for (const name of ["KOVA_REQUEST_CAPTURE_ENABLED", "KOVA_GENERATION_ACCEPTANCE_ENABLED"]) {
    const mode = runtimeEnv(name);
    if (mode && mode !== "false") throw new OpenAiServiceError("operator_mode_active", 503);
  }
  return createOpenAiServices({
    client:
      runtimeEnv("KOVA_NATIVE_AI_CONSENT_ENABLED") === "true"
        ? createOpenAiServiceClient(runtimeEnv("OPENAI_API_KEY"), async (input, init) => {
            // Resource cleanup remains available after revocation; new provider
            // operations must recheck the native request's current permission.
            const method = init?.method ?? (input instanceof Request ? input.method : "GET");
            if (method.toUpperCase() !== "DELETE")
              await (
                await import("@/lib/native-ai-consent.server")
              ).assertNativeAIProviderConsent();
            return fetch(input, init);
          })
        : createOpenAiServiceClient(runtimeEnv("OPENAI_API_KEY")),
    model: HOSTED_MODEL_MAP[model as keyof typeof HOSTED_MODEL_MAP] ?? model,
    agentModel: (() => {
      if (Object.hasOwn(HOSTED_MODEL_MAP, model)) return HOSTED_MODEL_MAP[model];
      const id = modelForPolicy("deep").id;
      return HOSTED_MODEL_MAP[id as keyof typeof HOSTED_MODEL_MAP] ?? id;
    })(),
    browserDomains: (() => {
      try {
        return JSON.parse(runtimeEnv("KOVA_OPENAI_BROWSER_ALLOWED_DOMAINS_JSON") || "[]");
      } catch {
        return [];
      }
    })(),
    ...options,
    reportCleanupFailure: (resources) =>
      console.error("[openai-services] resource cleanup needs reconciliation", { resources }),
  });
}
