import { createFileRoute } from "@tanstack/react-router";
import { handleKovaMfaFactors } from "@/lib/kova-auth-http.server";

import { handleHostedVerification } from "@/lib/api-auth.server";

export const Route = createFileRoute("/api/auth/mfa/factors")({
  server: {
    handlers: {
      POST: ({ request }) => handleHostedVerification(request),
      GET: ({ request }) => handleKovaMfaFactors(request),
    },
  },
});
