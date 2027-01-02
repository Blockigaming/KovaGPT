// Only the Supabase-authenticated server exchange can call this function.
// No session tokens are issued here. Supabase Auth owns identity and native MFA.
const encoder = new TextEncoder();
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
const digest = async (value) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
function sixDigits() {
  const a = new Uint32Array(1);
  do {
    crypto.getRandomValues(a);
  } while (a[0] >= 4294000000);
  return String(a[0] % 1000000).padStart(6, "0");
}
function json(status, data = { ok: false }) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}
async function signingKey(secret) {
  if (!secret?.startsWith("v1,whsec_")) throw new Error("unavailable");
  const key = Uint8Array.from(atob(secret.slice(9)), (c) => c.charCodeAt(0));
  if (key.length < 24) throw new Error("unavailable");
  return crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
const sign = async (key, message) =>
  hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));

export async function verifyHosted(
  request,
  { serviceKey, secret, apiKey, rpc, fetchImpl = fetch },
) {
  if (request.method !== "POST") return json(405);
  if (
    !serviceKey ||
    request.headers.get("authorization") !== "Bearer " + serviceKey ||
    request.headers.get("apikey") !== serviceKey
  )
    return json(401);
  try {
    const { user, session, action, id, code } = await request.json();
    if (
      typeof user !== "string" ||
      !uuid.test(user) ||
      typeof session !== "string" ||
      !uuid.test(session)
    )
      return json(400);
    const call = (name, input = {}) =>
      rpc("kova_hosted_verification", {
        p_user: user,
        p_session: session,
        p_action: name,
        p_input: input,
      });
    const done = async (name, input = {}, payload = {}) =>
      (await call(name, input))?.ok === true ? json(200, { ok: true, ...payload }) : json(403);
    const hasId = typeof id === "string" && uuid.test(id);
    const numeric = typeof code === "string" && /^\d{6}$/u.test(code);
    switch (action) {
      case "status": {
        const state = await call("status");
        if (
          state?.ok !== true ||
          typeof state.enabled !== "boolean" ||
          typeof state.required !== "boolean"
        )
          return json(403);
        const {
          enabled,
          required,
          trusted,
          sms,
          remaining,
          maskedPhone,
          pending,
          devices,
          fresh,
          canManage,
        } = state;
        return json(200, {
          ok: true,
          enabled,
          required,
          trusted,
          sms,
          remaining,
          maskedPhone,
          pending,
          devices,
          fresh,
          canManage,
        });
      }
      case "enable":
      case "rotate": {
        const codes = Array.from({ length: 8 }, () =>
          hex(crypto.getRandomValues(new Uint8Array(16))),
        );
        const hashes = await Promise.all(codes.map(digest));
        return await done(action, { hashes }, { codes });
      }
      case "disable":
      case "trust":
        return await done(action);
      case "revoke":
      case "deny":
        return hasId ? await done(action, { id }) : json(400);
      case "request": {
        const match = sixDigits();
        const result = await call(action, { hash: await digest(match) });
        return result?.ok === true && uuid.test(result.id)
          ? json(200, { ok: true, id: result.id, code: match })
          : json(403);
      }
      case "approve":
      case "check":
        return hasId && numeric ? await done(action, { id, hash: await digest(code) }) : json(400);
      case "recover": {
        const normalized =
          typeof code === "string" ? code.replace(/[\s-]/gu, "").toLowerCase() : "";
        return /^[a-f0-9]{32}$/u.test(normalized)
          ? await done(action, { hash: await digest(normalized) })
          : json(400);
      }
      case "send":
      case "verify": {
        if (action === "verify" && !numeric) return json(400);
        if (!apiKey || !secret) return json(503);
        const key = await signingKey(secret);
        const otp = action === "send" ? sixDigits() : code;
        const hash = await sign(key, "hosted-sms:" + user + ":" + session + ":" + otp);
        if (action === "verify") return await done(action, { hash });
        const candidate = await call("send", { hash });
        if (
          candidate?.ok !== true ||
          typeof candidate.phone !== "string" ||
          !/^\+?[1-9]\d{7,14}$/u.test(candidate.phone)
        )
          return json(403);
        const to = "+" + candidate.phone.replace(/^\+/u, "");
        // Use the same keyed destination and hard delivery budget as the Auth SMS hook.
        const reserved = await rpc("kova_reserve_sms_delivery", {
          p_request_hash: await sign(key, "request:hosted:" + crypto.randomUUID()),
          p_destination_hash: await sign(key, "destination:" + to),
        });
        if (reserved !== true) return json(429);
        const sent = await fetchImpl("https://api.contiguity.com/send/text", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(2500),
          headers: { authorization: "Bearer " + apiKey, "content-type": "application/json" },
          body: JSON.stringify({
            to,
            message:
              "Your KovaGPT sign-in verification code is " + otp + ". Do not share this code.",
          }),
        });
        if (!sent.ok) return json(sent.status === 402 || sent.status === 429 ? 429 : 503);
        const response = await sent.json();
        if (
          response?.object !== "response" ||
          typeof response?.data?.message_id !== "string" ||
          !response.data.message_id.trim() ||
          response?.data?.delivery?.status !== "queued"
        )
          return json(503);
        return await done("queued", { hash });
      }
      default:
        return json(400);
    }
  } catch {
    return json(503);
  }
}
