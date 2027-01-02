// Signed Supabase Auth hook. Supabase owns OTP generation, expiry, and verification.
// The delivery provider must never issue or verify a second independent code.
const encoder = new TextEncoder();
const MAX_BODY = 16_384;
const PHONE = /^\+?[1-9]\d{7,14}$/u;
const CODE = /^\d{6,10}$/u;

function normalizeDestination(value) {
  return typeof value === "string" && PHONE.test(value) ? "+" + value.replace(/^\+/u, "") : "";
}

// Supabase Auth sends the intended recipient in sms.phone. While changing a
// number, user.phone is the OLD number and user.new_phone is the pending one.
// A pending change can coexist with an OTP login on the current number.
function signedDestination(user, sms) {
  const current = normalizeDestination(user?.phone);
  const pending = normalizeDestination(user?.new_phone);
  if ((user?.phone && !current) || (user?.new_phone && !pending)) return "";
  const confirmed = current && user?.phone_confirmed_at ? current : "";
  if (sms && Object.hasOwn(sms, "phone")) {
    const recipient = normalizeDestination(sms.phone);
    return recipient && (recipient === confirmed || recipient === pending) ? recipient : "";
  }
  // Older hook versions omit sms.phone. Never guess between two numbers.
  if (pending && current && current !== pending) return "";
  return pending || confirmed;
}

function json(status, message) {
  return new Response(message ? JSON.stringify({ error: { http_code: status, message } }) : "{}", {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function hmacKey(secret) {
  if (!secret?.startsWith("v1,whsec_")) throw new Error("hook_not_configured");
  const bytes = Uint8Array.from(atob(secret.slice("v1,whsec_".length)), (c) => c.charCodeAt(0));
  if (bytes.length < 24) throw new Error("hook_not_configured");
  return crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

async function hash(key, value) {
  return Array.from(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
}

async function readBounded(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("empty_body");
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new Error("oversize");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function handleSmsHook(
  request,
  { secret, apiKey, reserve, fetchImpl = fetch, now = Date.now },
) {
  if (request.method !== "POST") return json(405, "Method not allowed.");
  if (!secret || !apiKey) return json(503, "SMS is unavailable.");
  try {
    const id = request.headers.get("webhook-id");
    const timestamp = request.headers.get("webhook-timestamp");
    const signatures = request.headers.get("webhook-signature");
    if (
      !id ||
      id.length > 256 ||
      !timestamp ||
      !/^\d{1,12}$/u.test(timestamp) ||
      Math.abs(now() / 1000 - Number(timestamp)) > 300 ||
      !signatures ||
      signatures.length > 2048
    )
      return json(401, "Invalid webhook.");
    const raw = await readBounded(request);
    const key = await hmacKey(secret);
    const signed = encoder.encode(`${id}.${timestamp}.${raw}`);
    let valid = false;
    for (const signature of signatures.split(" ")) {
      if (!signature.startsWith("v1,")) continue;
      try {
        const value = Uint8Array.from(atob(signature.slice(3)), (c) => c.charCodeAt(0));
        if (await crypto.subtle.verify("HMAC", key, value, signed)) {
          valid = true;
          break;
        }
      } catch {
        /* invalid signature */
      }
    }
    if (!valid) return json(401, "Invalid webhook.");
    const payload = JSON.parse(raw);
    const user = payload?.user;
    const to = signedDestination(user, payload?.sms);
    const otp = payload?.sms?.otp;
    // Do not turn the hosted phone provider into a path to unauthenticated,
    // phone-only accounts. Only previously email-verified accounts qualify.
    if (
      typeof user?.email !== "string" ||
      !user.email ||
      !user.email_confirmed_at ||
      user.is_anonymous === true ||
      !to ||
      typeof otp !== "string" ||
      !CODE.test(otp)
    )
      return json(400, "SMS unavailable for this account.");
    const admitted = await reserve(
      await hash(key, `request:${id}`),
      await hash(key, `destination:${to}`),
    );
    if (admitted !== true) return json(429, "SMS limit reached. Use another sign-in method.");
    // No retries or fallback to paid channels. Never log provider bodies/OTP/phone.
    const result = await fetchImpl("https://api.contiguity.com/send/text", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        to,
        message: `Your KovaGPT verification code is ${otp}. Do not share this code.`,
      }),
    });
    if (!result.ok)
      return json(
        result.status === 429 || result.status === 402 ? 429 : 503,
        "SMS is unavailable. Use another sign-in method.",
      );
    const receipt = await result.json();
    if (
      receipt?.object !== "response" ||
      typeof receipt?.data?.message_id !== "string" ||
      !receipt.data.message_id.trim() ||
      receipt?.data?.delivery?.status !== "queued"
    )
      return json(503, "SMS delivery could not be requested.");
    return json(200);
  } catch {
    return json(503, "SMS is unavailable. Use another sign-in method.");
  }
}
