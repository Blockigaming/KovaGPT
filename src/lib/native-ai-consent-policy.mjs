import { isCrossSiteMutation } from "./auth-security.mjs";
import { readUtf8BodyBounded } from "./endpoint-reliability.mjs";

export const NATIVE_AI_CONSENT_VERSION = "2026-12-16.1";
export const NATIVE_AI_CONSENT_PATH = "/api/account/native-ai-consent";

export function isNativeIOSRequest(request) {
  return /(?:^|\s)KovaGPTNative\/(?:iOS|CarPlay)(?:\s|$)/.test(
    request.headers.get("user-agent") ?? "",
  );
}

// Native API admission is deliberately deny-by-default for API paths that have
// not been audited as non-AI. The account controls needed to decline, revoke,
// export, delete, sign out, and contact support remain reachable.
const NON_AI_NATIVE_API = new Set([
  NATIVE_AI_CONSENT_PATH,
  "/api/account",
  "/api/account/email-preferences",
  "/api/account/export",
  "/api/billing/apple",
  "/api/push",
  "/api/push/revoke-device",
  "/api/public/help-submit",
  "/api/version",
  "/api/health",
  "/api/readyz",
  "/api/livez",
]);

const READ_ONLY_NON_AI = new Set([
  "/api/chat/history",
  "/api/chat-share",
  "/api/library/items",
  "/api/library/folders",
  "/api/private-files",
]);

export function nativeAPIRequiresConsent(request) {
  if (!isNativeIOSRequest(request)) return false;
  let path;
  try {
    path = decodeURIComponent(new URL(request.url).pathname).replace(/\/+$/, "") || "/";
  } catch {
    return true;
  }
  if (["GET", "HEAD"].includes(request.method) && READ_ONLY_NON_AI.has(path)) return false;
  return (
    path === "/_serverFn" ||
    path.startsWith("/_serverFn/") ||
    (path.startsWith("/api/") && !path.startsWith("/api/auth/") && !NON_AI_NATIVE_API.has(path))
  );
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
const blocked = () =>
  json(
    {
      error: "Review and allow third-party AI processing in KovaGPT before using AI features.",
      code: "native_ai_consent_required",
    },
    428,
  );
const unavailable = () =>
  json(
    { error: "AI consent status could not be verified.", code: "native_ai_consent_unavailable" },
    503,
  );
function parse(result) {
  if (
    !result ||
    typeof result.accepted !== "boolean" ||
    typeof result.decided !== "boolean" ||
    (result.accepted && !result.decided) ||
    !(result.version === null || typeof result.version === "string")
  )
    throw new Error("invalid_native_ai_consent");
  return {
    version: NATIVE_AI_CONSENT_VERSION,
    decided: result.version === NATIVE_AI_CONSENT_VERSION && result.decided,
    accepted: result.version === NATIVE_AI_CONSENT_VERSION && result.accepted,
  };
}

export function makeNativeAIConsentPolicy({ authenticate, read, decide, enabled }) {
  async function status(auth) {
    return parse(await read(auth));
  }
  async function requireConsent(request) {
    if (!enabled() || !isNativeIOSRequest(request)) return null;
    try {
      const auth = await authenticate(request);
      if (auth instanceof Response) return auth;
      if (!auth) return blocked();
      return (await status(auth)).accepted ? null : blocked();
    } catch {
      return unavailable();
    }
  }
  async function endpoint(request) {
    if (!enabled() || !isNativeIOSRequest(request)) return json({ error: "Not available" }, 404);
    if (!["GET", "POST"].includes(request.method))
      return json({ error: "Method not allowed" }, 405);
    if (
      request.method === "POST" &&
      /KovaGPTNative\/CarPlay(?:\s|$)/.test(request.headers.get("user-agent") ?? "")
    )
      return json({ error: "Change permission on your iPhone while parked" }, 403);
    if (request.method === "POST" && isCrossSiteMutation(request))
      return json({ error: "Cross-site request rejected" }, 403);
    try {
      const auth = await authenticate(request);
      if (auth instanceof Response) return auth;
      if (!auth) return json({ error: "Sign in required" }, 401);
      if (request.headers.get("x-kova-expected-user") !== auth.userId)
        return json({ error: "Account changed" }, 409);
      if (request.method === "GET") return json(await status(auth));
      if (
        request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !==
        "application/json"
      )
        return json({ error: "Content-Type must be application/json" }, 415);
      let body;
      try {
        body = JSON.parse(await readUtf8BodyBounded(request, 512));
      } catch {
        return json({ error: "Invalid decision" }, 400);
      }
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 2 ||
        body.version !== NATIVE_AI_CONSENT_VERSION ||
        typeof body.accepted !== "boolean"
      )
        return json({ error: "Confirm the current consent notice" }, 400);
      const result = parse(await decide(auth, body.accepted));
      if (!result.decided || result.accepted !== body.accepted) return unavailable();
      return json(result);
    } catch {
      return unavailable();
    }
  }
  return { requireConsent, endpoint };
}
