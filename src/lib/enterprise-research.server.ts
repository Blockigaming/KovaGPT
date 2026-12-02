import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import {
  createOpenAiServiceClient,
  createOpenAiServices,
} from "@/lib/ai/openai-services.server.mjs";
import { HOSTED_MODEL_MAP, resolveKovaReasoningEffort } from "@/lib/kova-foundation-models.mjs";
import { kovaIdentityInstruction } from "@/lib/ai/kova-identity-policy.mjs";
import { readEnterpriseExecutionScope } from "@/lib/enterprise-feature-metering.server";
import { enterpriseProviderQuote } from "@/lib/enterprise-provider-pricing.server";
import {
  EnterpriseRequestError,
  enterpriseErrorResponse,
  enterpriseOpenAiKey,
  recheckEnterprisePrincipal,
} from "@/lib/enterprise-principal.server";

const inputSchema = z.strictObject({
  organizationId: z.uuid(),
  requestId: z.uuid(),
  featureRequestId: z.uuid(),
  model: z.string().max(64),
  reasoning: z.enum(["lite", "medium", "high", "max", "ultra"]),
  message: z.string().trim().min(1).max(8000),
  maxOutputTokens: z.number().int().min(32).max(2048).default(2048),
});
const usageSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  input_tokens_details: z.object({ cached_tokens: z.number().int().nonnegative() }),
});
const efforts = {
  lite: "low",
  medium: "medium",
  high: "high",
  max: "xhigh",
  ultra: "max",
} as const;

