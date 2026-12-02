import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { BoundedJsonError, readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";

const organizationId = z.string().uuid();
const base = { organizationId, kind: z.enum(["knowledge", "agent", "resource"]) };
const text = {
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(12000),
};
const identity = {
  id: organizationId,
  revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
};
const readInput = z.strictObject({ ...base, id: organizationId.optional() });
const writeInput = z.discriminatedUnion("operation", [
  z.strictObject({ ...base, ...text, operation: z.literal("create") }),
  z.strictObject({ ...base, ...identity, ...text, operation: z.literal("update") }),
  z.strictObject({ ...base, ...identity, operation: z.literal("delete") }),
]);

type WorkspaceRpc = {
  rpc: (
    name: string,
    params: Record<string, unknown>,
  ) => {
    abortSignal: (signal: AbortSignal) => PromiseLike<{
      data: unknown;
      error: { code: string; message?: string } | null;
    }>;
  };
};
const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const codes: Record<string, [number, string]> = {
  "42501": [403, "enterprise_resource_forbidden"],
  P0002: [404, "enterprise_resource_missing"],
  "40001": [409, "enterprise_resource_conflict"],
  "54000": [409, "enterprise_resource_capacity"],
  "22023": [400, "enterprise_resource_invalid"],
};

async function access(request: Request) {
  const write = request.method === "POST";
  if (write && isCrossSiteMutation(request))
    return json({ error: "cross_site_request_blocked" }, 403);
  if (
    write &&
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return json({ error: "json_content_type_required" }, 415);
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  try {
    const rate = await consumeApplicationRateLimit({
      identity: `user:${auth.userId}`,
      action: write ? "enterprise_resource_write" : "enterprise_resource_read",
      limit: write ? 20 : 80,
      windowSeconds: 60,
    });
    if (!rate.allowed)
      return json(
        { error: "enterprise_resource_rate_unavailable" },
        rate.status === "limited" ? 429 : 503,
        { "Retry-After": String(rate.retryAfter) },
      );

    const input = write
      ? writeInput.parse(await readBoundedJsonObject(request, 65536))
      : readInput.parse(Object.fromEntries(new URL(request.url).searchParams));
    const operation = "operation" in input ? input.operation : input.id ? "read" : "list";
    const db = auth.supabaseAdmin as unknown as WorkspaceRpc;
    const result = await db
      .rpc("access_enterprise_workspace_resources", {
        p_actor: auth.userId,
        p_org: input.organizationId,
        p_kind: input.kind,
        p_operation: operation,
        p_id: "id" in input ? (input.id ?? null) : null,
        p_revision: "revision" in input ? input.revision : null,
        p_title: "title" in input ? input.title : null,
        p_content: "content" in input ? input.content : null,
      })
      .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
    if (!result.error && result.data && typeof result.data === "object") return json(result.data);
    if (
      result.error?.code === "54000" &&
      result.error.message === "enterprise_workspace_agent_limit"
    )
      return json({ error: "enterprise_workspace_agent_limit" }, 409);
    if (
      result.error?.code === "54000" &&
      result.error.message === "enterprise_resource_storage_limit"
    )
      return json({ error: "enterprise_resource_storage_limit" }, 409);
    const [status, error] = codes[result.error?.code ?? ""] ?? [
      503,
      "enterprise_resource_unavailable",
    ];
    return json({ error }, status);
  } catch (cause) {
    if (cause instanceof BoundedJsonError) return json({ error: cause.code }, cause.status);
    if (cause instanceof z.ZodError) return json({ error: "enterprise_resource_invalid" }, 400);
    return json({ error: "enterprise_resource_unavailable" }, 503);
  }
}

export const Route = createFileRoute("/api/enterprise/resources")({
  server: {
    handlers: { GET: ({ request }) => access(request), POST: ({ request }) => access(request) },
  },
});
