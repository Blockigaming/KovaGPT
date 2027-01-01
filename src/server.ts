import { renderErrorPage } from "./lib/error-page";
import { rejectCrossSiteRequest } from "./lib/http-security.server";

import { validateAzureRuntimeEnv } from "./lib/azure-runtime-env.server";
import {
  enforceAzureProductionOriginBoundary,
  normalizeAzureProductionRequest,
} from "./lib/origin-boundary.server";
import { adSenseCsp, createCspNonce } from "./lib/adsense-csp.mjs";
import { runtimeEnv, withRuntimeBindings } from "./lib/runtime-env.server";

validateAzureRuntimeEnv();

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self' https://checkout.stripe.com",
  "script-src 'self' 'unsafe-inline' https://checkout.stripe.com https://js.stripe.com https://*.js.stripe.com https://cdn.plaid.com/link/v2/stable/link-initialize.js",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' wss://api.elevenlabs.io https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://checkout.stripe.com https://link.com https://*.link.com https://tiles.openfreemap.org https://server.arcgisonline.com https://s3.amazonaws.com https://production.plaid.com https://gibs.earthdata.nasa.gov",
  "frame-src https://checkout.stripe.com https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com https://cdn.plaid.com",
  "worker-src 'self' blob:",
  "media-src 'self' blob: https:",
  "upgrade-insecure-requests",
].join("; ");

function hardenResponse(response: Response, request?: Request): Response {
  const headers = new Headers(response.headers);
  const securityHeaders: Record<string, string> = {
    "Content-Security-Policy": adSenseCsp(
      CONTENT_SECURITY_POLICY,
      request?.headers.get("x-kova-csp-nonce"),
    ),
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Origin-Agent-Cluster": "?1",
    // Same-origin microphone use still requires explicit browser permission.
    "Permissions-Policy":
      'camera=(), geolocation=(self), microphone=(self), payment=(self "https://checkout.stripe.com" "https://js.stripe.com" "https://*.js.stripe.com" "https://link.com" "https://*.link.com"), usb=()',
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
  };
  if (
    request?.headers.has("x-kova-csp-nonce") &&
    headers.get("content-type")?.includes("text/html")
  ) {
    // Never share a nonce-bearing document between visits or principals.
    headers.set("Cache-Control", "private, no-store");
  }
  const documentExportPost =
    request?.method === "POST" && new URL(request.url).pathname === "/api/document-export";
  for (const [name, value] of Object.entries(securityHeaders)) {
    if (name === "Content-Security-Policy") {
      // The byte relay has a fixed sandbox policy stricter than the baseline.
      if (documentExportPost && headers.get(name) === "default-src 'none'; sandbox") continue;
      // Browsers enforce every CSP policy. Keep a sensitive endpoint's tighter
      // policy while also applying the application baseline.
      headers.append(name, value);
    } else if (
      (name === "Referrer-Policy" && headers.get(name) === "no-referrer") ||
      (name === "X-Frame-Options" && headers.get(name) === "DENY")
    ) {
      continue;
    } else {
      headers.set(name, value);
    }
  }
  // All responses reaching this application handler are dynamic, including
  // HTML, server functions, auth, chat streams, customer files, and errors.
  // Built /assets files are served separately by Nitro's static asset layer.
  // Preserve already-strict directives, but never permit shared or browser
  // storage of dynamic application content even when a handler omits headers.
  const cacheControl = (headers.get("Cache-Control") ?? "")
    .toLowerCase()
    .split(",")
    .map((directive) => directive.trim());
  if (!cacheControl.includes("no-store") || cacheControl.includes("public")) {
    headers.set("Cache-Control", "private, no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    const pending = import("@tanstack/react-start/server-entry").then(
      (module) =>
        (module as { default?: ServerEntry }).default ?? (module as unknown as ServerEntry),
    );
    serverEntryPromise = pending;
    void pending.catch(() => {
      if (serverEntryPromise === pending) serverEntryPromise = undefined;
    });
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }

  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return false;
  }

  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) {
    return false;
  }

  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) {
    return response;
  }

  console.error("[server] unhandled SSR response", { status: response.status });
  return brandedErrorResponse();
}