export async function handleEnterpriseResearch(request: Request) {
  if (isCrossSiteMutation(request))
    return enterpriseErrorResponse(new EnterpriseRequestError("cross_site_request_blocked", 403));
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(105_000)]);
  try {
    const input = inputSchema.parse(await readBoundedJsonObject(request, 40_000, signal));
    if (input.requestId === input.featureRequestId || !Object.hasOwn(HOSTED_MODEL_MAP, input.model))
      throw new EnterpriseRequestError("enterprise_research_request_invalid", 400);
    const model = HOSTED_MODEL_MAP[input.model as keyof typeof HOSTED_MODEL_MAP];
    const rate = await consumeApplicationRateLimit({
      identity: `user:${auth.userId}`,
      action: "enterprise_research",
      limit: 6,
      windowSeconds: 60,
    });
    if (!rate.allowed)
      throw new EnterpriseRequestError(
        "enterprise_research_rate_limited",
        rate.status === "limited" ? 429 : 503,
      );
    const db = auth.supabaseAdmin as unknown as SupabaseClient;
    const scopeInput = {
      db,
      actorId: auth.userId,
      organizationId: input.organizationId,
      feature: "deepResearch" as const,
      signal,
    };
    const scope = await readEnterpriseExecutionScope(scopeInput);
    const token = enterpriseOpenAiKey();
    // The bounded hosted search may add reference material to the model input.
    // Reserve that context as well as the user query before any search executes.
    const maximumInput = 120_000;
    const maximumUsage = {
      input_tokens: maximumInput,
      cached_input_tokens: maximumInput,
      output_tokens: input.maxOutputTokens,
      web_search_calls: 2,
    };
    const quote = await enterpriseProviderQuote({
      db,
      organizationId: input.organizationId,
      provider: "openai",
      model,
      capability: "web_search",
      maximumUsage,
      signal,
    });
    const receipt = {
      p_actor: auth.userId,
      p_org: input.organizationId,
      p_req: input.requestId,
      p_feature_req: input.featureRequestId,
    };
    const rpc = async (name: string, args: Record<string, unknown>, independent = false) => {
      const result = await db
        .rpc(name, args)
        .abortSignal(
          independent
            ? AbortSignal.timeout(6000)
            : AbortSignal.any([signal, AbortSignal.timeout(6000)]),
        );
      if (result.error)
        throw new EnterpriseRequestError(
          result.error.code === "54000"
            ? "enterprise_allowance_exhausted"
            : "enterprise_research_forbidden",
          result.error.code === "54000"
            ? 429
            : result.error.code === "42501"
              ? 403
              : ["40001", "23505"].includes(result.error.code)
                ? 409
                : 503,
        );
      return result.data;
    };
    const recheck = async () => {
      await recheckEnterprisePrincipal(request, auth, "chat");
      const current = await readEnterpriseExecutionScope(scopeInput);
      if (current.revision !== scope.revision || enterpriseOpenAiKey() !== token)
        throw new EnterpriseRequestError("enterprise_contract_changed", 409);
      await quote.recheck();
    };
    await recheck();
    await rpc("reserve_enterprise_composite_execution", {
      ...receipt,
      p_revision: scope.revision,
      p_feature: "deepResearch",
      p_units: { researchRuns: 1 },
      p_model: input.model,
      p_reasoning: input.reasoning,
      p_input: maximumInput,
      p_output: input.maxOutputTokens,
      p_cost: quote.maximumCost,
    });
    let dispatched = false,
      settled = false;
    try {
      await recheck();
      // An ambiguous dispatch acknowledgement never refunds the reservation.
      dispatched = true;
      if (
        (await rpc("dispatch_enterprise_composite_execution", {
          ...receipt,
          p_revision: scope.revision,
        })) !== true
      )
        throw new EnterpriseRequestError("enterprise_dispatch_rejected", 409);
      const result = await createOpenAiServices({
        client: createOpenAiServiceClient(token),
        model,
        maxOutputTokens: input.maxOutputTokens,
        reasoningEffort: resolveKovaReasoningEffort(input.model, efforts[input.reasoning]),
        instructions: kovaIdentityInstruction(input.model),
      }).search(input.message, { signal, maxToolCalls: 2 });
      const usage = usageSchema.parse(result.usage);
      if (
        result.model !== model ||
        !result.responseId?.startsWith("resp_") ||
        result.toolCalls < 1 ||
        result.toolCalls > 2 ||
        usage.input_tokens_details.cached_tokens > usage.input_tokens
      )
        throw new EnterpriseRequestError("enterprise_research_receipt_invalid");
      const cost = quote.settle({
        input_tokens: usage.input_tokens - usage.input_tokens_details.cached_tokens,
        cached_input_tokens: usage.input_tokens_details.cached_tokens,
        output_tokens: usage.output_tokens,
        web_search_calls: result.toolCalls,
      });
      if (usage.input_tokens > maximumInput || usage.output_tokens > input.maxOutputTokens)
        throw new EnterpriseRequestError("enterprise_research_receipt_invalid");
      settled =
        (await rpc(
          "finish_enterprise_composite_execution",
          {
            ...receipt,
            p_input: usage.input_tokens,
            p_output: usage.output_tokens,
            p_cost: cost,
            p_units: { researchRuns: 1 },
          },
          true,
        )) === true;
      if (!settled) throw new EnterpriseRequestError("enterprise_settlement_unconfirmed");
      await recheck();
      return Response.json(
        {
          requestId: input.requestId,
          text: result.summary,
          sources: result.sources,
          usage: {
            inputTokens: usage.input_tokens,
            outputTokens: usage.output_tokens,
            researchRuns: 1,
            costMicros: cost,
          },
        },
        { headers: { "Cache-Control": "no-store", Vary: "Cookie, Authorization" } },
      );
    } catch (error) {
      if (!settled) {
        if (!dispatched)
          await rpc("release_enterprise_composite_execution", receipt, true).catch(() => {});
        else
          await rpc(
            "finish_enterprise_composite_execution",
            { ...receipt, p_input: null, p_output: null, p_cost: null, p_units: null },
            true,
          ).catch(() => {});
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof z.ZodError)
      return enterpriseErrorResponse(
        new EnterpriseRequestError("enterprise_research_request_invalid", 400),
      );
    return enterpriseErrorResponse(error);
  }
}
