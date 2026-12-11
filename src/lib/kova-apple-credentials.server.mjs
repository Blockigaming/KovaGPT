import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { readResponseBytesBounded } from "./endpoint-reliability.mjs";

const ISSUER = "https://appleid.apple.com";
const CLIENT_ID = "com.kovagpt.chat";
const MAX_TOKEN_BYTES = 16_384;
const MAX_RESPONSE_BYTES = 64 * 1024;
const HEX_256 = /^[a-f0-9]{64}$/u;

function invalid() {
  return new Error("apple_credentials_invalid");
}

function encode(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodePart(value) {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw invalid();
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value) throw invalid();
  return bytes;
}

function decodeObject(value) {
  const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodePart(value)));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw invalid();
  return parsed;
}

function seconds(now) {
  if (!Number.isSafeInteger(now) || now < 0) throw invalid();
  return Math.floor(now / 1000);
}

function nonceMatches(nonce, expectedNonceDigest) {
  if (
    typeof nonce !== "string" ||
    !nonce.length ||
    nonce.length > 512 ||
    typeof expectedNonceDigest !== "string" ||
    !HEX_256.test(expectedNonceDigest)
  ) {
    return false;
  }
  return timingSafeEqual(
    createHash("sha256").update(nonce, "utf8").digest(),
    Buffer.from(expectedNonceDigest, "hex"),
  );
}

// Pure verification: the caller must supply Apple keys from the pinned endpoint
// and a server-issued, expiring, single-use nonce digest. No session is minted here.
export function verifyAppleIdentityToken(token, { keys, expectedNonceDigest, now = Date.now() }) {
  if (typeof token !== "string" || token.length > MAX_TOKEN_BYTES) throw invalid();
  const parts = token.split(".");
  if (parts.length !== 3) throw invalid();
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeObject(headerPart);
  const payload = decodeObject(payloadPart);
  if (
    header.alg !== "RS256" ||
    typeof header.kid !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(header.kid) ||
    header.crit !== undefined ||
    header.jku !== undefined ||
    header.jwk !== undefined ||
    header.x5u !== undefined
  ) {
    throw invalid();
  }
  const matches = Array.isArray(keys) ? keys.filter((key) => key?.kid === header.kid) : [];
  if (matches.length !== 1) throw invalid();
  const jwk = matches[0];
  if (jwk.kty !== "RSA" || jwk.alg !== "RS256" || jwk.use !== "sig") throw invalid();
  const key = createPublicKey({ key: jwk, format: "jwk" });
  if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 2048) {
    throw invalid();
  }
  if (
    !verify(
      "RSA-SHA256",
      Buffer.from(headerPart + "." + payloadPart),
      key,
      decodePart(signaturePart),
    )
  ) {
    throw invalid();
  }
  const nowSeconds = seconds(now);
  if (
    payload.iss !== ISSUER ||
    payload.aud !== CLIENT_ID ||
    !Number.isSafeInteger(payload.iat) ||
    payload.iat > nowSeconds + 60 ||
    payload.iat < nowSeconds - 600 ||
    !Number.isSafeInteger(payload.exp) ||
    payload.exp <= nowSeconds ||
    payload.exp <= payload.iat ||
    (payload.nbf !== undefined &&
      (!Number.isSafeInteger(payload.nbf) || payload.nbf > nowSeconds)) ||
    !nonceMatches(payload.nonce, expectedNonceDigest) ||
    typeof payload.sub !== "string" ||
    !/^[A-Za-z0-9._-]{1,512}$/u.test(payload.sub)
  ) {
    throw invalid();
  }
  const emailVerified = payload.email_verified === true || payload.email_verified === "true";
  const email =
    emailVerified &&
    typeof payload.email === "string" &&
    payload.email.length <= 320 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(payload.email)
      ? payload.email.trim().toLowerCase()
      : null;
  return { provider: "apple", subject: payload.sub, email, emailVerified: email !== null };
}

export function createAppleClientSecret({ teamId, keyId, privateKeyPem, now = Date.now() }) {
  if (
    !/^[A-Z0-9]{10}$/u.test(teamId) ||
    !/^[A-Z0-9]{10}$/u.test(keyId) ||
    typeof privateKeyPem !== "string" ||
    privateKeyPem.length > 8192
  ) {
    throw invalid();
  }
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails.namedCurve !== "prime256v1") {
    throw invalid();
  }
  const iat = seconds(now);
  const header = encode({ alg: "ES256", kid: keyId });
  const payload = encode({ iss: teamId, sub: CLIENT_ID, aud: ISSUER, iat, exp: iat + 300 });
  const input = header + "." + payload;
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return input + "." + signature.toString("base64url");
}

async function appleJson(path, options, fetchImpl) {
  const response = await fetchImpl(ISSUER + path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw invalid();
  const bytes = await readResponseBytesBounded(response, MAX_RESPONSE_BYTES, { timeoutMs: 5000 });
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

// The HTTP caller consumes the browser-bound server challenge before exchange,
// stores the refresh token encrypted, and resolves authority by provider + subject.
export async function exchangeAppleNativeCredentials({
  identityToken,
  authorizationCode,
  expectedNonceDigest,
  signing,
  fetchImpl = fetch,
  now = Date.now(),
}) {
  if (typeof authorizationCode !== "string" || !/^[\x21-\x7e]{1,4096}$/u.test(authorizationCode)) {
    throw invalid();
  }
  const keySet = await appleJson(
    "/auth/keys",
    { headers: { Accept: "application/json" } },
    fetchImpl,
  );
  const options = { keys: keySet?.keys, expectedNonceDigest, now };
  const identity = verifyAppleIdentityToken(identityToken, options);
  const clientSecret = createAppleClientSecret({ ...signing, now });
  const response = await appleJson(
    "/auth/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code: authorizationCode,
      }),
    },
    fetchImpl,
  );
  const exchanged = verifyAppleIdentityToken(response?.id_token, options);
  if (
    identity.subject !== exchanged.subject ||
    typeof response.refresh_token !== "string" ||
    !/^[\x21-\x7e]{1,8192}$/u.test(response.refresh_token)
  ) {
    throw invalid();
  }
  return { identity: exchanged, refreshToken: response.refresh_token };
}

export async function revokeAppleRefreshToken({
  refreshToken,
  signing,
  fetchImpl = fetch,
  now = Date.now(),
}) {
  if (typeof refreshToken !== "string" || !/^[\x21-\x7e]{1,8192}$/u.test(refreshToken)) {
    throw invalid();
  }
  const response = await fetchImpl(ISSUER + "/auth/revoke", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: createAppleClientSecret({ ...signing, now }),
      token: refreshToken,
      token_type_hint: "refresh_token",
    }),
  });
  await readResponseBytesBounded(response, MAX_RESPONSE_BYTES, { timeoutMs: 5000 });
  if (response.status !== 200) throw invalid();
}
