import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient, type Session, type User } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { evaluateAuthenticatedUser, isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { parseCookieHeader, resolveKovaAuthMode } from "@/lib/kova-auth-contract.mjs";
import { resolveAnonymousClientKey } from "@/lib/chat-ingress.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import {
  BodyReadError,
  readResponseBytesBounded,
  readUtf8BodyBounded,
} from "@/lib/endpoint-reliability.mjs";
import {
  createAppleClientSecret,
  exchangeAppleNativeCredentials,
  revokeAppleRefreshToken,
  type AppleSigning,
} from "@/lib/kova-apple-credentials.server.mjs";

const BINDING = "__Host-kova_apple";
const TTL = 300;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const OPAQUE = /^[A-Za-z0-9_-]{43,128}$/u;
const FAILURE = "Sign in with Apple could not be completed. Please try again.";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const cookie = (value = "") =>
  BINDING +
  "=" +
  value +
  "; Path=/; Max-Age=" +
  (value ? TTL : 0) +
  "; HttpOnly; Secure; SameSite=Strict";

function json(value: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "Referrer-Policy": "no-referrer",
      ...extra,
    },
  });
}
const jsonError = (error: string, status: number) => json({ error }, status);
function finishBinding(response: Response) {
  response.headers.append("Set-Cookie", cookie());
  return response;
}

function encryptionKey() {
  const value = Buffer.from(process.env.CONNECTOR_ENCRYPTION_KEY ?? "", "base64");
  if (value.length !== 32) throw new Error("apple_encryption_unavailable");
  return createHash("sha256").update("kova-native-apple-v1\0").update(value).digest();
}
export function encryptAppleSecret(value: string, purpose: "nonce" | "refresh") {
  if (!value || value.length > 8192) throw new Error("invalid_apple_secret");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from("kova-native-apple-v1:" + purpose));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [
    "apple1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    body.toString("base64url"),
  ].join(".");
}
export function decryptAppleSecret(value: string, purpose: "nonce" | "refresh") {
  if (typeof value !== "string" || value.length > 16384) throw new Error("invalid_apple_secret");
  const parts = value.split(".");
  if (
    parts.length !== 4 ||
    parts[0] !== "apple1" ||
    !parts.slice(1).every((part) => /^[A-Za-z0-9_-]+$/u.test(part))
  )
    throw new Error("invalid_apple_secret");
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("invalid_apple_secret");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAAD(Buffer.from("kova-native-apple-v1:" + purpose));
  decipher.setAuthTag(tag);
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]),
  );
}