function normalizeStagingIntegrationRequest(request: Request): Request {
  const configuredOrigin = process.env.KOVA_STAGING_PUBLIC_ORIGIN;
  if (process.env.AZURE_ENVIRONMENT !== "staging" || !configuredOrigin) return request;

  const publicOrigin = new URL(configuredOrigin);
  const target = new URL(request.url);
  if (
    publicOrigin.protocol !== "https:" ||
    publicOrigin.origin !== configuredOrigin ||
    target.protocol !== "http:" ||
    target.host !== publicOrigin.host ||
    !target.pathname.startsWith("/api/integrations/") ||
    request.headers.get("x-forwarded-proto") !== "https" ||
    (request.headers.has("host") && request.headers.get("host") !== publicOrigin.host) ||
    (request.headers.has("x-forwarded-host") &&
      request.headers.get("x-forwarded-host") !== publicOrigin.host)
  ) {
    return request;
  }

  target.protocol = "https:";
  return new Request(target, {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
    ...(!["GET", "HEAD"].includes(request.method)
      ? { body: request.body, duplex: "half" as const }
      : {}),
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const rejectedOrigin = enforceAzureProductionOriginBoundary(request);
      if (rejectedOrigin) return hardenResponse(rejectedOrigin);
      request = normalizeStagingIntegrationRequest(normalizeAzureProductionRequest(request));
      // Never trust a caller-supplied nonce. Both CSP layers and SSR receive
      // this fresh, request-local value only when advertising is activated.
      const nonce = withRuntimeBindings(env, () =>
        runtimeEnv("KOVA_ADSENSE_ENABLED") === "true" ? createCspNonce() : undefined,
      );
      const requestHeaders = new Headers(request.headers);
      requestHeaders.delete("x-kova-csp-nonce");
      if (nonce) requestHeaders.set("x-kova-csp-nonce", nonce);
      if (nonce || request.headers.has("x-kova-csp-nonce")) {
        // Nitro supplies a Request-compatible proxy, not an Undici Request.
        // Copy fields explicitly so native Request never probes its private state.
        request = new Request(request.url, {
          method: request.method,
          headers: requestHeaders,
          signal: request.signal,
          ...(!["GET", "HEAD"].includes(request.method)
            ? { body: request.body, duplex: "half" as const }
            : {}),
        });
      }

      if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
        const rejected = rejectCrossSiteRequest(request);
        if (rejected) return hardenResponse(rejected);
      }
      const contentLength = Number(request.headers.get("content-length") ?? "0");
      if (Number.isFinite(contentLength) && contentLength > 16 * 1024 * 1024) {
        return hardenResponse(Response.json({ error: "Request too large" }, { status: 413 }));
      }
      const response = await withRuntimeBindings(env, async () => {
        // The new admission boundary stays dormant until the separately
        // qualified consent migration and UI have been activated.
        if (
          runtimeEnv("KOVA_NATIVE_AI_CONSENT_ENABLED") === "true" ||
          new URL(request.url).pathname === "/api/account/native-ai-consent"
        ) {
          const { nativeAIConsentAdmission, withNativeAIConsentRequest } =
            await import("./lib/native-ai-consent.server");
          const denied = await nativeAIConsentAdmission(request);
          if (denied) return denied;
          const handler = await getServerEntry();
          return withNativeAIConsentRequest(request, () => handler.fetch(request, env, ctx));
        }
        const handler = await getServerEntry();
        return handler.fetch(request, env, ctx);
      });
      return hardenResponse(await normalizeCatastrophicSsrResponse(response), request);
    } catch (error) {
      console.error("[server] request failed", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
      return hardenResponse(brandedErrorResponse());
    }
  },
};
