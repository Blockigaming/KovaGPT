import { isValidHashPrefix } from "./breached-password.mjs";

const RANGE_ENDPOINT = "https://api.pwnedpasswords.com/range/";

// Fixed destination and a validated five-character hex prefix: this can only
// ever ask HaveIBeenPwned for a public hash range, never an arbitrary URL.
export async function fetchBreachRange(prefix, { fetchImpl = fetch, timeoutMs = 3000 } = {}) {
  if (!isValidHashPrefix(prefix)) throw new Error("invalid_prefix");
  const response = await fetchImpl(`${RANGE_ENDPOINT}${prefix}`, {
    headers: { "Add-Padding": "true", "User-Agent": "KovaGPT-password-check" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("range_unavailable");
  const text = await response.text();
  if (text.length > 200_000) throw new Error("range_too_large");
  return text;
}