export function appleSigning(): AppleSigning {
  const signing = {
    teamId: process.env.KOVA_APPLE_TEAM_ID ?? "",
    keyId: process.env.KOVA_APPLE_KEY_ID ?? "",
    privateKeyPem: process.env.KOVA_APPLE_PRIVATE_KEY_PEM ?? "",
  };
  createAppleClientSecret(signing);
  return signing;
}
type Configuration = { signing: AppleSigning; origin: string; url: string; key: string };
function configured(): Configuration | null {
  if (
    process.env.KOVA_APPLE_AUTH_ENABLED !== "true" ||
    resolveKovaAuthMode() !== "supabase" ||
    (process.env.KOVA_APPLE_REVOCATION_WORKER_SECRET?.length ?? 0) < 32
  )
    return null;
  const origin = process.env.KOVA_APPLE_PUBLIC_ORIGIN ?? "";
  const url = process.env.SUPABASE_URL ?? "";
  if (
    new URL(origin).protocol !== "https:" ||
    new URL(origin).origin !== origin ||
    new URL(url).protocol !== "https:" ||
    new URL(url).origin !== url
  )
    throw new Error("apple_origin_unavailable");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
  if (!key || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("apple_auth_unavailable");
  encryptionKey();
  return { signing: appleSigning(), origin, url, key };
}

class AppleStoreError extends Error {
  constructor(readonly code: string | null = null) {
    super("apple_store_unavailable");
  }
}
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const result = await supabaseAdmin
    .rpc(name as never, args as never)
    .abortSignal(AbortSignal.timeout(10_000));
  if (result.error) throw new AppleStoreError(result.error.code ?? null);
  return result.data as T;
}
function oneRow<T>(value: unknown): T {
  if (!Array.isArray(value) || value.length !== 1 || !value[0]) throw new AppleStoreError();
  return value[0] as T;
}
async function boundedFetch(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, {
    ...init,
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(10_000), ...(init?.signal ? [init.signal] : [])]),
  });
  const body = await readResponseBytesBounded(response, 64 * 1024, { timeoutMs: 5000 });
  return new Response(response.status === 204 ? null : new Uint8Array(body), {
    status: response.status,
    headers: response.headers,
  });
}
function hostedClient(config: Configuration, administrative = false) {
  return createClient(
    config.url,
    administrative ? process.env.SUPABASE_SERVICE_ROLE_KEY! : config.key,
    {
      global: { fetch: boundedFetch },
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
async function available(config: Configuration) {
  const [response, databaseReady] = await Promise.all([
    boundedFetch(config.url + "/auth/v1/settings", {
      headers: { apikey: config.key, Accept: "application/json" },
    }),
    rpc<unknown>("kova_auth_apple_ready", {}),
  ]);
  if (!response.ok || databaseReady !== true) return false;
  const settings = await response.json();
  return settings?.external?.apple === true;
}

async function mutationGuard(request: Request): Promise<Configuration | Response> {
  if (request.method !== "POST") return jsonError("Method not allowed.", 405);
  try {
    const config = configured();
    if (!config) return jsonError("Sign in with Apple is unavailable.", 503);
    if (
      request.headers.get("origin") !== config.origin ||
      isCrossSiteMutation(request, config.origin)
    )
      return jsonError("Forbidden.", 403);
    // This endpoint never links or replaces a supplied authenticated session.
    // The browser also checks its local hosted session before starting/adopting.
    if (request.headers.has("authorization")) return jsonError("Sign out before continuing.", 409);
    return config;
  } catch {
    return jsonError("Sign in with Apple is temporarily unavailable.", 503);
  }
}
async function limited(request: Request, action: string) {
  try {
    const result = await consumeApplicationRateLimit({
      identity: resolveAnonymousClientKey(request.headers),
      action,
      limit: 20,
      windowSeconds: 900,
    });
    if (result.allowed) return null;
    return json(
      {
        error:
          result.status === "limited"
            ? "Too many attempts. Please try again later."
            : "Request protection is temporarily unavailable.",
      },
      result.status === "limited" ? 429 : 503,
      { "Retry-After": String(result.retryAfter ?? 60) },
    );
  } catch {
    return jsonError("Request protection is temporarily unavailable.", 503);
  }
}
async function readBody(
  request: Request,
  maxBytes: number,
): Promise<Record<string, unknown> | Response> {
  if (
    request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !==
    "application/json"
  )
    return jsonError("Content-Type must be application/json.", 415);
  try {
    const body = JSON.parse(await readUtf8BodyBounded(request, maxBytes));
    if (!body || typeof body !== "object" || Array.isArray(body))
      return jsonError("Invalid request.", 400);
    return body;
  } catch (error) {
    return jsonError("Invalid request.", error instanceof BodyReadError ? error.status : 400);
  }
}

export async function handleAppleAvailability(request: Request) {
  if (request.method !== "GET") return jsonError("Method not allowed.", 405);
  try {
    const config = configured();
    return json({ available: config !== null && (await available(config)) });
  } catch {
    return json({ available: false });
  }
}
export async function handleAppleOptions(request: Request) {
  const config = await mutationGuard(request);
  if (config instanceof Response) return config;
  const limit = await limited(request, "kova_apple_options");
  if (limit) return limit;
  const body = await readBody(request, 256);
  if (body instanceof Response) return body;
  if (Object.keys(body).length) return jsonError("Invalid request.", 400);
  try {
    if (!(await available(config))) return jsonError("Sign in with Apple is unavailable.", 503);
    const challenge = token();
    const browser = token();
    const rawNonce = token();
    // Supabase compares SHA256(raw nonce) to Apple's nonce claim. Native uses
    // this returned digest unchanged; only the encrypted raw nonce stays here.
    const nonce = hash(rawNonce);
    const expiresAt = new Date(Date.now() + TTL * 1000).toISOString();
    const saved = await rpc<unknown>("kova_auth_create_apple_challenge", {
      p_challenge_digest_hex: hash(challenge),
      p_browser_digest_hex: hash(browser),
      p_nonce_digest_hex: hash(nonce),
      p_nonce_envelope: encryptAppleSecret(rawNonce, "nonce"),
      p_expires_at: expiresAt,
    });
    if (saved !== true) throw new AppleStoreError();
    const response = json({ challenge, nonce, expiresAt });
    response.headers.append("Set-Cookie", cookie(browser));
    return response;
  } catch {
    return jsonError("Sign in with Apple is temporarily unavailable.", 503);
  }
}

function safeSession(session: Session, user: User) {
  // Do not pass provider_token, provider_refresh_token, or arbitrary metadata.
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    token_type: session.token_type,
    expires_in: session.expires_in,
    expires_at: session.expires_at,
    user: {
      id: user.id,
      aud: user.aud,
      role: user.role,
      email: user.email,
      email_confirmed_at: user.email_confirmed_at,
      confirmed_at: user.confirmed_at,
      created_at: user.created_at,
      updated_at: user.updated_at,
      app_metadata: { provider: "apple" },
      user_metadata: {},
    },
  };
}

export async function handleAppleVerify(request: Request) {
  const config = await mutationGuard(request);
  if (config instanceof Response) return config;
  const limit = await limited(request, "kova_apple_verify");
  if (limit) return limit;
  const body = await readBody(request, 24 * 1024);
  if (body instanceof Response) return body;
  if (
    Object.keys(body).some(
      (key) => !["challenge", "identityToken", "authorizationCode", "displayName"].includes(key),
    ) ||
    typeof body.challenge !== "string" ||
    !OPAQUE.test(body.challenge) ||
    typeof body.identityToken !== "string" ||
    body.identityToken.length > 16_384 ||
    typeof body.authorizationCode !== "string" ||
    body.authorizationCode.length > 4096 ||
    (body.displayName !== undefined &&
      (typeof body.displayName !== "string" ||
        !body.displayName.trim() ||
        body.displayName.length > 120 ||
        /[\p{Cc}\p{Cs}]/u.test(body.displayName)))
  )
    return jsonError("Invalid request.", 400);
  let issuedAccessToken: string | null = null;
  let challengeDigest: string | null = null;
  let exchangedRefresh: string | null = null;
  let credentialsStaged = false;
  try {
    const browser = parseCookieHeader(request.headers.get("cookie")).get(BINDING) ?? "";
    if (!OPAQUE.test(browser)) throw new Error("apple_browser_binding_invalid");
    challengeDigest = hash(body.challenge);
    const challenge = oneRow<{ nonce_digest_hex: string; nonce_envelope: string }>(
      await rpc<unknown>("kova_auth_consume_apple_challenge", {
        p_challenge_digest_hex: challengeDigest,
        p_browser_digest_hex: hash(browser),
      }),
    );
    const rawNonce = decryptAppleSecret(challenge.nonce_envelope, "nonce");
    if (!OPAQUE.test(rawNonce) || hash(hash(rawNonce)) !== challenge.nonce_digest_hex)
      throw new Error("apple_nonce_invalid");
    const credentials = await exchangeAppleNativeCredentials({
      identityToken: body.identityToken,
      authorizationCode: body.authorizationCode,
      expectedNonceDigest: challenge.nonce_digest_hex,
      signing: config.signing,
    });
    exchangedRefresh = credentials.refreshToken;
    const refreshEnvelope = encryptAppleSecret(credentials.refreshToken, "refresh");
    if (
      (await rpc<unknown>("kova_auth_stage_apple_credentials", {
        p_challenge_digest_hex: challengeDigest,
        p_provider_subject: credentials.identity.subject,
        p_refresh_envelope: refreshEnvelope,
      })) !== true
    )
      throw new AppleStoreError();
    credentialsStaged = true;
    const target = oneRow<{ account_id: string | null }>(
      await rpc<unknown>("kova_auth_check_apple_target", {
        p_provider_subject: credentials.identity.subject,
        p_email: credentials.identity.emailVerified ? credentials.identity.email : null,
      }),
    );
    if (
      target.account_id !== null &&
      (typeof target.account_id !== "string" || !UUID.test(target.account_id))
    )
      throw new AppleStoreError();
    const client = hostedClient(config);
    const signedIn = await client.auth.signInWithIdToken({
      provider: "apple",
      token: body.identityToken,
      nonce: rawNonce,
    });
    const session = signedIn.data?.session;
    // Capture only a bounded candidate for best-effort local revocation on any
    // later rejection. Never invalidate other devices' existing sessions.
    if (typeof session?.access_token === "string" && session.access_token.length <= 16_384)
      issuedAccessToken = session.access_token;
    if (
      signedIn.error ||
      !session ||
      !issuedAccessToken ||
      session.token_type !== "bearer" ||
      typeof session.refresh_token !== "string" ||
      !/^[\x21-\x7e]{1,8192}$/u.test(session.refresh_token) ||
      !Number.isSafeInteger(session.expires_in) ||
      session.expires_in <= 0 ||
      !Number.isSafeInteger(session.expires_at) ||
      session.expires_at! <= Date.now() / 1000 ||
      !session.user ||
      !UUID.test(session.user.id)
    )
      throw new Error("apple_hosted_session_invalid");
    const [{ data: userData, error: userError }, { data: claimsData, error: claimsError }] =
      await Promise.all([
        client.auth.getUser(session.access_token),
        client.auth.getClaims(session.access_token),
      ]);
    const user = userData?.user;
    const claims = claimsData?.claims;
    if (
      userError ||
      claimsError ||
      !user ||
      !claims ||
      user.id !== session.user.id ||
      (target.account_id !== null && target.account_id !== user.id) ||
      claims.sub !== user.id ||
      claims.iss !== config.url + "/auth/v1" ||
      claims.aud !== "authenticated" ||
      claims.role !== "authenticated" ||
      Object.hasOwn(claims, "kova_auth") ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp !== session.expires_at ||
      !Number.isSafeInteger(claims.iat) ||
      claims.exp <= claims.iat ||
      claims.iat > Date.now() / 1000 + 60 ||
      !UUID.test(String(claims.session_id ?? "")) ||
      !["aal1", "aal2"].includes(String(claims.aal)) ||
      !Array.isArray(user.identities) ||
      user.identities.filter(
        (identity) =>
          identity.provider === "apple" &&
          identity.user_id === user.id &&
          identity.identity_data?.sub === credentials.identity.subject,
      ).length !== 1
    )
      throw new Error("apple_hosted_identity_invalid");
    const access = evaluateAuthenticatedUser(user, claims);
    const mfaRequired = !access.ok && access.code === "mfa_required";
    if ((!access.ok && !mfaRequired) || !(user.email_confirmed_at || user.confirmed_at))
      throw new Error("apple_hosted_account_unavailable");
    const saved = await rpc<unknown>("kova_auth_finish_apple", {
      p_challenge_digest_hex: challengeDigest,
      p_user_id: user.id,
      p_provider_subject: credentials.identity.subject,
      p_refresh_envelope: refreshEnvelope,
    });
    if (saved !== true) throw new AppleStoreError();
    if (!mfaRequired && typeof body.displayName === "string" && !user.user_metadata?.full_name) {
      // Apple supplies a display name only on first consent. Failure to save
      // optional profile text must not change the verified account authority.
      await client.auth
        .updateUser({ data: { full_name: body.displayName.trim() } })
        .catch(() => undefined);
    }
    return finishBinding(
      json({ authProvider: "supabase", session: safeSession(session, user), mfaRequired }),
    );
  } catch (error) {
    if (issuedAccessToken) {
      try {
        const result = await hostedClient(config, true).auth.admin.signOut(
          issuedAccessToken,
          "local",
        );
        if (result.error) {
          console.warn("[apple-auth] Unreturned hosted session cleanup remains unconfirmed");
        }
      } catch {
        // The unreturned bearer/refresh credentials remain inaccessible to the
        // caller; do not falsely claim remote cleanup or expose provider errors.
        console.warn("[apple-auth] Unreturned hosted session cleanup remains unconfirmed");
      }
    }
    if (challengeDigest && credentialsStaged) {
      try {
        // A false result means finish already committed. Do not revoke its
        // retained credential merely because its transport reply was lost.
        await rpc<unknown>("kova_auth_reject_apple_challenge", {
          p_challenge_digest_hex: challengeDigest,
        });
      } catch {
        /* The staged credential remains durable for the retry worker. */
      }
    } else if (exchangedRefresh) {
      try {
        // Persistence was never confirmed; do not contact hosted Auth without
        // it. Revoke the newly exchanged grant if Apple's endpoint is reachable.
        await revokeAppleRefreshToken({ refreshToken: exchangedRefresh, signing: config.signing });
      } catch {
        /* No hosted session or account was issued on this path. */
      }
    }
    const conflict = error instanceof AppleStoreError && error.code === "KVA02";
    return finishBinding(
      jsonError(
        conflict
          ? "That email already belongs to an account. Sign in using its existing method."
          : FAILURE,
        conflict ? 409 : 401,
      ),
    );
  }
}

export async function runAppleRevocationBatch(signal: AbortSignal) {
  const signing = appleSigning();
  let revoked = 0;
  for (let index = 0; index < 3; index++) {
    signal.throwIfAborted();
    const leaseId = randomUUID();
    const rows = await rpc<Array<{ id: string; refresh_envelope: string }>>(
      "kova_auth_claim_apple_revocation",
      { p_lease_id: leaseId },
    );
    if (!rows.length) break;
    if (rows.length !== 1) throw new Error("invalid_apple_revocation_claim");
    const row = rows[0];
    let success = false;
    try {
      await revokeAppleRefreshToken({
        refreshToken: decryptAppleSecret(row.refresh_envelope, "refresh"),
        signing,
        fetchImpl: (url, options) =>
          fetch(url, {
            ...options,
            signal: AbortSignal.any([signal, options?.signal ?? AbortSignal.timeout(10000)]),
          }),
      });
      success = true;
    } catch {
      /* Keep only encrypted material for retry. */
    }
    if (
      (await rpc<unknown>("kova_auth_ack_apple_revocation", {
        p_id: row.id,
        p_lease_id: leaseId,
        p_revoked: success,
      })) !== true
    )
      throw new Error("apple_revocation_ack_unconfirmed");
    if (success) revoked++;
  }
  return { revoked };
}
