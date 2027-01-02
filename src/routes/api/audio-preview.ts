import { createFileRoute } from "@tanstack/react-router";
import { requireVerifiedUser, assertNotBanned } from "@/lib/api-auth.server";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { audioPreview } from "@/lib/audio-preview.server.mjs";
export const Route = createFileRoute("/api/audio-preview")({
  server: {
    handlers: {
      POST: ({ request }) =>
        audioPreview(request, {
          env: runtimeEnv,
          verify: requireVerifiedUser,
          banned: assertNotBanned,
          limit: consumeApplicationRateLimit,
        }),
    },
  },
});
