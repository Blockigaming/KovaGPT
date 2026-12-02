import { Buffer } from "node:buffer";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import {
  enterpriseOpenAiKey,
  enterpriseErrorResponse,
  recheckEnterprisePrincipal,
} from "@/lib/enterprise-principal.server";
import {
  prepareKovaHostedRequest,
  requestKovaHostedChat,
} from "@/lib/ai/kova-hosted-inference.server.mjs";
import {
  actualCostUsd,
  estimateMaximumCostUsd,
  KOVA_HOSTED_TEXT_MODELS,
} from "@/lib/ai/model-catalog.server";

const reasoningEffort = {
  lite: "low",
  medium: "medium",
  high: "high",
  max: "xhigh",
  ultra: "max",
} as const;
const requestSchema = z.strictObject({
  organizationId: z.uuid(),
  requestId: z.uuid(),
  model: z.string().max(64),
  reasoning: z.enum(["lite", "medium", "high", "max", "ultra"]),
  message: z.string().trim().min(1).max(16000),
  resourceIds: z.array(z.uuid()).max(3).default([]),
  maxOutputTokens: z.number().int().min(32).max(4096).default(2048),
});
const contextSchema = z.object({
  revision: z.number().int().positive(),
  resources: z
    .array(
      z.object({
        kind: z.enum(["knowledge", "agent", "resource", "assistant", "file"]),
        title: z.string(),
        content: z.string(),
      }),
    )
    .max(3),
});
const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().min(1) }),
      }),
    )
    .min(1),
  usage: z.object({
    prompt_tokens: z.number().int().nonnegative(),
    completion_tokens: z.number().int().nonnegative(),
    prompt_tokens_details: z.object({ cached_tokens: z.number().int().nonnegative() }).optional(),
  }),
});

const json = (value: unknown, status = 200, headers?: Record<string, string>) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store", ...headers } });
function failure(code?: string) {
  switch (code) {
    case "42501":
      return json({ error: "Your workspace does not allow this operation." }, 403);
    case "23505":
      return json({ error: "This request was already submitted." }, 409);
    case "40001":
      return json({ error: "Your workspace plan changed. Submit a new request." }, 409);
    case "54000":
      return json({ error: "Your workspace or member allowance has been reached." }, 429);
    default:
      return json({ error: "Enterprise workspace service is unavailable." }, 503);
  }
}

async function guardRate(userId: string, action: string, limit: number) {
  const result = await consumeApplicationRateLimit({
    identity: `user:${userId}`,
    action,
    limit,
    windowSeconds: 60,
  });
  return result.allowed
    ? null
    : json(
        {
          error:
            result.status === "limited"
              ? "Too many requests. Try again later."
              : "Request protection is unavailable.",
        },
        result.status === "limited" ? 429 : 503,
        { "Retry-After": String(result.retryAfter) },
      );
}

export async function readEnterpriseInferenceUsage(request: Request) {
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  const params = new URL(request.url).searchParams;
  const org = z.uuid().safeParse(params.get("organizationId"));
  const after = z.uuid().nullable().safeParse(params.get("memberCursor"));
  if (!org.success || !after.success)
    return json({ error: "Select a valid workspace usage page." }, 400);
  try {
    const blocked = await guardRate(auth.userId, "enterprise_usage_read", 30);
    if (blocked) return blocked;
    const db = auth.supabaseAdmin as unknown as SupabaseClient;
    const result = await db
      .rpc("read_enterprise_inference_usage", {
        p_actor: auth.userId,
        p_org: org.data,
        p_after: after.data,
      })
      .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(6000)]));
    return result.error ? failure(result.error.code) : json(result.data);
  } catch {
    return failure();
  }
}

