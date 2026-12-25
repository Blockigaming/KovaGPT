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
          limit: async (options) => {
            // A single pre-authorized UTC hour, never an automatically renewing preview.
            const hour = String(Math.floor(Date.now() / 3600000));
            if (runtimeEnv("KOVA_AUDIO_REVIEW_HOUR") !== hour) throw new Error("Preview closed");
            return consumeApplicationRateLimit(options);
          },
        }),
    },
  },
});
