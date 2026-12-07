// Breached-password check using the HaveIBeenPwned range API (k-anonymity).
// Only the first five characters of the password's SHA-1 hash ever leave the
// browser; the matching suffix is compared locally. The check fails open so a
// service outage never blocks sign-up or a password reset.

const PREFIX_PATTERN = /^[0-9A-F]{5}$/;
const SUFFIX_PATTERN = /^[0-9A-F]{35}$/;

export const BREACHED_PASSWORD_MESSAGE =
  "This password has appeared in a known data breach. Please choose a different one.";

export async function sha1Hex(value, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error("webcrypto_unavailable");
  const digest = await subtle.digest("SHA-1", new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export function splitPasswordHash(hash) {
  const normalized = String(hash).toUpperCase();
  const prefix = normalized.slice(0, 5);
  const suffix = normalized.slice(5);
  if (!PREFIX_PATTERN.test(prefix) || !SUFFIX_PATTERN.test(suffix)) {
    throw new Error("invalid_password_hash");
  }
  return { prefix, suffix };
}

export function isValidHashPrefix(prefix) {
  return typeof prefix === "string" && PREFIX_PATTERN.test(prefix);
}

// Returns how many times the suffix appears in a range response. Padding rows
// (count 0, added by the Add-Padding header) never count as a match.
export function countSuffixInRange(rangeText, suffix) {
  const wanted = String(suffix).toUpperCase();
  for (const line of String(rangeText).split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    if (line.slice(0, separator).trim().toUpperCase() !== wanted) continue;
    const count = Number.parseInt(line.slice(separator + 1).trim(), 10);
    return Number.isFinite(count) && count > 0 ? count : 0;
  }
  return 0;
}

export async function checkPasswordBreached(password, fetchRange, subtle) {
  try {
    const { prefix, suffix } = splitPasswordHash(await sha1Hex(password, subtle));
    const rangeText = await fetchRange(prefix);
    if (typeof rangeText !== "string") return { status: "unknown", count: 0 };
    const count = countSuffixInRange(rangeText, suffix);
    return count > 0 ? { status: "breached", count } : { status: "clear", count: 0 };
  } catch {
    return { status: "unknown", count: 0 };
  }
}
