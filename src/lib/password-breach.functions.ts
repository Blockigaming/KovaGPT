import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { fetchBreachRange } from "@/lib/password-breach.server.mjs";

// Public and unauthenticated on purpose: it runs before an account exists. It
// receives only a five-character hash prefix, never a password or email, and
// returns the public range list. Callers treat any failure as "unknown".
export const getPasswordBreachRange = createServerFn({ method: "POST" })
  .inputValidator(z.object({ prefix: z.string().regex(/^[0-9A-Fa-f]{5}$/) }))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    try {
      return { range: await fetchBreachRange(data.prefix.toUpperCase()) };
    } catch {
      return { range: null };
    }
  });
