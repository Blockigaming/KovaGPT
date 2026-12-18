import { config } from "zod";

/**
 * Zod checks once whether it may build its parsers with `new Function`. The
 * site's Content-Security-Policy does not allow eval, so in the browser that
 * check is always refused, and Firefox logs the refusal as an error on every
 * page. Parsing gives the same results without it; the server keeps it.
 */
export function applyBrowserZodSettings() {
  if (typeof window !== "undefined") config({ jitless: true });
}
