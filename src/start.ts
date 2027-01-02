import { createStart, createMiddleware } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

import { adSenseCsp } from "./lib/adsense-csp.mjs";
import { renderErrorPage } from "./lib/error-page";
import { rejectCrossSiteRequest } from "./lib/http-security.server";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // Location is an explicit, user-triggered feature in Settings and Summary.
  // Same-origin microphone use still requires explicit browser permission.
  "Permissions-Policy":
    'camera=(self), geolocation=(self), microphone=(self), payment=(self "https://checkout.stripe.com" "https://js.stripe.com" "https://*.js.stripe.com" "https://link.com" "https://*.link.com")',
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "Content-Security-Policy": [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self' https://checkout.stripe.com",
    "script-src 'self' 'unsafe-inline' https://checkout.stripe.com https://js.stripe.com https://*.js.stripe.com https://cdn.plaid.com/link/v2/stable/link-initialize.js https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' wss://api.elevenlabs.io https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://checkout.stripe.com https://link.com https://*.link.com https://tiles.openfreemap.org https://server.arcgisonline.com https://s3.amazonaws.com https://production.plaid.com https://gibs.earthdata.nasa.gov https://challenges.cloudflare.com",
    "frame-src https://checkout.stripe.com https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com https://cdn.plaid.com https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    "media-src 'self' blob: https:",
    "upgrade-insecure-requests",
  ].join("; "),
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Origin-Agent-Cluster": "?1",
};

function applySecurityHeaders(res: Response, request: Request): Response {
  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key))
      headers.set(
        key,
        key === "Content-Security-Policy"
          ? adSenseCsp(value, request.headers.get("x-kova-csp-nonce"))
          : value,
      );
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

const errorMiddleware = createMiddleware().server(async ({ next, request }) => {
  try {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      const rejected = rejectCrossSiteRequest(request);
      if (rejected) return applySecurityHeaders(rejected, request);
    }
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > 16 * 1024 * 1024) {
      return applySecurityHeaders(
        Response.json({ error: "Request too large" }, { status: 413 }),
        request,
      );
    }
    const result = await next();
    const contextResult = result as { response?: Response };
    const maybeResponse = contextResult.response;
    if (maybeResponse instanceof Response) {
      contextResult.response = applySecurityHeaders(maybeResponse, request);
    }
    return result;
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error("[start] request failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return applySecurityHeaders(
      new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
      request,
    );
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware],
  functionMiddleware: [attachSupabaseAuth],
}));
