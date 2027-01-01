import { isCrossSiteMutation } from "./auth-security.mjs";
import { BodyReadError, readUtf8BodyBounded } from "./endpoint-reliability.mjs";
import { recordAccountLifecycleNotification } from "./account-email-lifecycle.server.mjs";
import {
  readAccountPolicy,
  scheduleAccountPolicyDeletion,
  recoverAccountPolicy,
  requestImmediateAccountPolicyDeletion,
} from "./account-lifecycle-policy.mjs";

function json(value, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

/** A newly refreshed token is not a fresh authentication. Use signed AMR
 * timestamps supplied by the same verified Supabase caller, not iat or a
 * browser-supplied timestamp. Require fresh second-factor evidence for AAL2. */
export function freshAccountDeletionAuthentication(claims, userId, now = Date.now()) {
  if (
    claims?.sub !== userId ||
    !Array.isArray(claims.amr) ||
    !["aal1", "aal2"].includes(claims.aal)
  )
    return null;
  const methods =
    claims.aal === "aal2"
      ? new Set(["totp"])
      : new Set(["password", "oauth", "otp", "magiclink", "sso/saml"]);
  const times = claims.amr
    .filter((entry) => entry && methods.has(entry.method) && Number.isSafeInteger(entry.timestamp))
    .map((entry) => entry.timestamp * 1000)
    .filter(
      (stamp) => Number.isSafeInteger(stamp) && now - stamp <= 5 * 60_000 && stamp - now <= 30_000,
    );
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/** Scheduling/recovery never receives a cleanup callback or Stripe client. */
export function makeAccountLifecycleHandlers({
  authenticate,
  immediateDeletionEnabled = () =>
    process.env.KOVA_SELF_SERVICE_IMMEDIATE_DELETION_ENABLED === "true",
}) {
  async function handler(request, action) {
    if (action !== "status" && isCrossSiteMutation(request))
      return json({ error: "Cross-site account changes are not allowed." }, 403);
    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
    if (request.headers.get("X-Kova-Expected-User") !== auth.userId)
      return json({ error: "Your account changed. Reload and retry." }, 409);
    // Current launch authority remains Supabase. Do not silently modify the
    // separately owned, unaccepted self-hosted Auth lifecycle contract.
    if (auth.authProvider !== "supabase")
      return json(
        { error: "Account recovery is unavailable for this authentication provider." },
        503,
      );
    if (action !== "status") {
      const media = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (media !== "application/json")
        return json({ error: "Content-Type must be application/json." }, 415);
      let body;
      try {
        body = JSON.parse(await readUtf8BodyBounded(request, 1024));
      } catch (error) {
        return json(
          { error: "Invalid request body." },
          error instanceof BodyReadError ? error.status : 400,
        );
      }
      if (action === "immediate") {
        if (!immediateDeletionEnabled())
          return json({ error: "Immediate deletion is not available." }, 404);
        if (
          !body ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          Object.keys(body).length !== 1 ||
          body.confirmation !== "DELETE NOW"
        )
          return json({ error: "Type DELETE NOW to confirm immediate deletion." }, 400);
        const authenticatedAt = freshAccountDeletionAuthentication(auth.claims, auth.userId);
        if (!authenticatedAt)
          return json(
            {
              error: "Sign in again to this same account before requesting immediate deletion.",
              code: "recent_authentication_required",
            },
            403,
          );
        try {
          const state = await requestImmediateAccountPolicyDeletion(
            auth.supabaseAdmin,
            auth.userId,
            authenticatedAt,
          );
          return json({ ...state, accountId: auth.userId, billingChanged: false }, 202);
        } catch {
          return json(
            {
              error: "Immediate deletion status could not be verified. Check account status.",
              code: "account_policy_unavailable",
              state: "unknown",
            },
            503,
          );
        }
      }
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        (action === "schedule" ? body.confirmation !== "DELETE" : body.action !== "recover")
      )
        return json(
          {
            error:
              action === "schedule"
                ? "Type DELETE to confirm scheduling."
                : "Explicit recovery is required.",
          },
          400,
        );
    }
    try {
      let previous;
      if (action === "recover") {
        try {
          previous = await readAccountPolicy(auth.supabaseAdmin, auth.userId);
        } catch {
          /* Recovery itself remains available; report notification uncertainty below. */
        }
      }
      const state =
        action === "status"
          ? await readAccountPolicy(auth.supabaseAdmin, auth.userId)
          : action === "schedule"
            ? await scheduleAccountPolicyDeletion(auth.supabaseAdmin, auth.userId)
            : await recoverAccountPolicy(auth.supabaseAdmin, auth.userId);
      let emailNotification;
      if (action === "schedule" && state.state === "scheduled") {
        try {
          const current = await readAccountPolicy(auth.supabaseAdmin, auth.userId);
          emailNotification =
            current.state === "scheduled" && current.scheduledAt === state.scheduledAt
              ? await recordAccountLifecycleNotification(
                  auth.supabaseAdmin,
                  auth.userId,
                  "account_deletion_scheduled",
                  state,
                )
              : "not_applicable";
        } catch {
          emailNotification = "unconfirmed";
        }
      } else if (action === "recover") {
        emailNotification =
          previous?.state === "active"
            ? "not_applicable"
            : await recordAccountLifecycleNotification(
                auth.supabaseAdmin,
                auth.userId,
                "account_recovered",
                previous,
              );
      }
      return json(
        {
          ...state,
          billingChanged: false,
          accountId: auth.userId,
          ...(emailNotification ? { emailNotification } : {}),
          ...(immediateDeletionEnabled() ? { immediateDeletionAvailable: true } : {}),
        },
        action === "schedule" ? 202 : 200,
      );
    } catch {
      return json(
        {
          error:
            action === "recover"
              ? "Recovery could not be verified; the deadline may have passed. Check account status."
              : "Account status could not be verified. No completion is claimed.",
          code: "account_policy_unavailable",
          state: "unknown",
        },
        action === "recover" ? 409 : 503,
      );
    }
  }
  return {
    GET: ({ request }) => handler(request, "status"),
    DELETE: ({ request }) => handler(request, "schedule"),
    POST: ({ request }) => handler(request, "immediate"),
    PATCH: ({ request }) => handler(request, "recover"),
  };
}
