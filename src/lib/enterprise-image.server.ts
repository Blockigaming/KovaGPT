import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertFeatureEnabled, assertNotBanned, requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { BoundedJsonError, readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { supportsProviderCapability } from "@/lib/ai/provider.server";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import {
  imageRequestFields,
  normalizeImageRequest,
  ImageInputError,
} from "@/lib/multimodal/image-request-policy.mjs";
import { validateImageResult } from "@/lib/multimodal/image-bytes.mjs";
import {
  authoritativeUsage,
  prepareDeveloperQuote,
  settleDeveloperQuote,
} from "@/lib/pricing/developer-metering.mjs";
import { pricingRegistryIds } from "@/lib/pricing/pricing-administration.mjs";
import { enterpriseCostMicros, runEnterpriseFeature } from "@/lib/enterprise-feature-execution.mjs";
import { prepareEnterpriseFeature } from "@/lib/enterprise-feature-metering.server";
import { recheckEnterprisePrincipal } from "@/lib/enterprise-principal.server";

const inputSchema = z.strictObject({
  organizationId: z.uuid(),
  requestId: z.uuid(),
  prompt: z.string().trim().min(1).max(2000),
  aspectRatio: z.enum(["1:1", "2:3", "3:2"]),
  quality: z.enum(["low", "medium", "high"]),
});
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

class ImageScopeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function denied(code?: string) {
  return new ImageScopeError(
    code === "42501"
      ? 403
      : code === "54000"
        ? 429
        : code === "23505" || code === "40001"
          ? 409
          : 503,
    code === "42501"
      ? "enterprise_image_forbidden"
      : code === "54000"
        ? "enterprise_allowance_exhausted"
        : code === "23505"
          ? "enterprise_request_already_admitted"
          : code === "40001"
            ? "enterprise_contract_changed"
            : "enterprise_image_unavailable",
  );
}
function executionEnabled() {
  const capture = runtimeEnv("KOVA_REQUEST_CAPTURE_ENABLED");
  const acceptance = runtimeEnv("KOVA_GENERATION_ACCEPTANCE_ENABLED");
  return (
    runtimeEnv("KOVA_ENTERPRISE_OPENAI_APIS_NO_TRAINING_VERIFIED") === "true" &&
    runtimeEnv("KOVA_GENERATION_DISABLED") !== "true" &&
    (!capture || capture === "false") &&
    (!acceptance || acceptance === "false") &&
    supportsProviderCapability("image_generation")
  );
}

export async function handleEnterpriseImage(request: Request) {
  if (isCrossSiteMutation(request)) return json({ error: "cross_site_request_blocked" }, 403);
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return json({ error: "json_content_type_required" }, 415);
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(135_000)]);
  try {
    const input = inputSchema.parse(await readBoundedJsonObject(request, 16_384, signal));
    const rate = await consumeApplicationRateLimit({
      identity: `user:${auth.userId}`,
      action: "enterprise_image_generation",
      limit: 8,
      windowSeconds: 60,
    });
    if (!rate.allowed)
      return json(
        { error: "enterprise_image_rate_limited" },
        rate.status === "limited" ? 429 : 503,
      );
    const db = auth.supabaseAdmin as unknown as SupabaseClient;
    const scope = { p_actor: auth.userId, p_org: input.organizationId };
    const shortSignal = () => AbortSignal.any([signal, AbortSignal.timeout(6000)]);

    const authorize = async () => {
      await recheckEnterprisePrincipal(request, auth, "images");
      const [banned, disabled, context, organization] = await Promise.all([
        assertNotBanned(auth),
        assertFeatureEnabled(auth, "images"),
        db
          .rpc("read_enterprise_inference_context", { ...scope, p_resources: [] })
          .abortSignal(shortSignal()),
        db
          .rpc("read_enterprise_organization_scope", {
            p_actor: auth.userId,
            p_organization_id: input.organizationId,
          })
          .abortSignal(shortSignal()),
      ]);
      if (banned || disabled) throw denied("42501");
      if (context.error) throw denied(context.error.code);
      if (organization.error) throw denied(organization.error.code);
      const allowed = z
        .array(
          z.object({
            id: z.uuid(),
            active: z.boolean(),
            role: z.string().nullable(),
            canImages: z.boolean().nullable(),
          }),
        )
        .parse(organization.data)
        .find(
          (item) => item.id === input.organizationId && item.active && item.role && item.canImages,
        );
      if (!allowed) throw denied("42501");
      return z.object({ revision: z.number().int().positive() }).parse(context.data).revision;
    };
    const revision = await authorize();
    const token = runtimeEnv("KOVA_ENTERPRISE_OPENAI_API_KEY");
    if (!executionEnabled() || !token || token.length < 16) throw denied();
    // Never use consumer credentials or a caller-selected provider or endpoint.
    const model = runtimeEnv("KOVA_IMAGE_MODEL") ?? "gpt-image-2.5-flare";
    const settings = normalizeImageRequest(
      {
        prompt: input.prompt,
        aspectRatio: input.aspectRatio,
        quality: input.quality,
        outputFormat: "png",
        operation: "generate",
      },
      { provider: "openai" },
    );
    const body = imageRequestFields(settings, model);
    const now = new Date();
    const current = await db
      .from("api_pricing_versions")
      .select("*")
      .eq("currency", "USD")
      .eq("status", "approved")
      .lte("effective_at", now.toISOString())
      .gt("expires_at", now.toISOString())
      .order("version", { ascending: false })
      .limit(1)
      .abortSignal(shortSignal())
      .maybeSingle();
    if (current.error || !current.data) throw denied();
    const version = current.data;
    const registry = await db
      .from("upstream_price_registry")
      .select("*")
      .in("id", pricingRegistryIds(version))
      .eq("provider", "openai")
      .eq("upstream_model", model)
      .eq("currency", "USD")
      .eq("active", true)
      .eq("verification_status", "approved")
      .lte("effective_at", now.toISOString())
      .gt("expires_at", now.toISOString())
      .order("version")
      .limit(257)
      .abortSignal(shortSignal());
    if (registry.error || !registry.data || registry.data.length > 256) throw denied();
    const prepared = prepareDeveloperQuote(
      { version, registry: registry.data },
      { provider: "openai", capability: "image_generation", body },
      now,
    );
    if (prepared.contract.meter !== "image_tokens") throw denied();
    const reservedCost = Math.max(1, enterpriseCostMicros(prepared.quote.estimatedUpstreamCost));

    const recheck = async () => {
      if ((await authorize()) !== revision) throw denied("40001");
      if (!executionEnabled() || runtimeEnv("KOVA_ENTERPRISE_OPENAI_API_KEY") !== token)
        throw denied();
      const at = new Date().toISOString();
      const [price, emergency] = await Promise.all([
        db
          .from("api_pricing_versions")
          .select("id")
          .eq("id", version.id)
          .eq("status", "approved")
          .lte("effective_at", at)
          .gt("expires_at", at)
          .abortSignal(shortSignal())
          .maybeSingle(),
        db
          .from("api_emergency_controls")
          .select("scope_type,scope_id")
          .eq("active", true)
          .in("scope_type", ["global", "provider", "model", "capability", "plan", "organization"])
          .limit(1001)
          .abortSignal(shortSignal()),
      ]);
      if (
        price.error ||
        !price.data ||
        emergency.error ||
        !emergency.data ||
        emergency.data.length > 1000 ||
        emergency.data.some(
          (entry: { scope_type: string; scope_id: string }) =>
            entry.scope_type === "global" ||
            (entry.scope_type === "provider" && entry.scope_id === "openai") ||
            (entry.scope_type === "model" && entry.scope_id === model) ||
            (entry.scope_type === "capability" && entry.scope_id === "image_generation") ||
            (entry.scope_type === "plan" && entry.scope_id === "enterprise") ||
            (entry.scope_type === "organization" && entry.scope_id === input.organizationId),
        )
      )
        throw denied();
    };
    let metering: Awaited<ReturnType<typeof prepareEnterpriseFeature>>;
    const result = await runEnterpriseFeature({
      signal,
      units: { images: 1 },
      reserve: async () => {
        metering = await prepareEnterpriseFeature({
          db,
          actorId: auth.userId,
          organizationId: input.organizationId,
          requestId: input.requestId,
          feature: "imageGeneration",
          units: { images: 1 },
          costMicros: reservedCost,
          signal,
        });
      },
      recheck: async () => {
        await recheck();
        await metering.recheck();
      },
      dispatch: () => metering.dispatch(),
      execute: async () => {
        const response = await fetch("https://api.openai.com/v1/images/generations", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok || response.redirected) {
          await response.body?.cancel().catch(() => {});
          throw denied();
        }
        const raw = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            await readResponseBytesBounded(response, 12 * 1024 * 1024, {
              signal,
              timeoutMs: 10_000,
            }),
          ),
        );
        const image = validateImageResult(raw, settings);
        const usage = authoritativeUsage(
          raw,
          "image_tokens",
          response.headers.get("x-request-id"),
          prepared.contract.expectedResponseModels,
        );
        if (
          !usage ||
          Object.entries(usage.dimensions).some(
            ([key, value]) =>
              !Object.hasOwn(prepared.contract.maximumUsage, key) ||
              value > prepared.contract.maximumUsage[key],
          )
        )
          throw denied();
        const settlement = settleDeveloperQuote(prepared, usage);
        const costMicros = enterpriseCostMicros(settlement.finalUpstreamCost);
        if (costMicros > reservedCost) throw denied();
        return {
          costMicros,
          value: { requestId: input.requestId, imageUrl: image.imageUrl, model },
        };
      },
      finish: (units, costMicros) => metering.finish(units, costMicros),
    });
    return json(result);
  } catch (error) {
    if (error instanceof ImageScopeError) return json({ error: error.message }, error.status);
    if (error instanceof BoundedJsonError) return json({ error: error.code }, error.status);
    if (error instanceof z.ZodError || error instanceof ImageInputError)
      return json({ error: "enterprise_image_invalid" }, 400);
    return json({ error: "enterprise_image_unavailable" }, signal.aborted ? 504 : 503);
  }
}
