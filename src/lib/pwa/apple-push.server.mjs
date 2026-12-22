import { createHash, createPrivateKey, randomUUID, sign } from "node:crypto";
import { connect } from "node:http2";

const topic = "com.kovagpt.chat";
const identifier = /^[A-Z0-9]{10}$/u;
let cachedAuthorization = null;

export function normalizeApplePushToken(value) {
  // APNs tokens are opaque and their length can change. Bound the input without
  // assuming that every token is the historical 32-byte representation.
  if (typeof value !== "string" || !/^(?:[a-f0-9]{2}){16,256}$/u.test(value))
    throw new Error("apple_push_invalid_token");
  return value;
}

export function applePushConfiguration(input) {
  if (
    input?.enabled !== "true" ||
    !identifier.test(input.teamId ?? "") ||
    !identifier.test(input.keyId ?? "") ||
    !["production", "sandbox"].includes(input.environment) ||
    typeof input.privateKeyPem !== "string" ||
    input.privateKeyPem.length > 8192
  )
    return null;
  try {
    const key = createPrivateKey(input.privateKeyPem.replaceAll("\\n", "\n"));
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1")
      return null;
    return {
      teamId: input.teamId,
      keyId: input.keyId,
      privateKeyPem: input.privateKeyPem,
      environment: input.environment,
      topic,
    };
  } catch {
    return null;
  }
}

export function applePushAuthorization(config, now = Date.now()) {
  const valid = applePushConfiguration({ ...config, enabled: "true" });
  if (!valid || !Number.isFinite(now)) throw new Error("apple_push_unavailable");
  const identity = createHash("sha256")
    .update(`${valid.teamId}:${valid.keyId}:${valid.environment}:${valid.privateKeyPem}`)
    .digest("hex");
  const issuedAt = Math.floor(now / 1000);
  if (
    cachedAuthorization?.identity === identity &&
    issuedAt >= cachedAuthorization.issuedAt &&
    issuedAt - cachedAuthorization.issuedAt < 50 * 60
  )
    return cachedAuthorization.token;
  const encoded = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encoded({ alg: "ES256", kid: valid.keyId })}.${encoded({ iss: valid.teamId, iat: issuedAt })}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: createPrivateKey(valid.privateKeyPem.replaceAll("\\n", "\n")),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  const token = `${unsigned}.${signature}`;
  cachedAuthorization = { identity, issuedAt, token };
  return token;
}

export function appleTaskPushPayload() {
  // The lock screen must not disclose account names, task text, or responses.
  return {
    aps: {
      alert: {
        title: "KovaGPT",
        body: "A scheduled task has an update. Open KovaGPT to view it.",
      },
      sound: "default",
      "thread-id": "scheduled-tasks",
    },
    kind: "scheduled_task_completed",
  };
}

export async function sendAppleTaskPush(registrationToken, config, options) {
  const token = normalizeApplePushToken(registrationToken);
  const valid = applePushConfiguration({ ...config, enabled: "true" });
  if (!valid) return "retry";
  const { assertCurrent, signal, connectImpl = connect, now = Date.now() } = options;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
  deadline.throwIfAborted();
  const authorization = applePushAuthorization(valid, now);
  const origin =
    valid.environment === "production"
      ? "https://api.push.apple.com"
      : "https://api.sandbox.push.apple.com";
  return new Promise((resolve, reject) => {
    let session;
    let stream;
    let settled = false;
    let status = 0;
    let size = 0;
    const chunks = [];
    const finish = (result, error) => {
      if (settled) return;
      settled = true;
      deadline.removeEventListener("abort", abort);
      stream?.close();
      session?.destroy();
      if (error) reject(error);
      else resolve(result);
    };
    const abort = () => finish("retry");
    deadline.addEventListener("abort", abort, { once: true });
    try {
      session = connectImpl(origin, { minVersion: "TLSv1.2" });
      session.on("error", abort);
      session.once("close", abort);
      session.once("connect", async () => {
        try {
          // Preserve the caller's skip/retry classification on a failed lease
          // check; converting that exception to retry would strand read events.
          await assertCurrent();
        } catch (error) {
          finish("retry", error);
          return;
        }
        try {
          // Recheck the lease, user, consent, category and quiet hours after
          // connection setup, immediately before any notification is sent.
          if (settled || deadline.aborted) return finish("retry");
          stream = session.request({
            ":method": "POST",
            ":path": `/3/device/${token}`,
            authorization: `bearer ${authorization}`,
            "apns-topic": topic,
            "apns-push-type": "alert",
            "apns-priority": "10",
            "apns-expiration": String(Math.floor(now / 1000) + 3600),
            "apns-id": randomUUID(),
            "apns-collapse-id": "scheduled-tasks",
            "content-type": "application/json",
          });
          stream.on("error", abort);
          stream.once("aborted", abort);
          stream.on("response", (headers) => {
            status = Number(headers[":status"]);
          });
          stream.on("data", (chunk) => {
            size += chunk.length;
            if (size > 4096) return finish("retry");
            chunks.push(chunk);
          });
          stream.once("end", () => {
            if (status === 200) return finish("sent");
            try {
              const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              if (status === 410 && body.reason === "Unregistered") return finish("expired");
            } catch {
              // Unrecognized responses never revoke a user's device.
            }
            finish("retry");
          });
          stream.end(JSON.stringify(appleTaskPushPayload()));
        } catch {
          finish("retry");
        }
      });
      if (deadline.aborted) finish("retry");
    } catch {
      finish("retry");
    }
  });
}
