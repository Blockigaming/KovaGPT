import {
  assertFeatureEnabled,
  assertNotBanned,
  requireVerifiedUser,
  type AuthedCaller,
} from "@/lib/api-auth.server";
import { runtimeEnv } from "@/lib/runtime-env.server";

export class EnterpriseRequestError extends Error {
  constructor(
    readonly code: string,
    readonly status = 503,
  ) {
    super(code);
  }
}

/** Re-read the actual session before dispatch and before releasing private output. */
export async function recheckEnterprisePrincipal(
  request: Request,
  original: AuthedCaller,
  feature?: "chat" | "images" | "uploads" | "voice",
) {
  request.signal.throwIfAborted();
  const current = await requireVerifiedUser(request);
  if (current instanceof Response || current.userId !== original.userId)
    throw new EnterpriseRequestError("enterprise_session_changed", 401);
  const [banned, disabled] = await Promise.all([
    assertNotBanned(current),
    feature ? assertFeatureEnabled(current, feature) : Promise.resolve(null),
  ]);
  if (banned || disabled) throw new EnterpriseRequestError("enterprise_execution_forbidden", 403);
  request.signal.throwIfAborted();
  return current;
}

export function enterpriseOpenAiKey() {
  const token = runtimeEnv("KOVA_ENTERPRISE_OPENAI_API_KEY");
  if (
    runtimeEnv("KOVA_ENTERPRISE_OPENAI_APIS_NO_TRAINING_VERIFIED") !== "true" ||
    runtimeEnv("KOVA_GENERATION_DISABLED") === "true" ||
    ["KOVA_REQUEST_CAPTURE_ENABLED", "KOVA_GENERATION_ACCEPTANCE_ENABLED"].some((name) => {
      const mode = runtimeEnv(name);
      return mode && mode !== "false";
    }) ||
    !token ||
    token.length < 16
  )
    throw new EnterpriseRequestError("enterprise_provider_unavailable");
  return token;
}

export function enterpriseErrorResponse(error: unknown) {
  const status =
    error instanceof EnterpriseRequestError
      ? error.status
      : error &&
          typeof error === "object" &&
          "status" in error &&
          typeof error.status === "number" &&
          error.status >= 400 &&
          error.status <= 599
        ? error.status
        : 503;
  return Response.json(
    {
      error:
        error instanceof EnterpriseRequestError ? error.code : "enterprise_service_unavailable",
    },
    { status, headers: { "Cache-Control": "no-store", Vary: "Cookie, Authorization" } },
  );
}
