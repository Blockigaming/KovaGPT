import { createHmac, timingSafeEqual } from "node:crypto";
import { BodyReadError, readResponseBytesBounded } from "./endpoint-reliability.mjs";

const REQUEST_SUBJECT =
  /^KovaGPT Enterprise request ([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu;
const DELIVERED = new Set(["email.delivered", "email.opened", "email.clicked"]);
const FAILED = new Set(["email.bounced", "email.failed", "email.complained", "email.suppressed"]);
const MAX_BODY_BYTES = 16384;
const MAX_SKEW_MS = 300_000;

export function configuredEnterpriseDeliverySecret(value) {
  const base64 =
    typeof value === "string" && /^whsec_([A-Za-z0-9+/]{22,172}={0,2})$/u.exec(value)?.[1];
  if (!base64) return null;
  const key = Buffer.from(base64, "base64");
  if (
    key.length < 16 ||
    key.length > 128 ||
    key.toString("base64").replace(/=+$/u, "") !== base64.replace(/=+$/u, "")
  )
    return null;
  return key;
}

function validSignature(headers, raw, key, now) {
  const id = headers.get("svix-id") ?? "";
  const timestamp = headers.get("svix-timestamp") ?? "";
  const signatures = headers.get("svix-signature") ?? "";
  if (
    !/^[\w-]{1,160}$/u.test(id) ||
    !/^\d{1,12}$/u.test(timestamp) ||
    Math.abs(now - Number(timestamp) * 1000) > MAX_SKEW_MS ||
    signatures.length > 1024
  )
    return false;
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.`, "utf8")
    .update(raw)
    .digest();
  return signatures.split(/\s+/u).some((signature) => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/u.test(signature)) return false;
    return timingSafeEqual(expected, Buffer.from(signature.slice(3), "base64"));
  });
}

export async function receiveEnterpriseDelivery(request, { secret, record, now = Date.now }) {
  const respond = (status, code) =>
    Response.json(code ? { ok: false, error: code } : { ok: true }, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  const key = configuredEnterpriseDeliverySecret(secret);
  if (!key) return respond(503, "enterprise_delivery_disabled");
  let raw;
  try {
    raw = await readResponseBytesBounded(request, MAX_BODY_BYTES, { signal: request.signal });
  } catch (error) {
    return respond(
      error instanceof BodyReadError && error.status === 413 ? 413 : 400,
      "invalid_event_body",
    );
  }
  const receivedAt = now();
  if (!validSignature(request.headers, raw, key, receivedAt))
    return respond(401, "invalid_event_signature");
  let event;
  try {
    event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return respond(400, "invalid_event_body");
  }
  const { type, data } = event ?? {};
  const requestId = typeof data?.subject === "string" && REQUEST_SUBJECT.exec(data.subject)?.[1];
  const sender =
    typeof data?.from === "string" &&
    /^(?:noreply@kovagpt\.com|KovaGPT <noreply@kovagpt\.com>)$/iu.test(data.from);
  if (
    !requestId ||
    !sender ||
    !Array.isArray(data.to) ||
    data.to.length !== 1 ||
    data.to[0] !== "developer@kovagpt.com" ||
    typeof data.email_id !== "string" ||
    !/^[a-zA-Z0-9_-]{8,100}$/u.test(data.email_id) ||
    (!DELIVERED.has(type) && !FAILED.has(type))
  )
    return respond(200);
  try {
    await record({
      requestId,
      providerId: data.email_id,
      deliveredAt: DELIVERED.has(type) ? new Date(receivedAt).toISOString() : null,
      errorCode: FAILED.has(type) ? `provider_${type.slice(6)}` : null,
    });
    return respond(200);
  } catch {
    return respond(503, "enterprise_delivery_pending");
  }
}