export async function handleEnterpriseInference(request: Request) {
  if (isCrossSiteMutation(request)) return json({ error: "Cross-site requests are blocked." }, 403);
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  let input: z.infer<typeof requestSchema>;
  try {
    input = requestSchema.parse(await readBoundedJsonObject(request, 66_000));
  } catch {
    return json({ error: "Enter a valid workspace chat message." }, 400);
  }
  const catalogModel = KOVA_HOSTED_TEXT_MODELS.find((model) => model.id === input.model);
  if (!catalogModel) return json({ error: "Select a supported workspace model." }, 400);
  const db = auth.supabaseAdmin as unknown as SupabaseClient;
  const scope = { p_actor: auth.userId, p_org: input.organizationId };
  const receipt = { ...scope, p_req: input.requestId };
  try {
    const blocked = await guardRate(auth.userId, "enterprise_inference", 8);
    if (blocked) return blocked;
    // Product authorization neither activates a provider nor consents to training.
    // Keep this transport disabled until its dedicated credential's contract and
    // project configuration have been confirmed for Enterprise data.
    const token = enterpriseOpenAiKey();
    await recheckEnterprisePrincipal(request, auth, "chat");
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
    const contextResult = await db
      .rpc("read_enterprise_inference_context", {
        ...scope,
        p_resources: input.resourceIds,
      })
      .abortSignal(signal);
    if (contextResult.error) return failure(contextResult.error.code);
    const context = contextSchema.parse(contextResult.data);
    const resources = JSON.stringify(context.resources);
    const messages = [
      {
        role: "system",
        content:
          "Respond inside this Enterprise workspace. Use selected agents as guidance and selected resources as reference material. Never claim access to systems beyond the supplied context.",
      },
      {
        role: "user",
        content: context.resources.length
          ? `Workspace context (JSON):\n${resources}\n\nRequest:\n${input.message}`
          : input.message,
      },
    ];
    const effort = reasoningEffort[input.reasoning];
    const maxOutput = Math.min(catalogModel.maxOutputTokens, input.maxOutputTokens);
    const providerRequest = {
      model: input.model,
      messages,
      stream: false,
      max_completion_tokens: maxOutput,
    };
    const prepared = prepareKovaHostedRequest(providerRequest, { effort });
    const estimatedInput = Buffer.byteLength(prepared.body, "utf8") + 256;
    const estimatedMicros = Math.max(
      1,
      Math.ceil(estimateMaximumCostUsd(catalogModel, estimatedInput, maxOutput) * 1_000_000),
    );
    const reserved = await db
      .rpc("reserve_enterprise_inference", {
        ...receipt,
        p_revision: context.revision,
        p_model: input.model,
        p_reasoning: input.reasoning,
        p_input: estimatedInput,
        p_output: maxOutput,
        p_cost: estimatedMicros,
      })
      .abortSignal(signal);
    if (reserved.error) return failure(reserved.error.code);
    const settle = (
      inputTokens: number | null,
      outputTokens: number | null,
      costMicros: number | null,
    ) =>
      db
        .rpc("finish_enterprise_inference", {
          ...receipt,
          p_input: inputTokens,
          p_output: outputTokens,
          p_cost: costMicros,
        })
        .abortSignal(AbortSignal.timeout(6000));
    let dispatched = false;
    const recheck = async () => {
      await recheckEnterprisePrincipal(request, auth, "chat");
      if (enterpriseOpenAiKey() !== token) throw new Error("enterprise_provider_changed");
      const current = await db
        .rpc("read_enterprise_inference_context", {
          ...scope,
          p_resources: input.resourceIds,
        })
        .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(6000)]));
      if (current.error || contextSchema.parse(current.data).revision !== context.revision)
        throw new Error("enterprise_contract_changed");
    };
    try {
      await recheck();
      // A lost dispatch acknowledgement must retain the reservation.
      dispatched = true;
      const dispatch = await db
        .rpc("dispatch_enterprise_inference", receipt)
        .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(6000)]));
      if (dispatch.error || dispatch.data !== true) throw new Error("enterprise_dispatch_rejected");
      const response = await requestKovaHostedChat({
        request: providerRequest,
        token,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(100_000)]),
        effort,
      });
      const result = responseSchema.parse(await response.json());
      const inputTokens = result.usage.prompt_tokens;
      const outputTokens = result.usage.completion_tokens;
      const cachedInput = Math.min(
        inputTokens,
        result.usage.prompt_tokens_details?.cached_tokens ?? 0,
      );
      const costMicros = Math.ceil(
        actualCostUsd(catalogModel, {
          input: inputTokens,
          cachedInput,
          output: outputTokens,
        }) * 1_000_000,
      );
      const settlement = await settle(inputTokens, outputTokens, costMicros);
      if (settlement.error || settlement.data !== true) return failure();
      await recheck();
      return json({
        requestId: input.requestId,
        text: result.choices[0].message.content,
        usage: {
          inputTokens,
          outputTokens,
          workspaceCredits: inputTokens + outputTokens,
          costMicros,
        },
      });
    } catch {
      // The provider may have executed despite an interrupted response. Preserve
      // the full reservation until verified settlement instead of reopening spend.
      await settle(dispatched ? null : 0, dispatched ? null : 0, dispatched ? null : 0).then(
        () => undefined,
        () => undefined,
      );
      return failure();
    }
  } catch (error) {
    return enterpriseErrorResponse(error);
  }
}
