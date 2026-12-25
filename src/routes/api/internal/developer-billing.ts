import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqualText } from "@/lib/http-security.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { recoverDeveloperBilling } from "@/lib/pricing/developer-billing.server";
import { deliverDeveloperWebhooks } from "@/lib/pricing/developer-webhooks.server";
import { processDeveloperAnalysisCleanup } from "@/lib/pricing/developer-analysis-cleanup.server";
import { processDeveloperBatch } from "@/lib/pricing/developer-batches.server";
export const Route = createFileRoute("/api/internal/developer-billing")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = runtimeEnv("DEVELOPER_BILLING_WORKER_SECRET");
        if (
          !secret ||
          !timingSafeEqualText(request.headers.get("authorization") ?? "", `Bearer ${secret}`)
        )
          return Response.json(
            { error: "unauthorized" },
            { status: 401, headers: { "Cache-Control": "no-store" } },
          );
        if (new URL(request.url).search || request.body)
          return Response.json(
            { error: "body_not_allowed" },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        try {
          const [billing, analysisCleanup] = await Promise.allSettled([
            recoverDeveloperBilling(),
            processDeveloperAnalysisCleanup(),
          ]);
          if (billing.status === "rejected") throw billing.reason;
          const recovered = billing.value;
          // A webhook destination must not make billing maintenance fail.
          const [webhookAttempts, batchAttempts] = await Promise.all([
            deliverDeveloperWebhooks().catch(() => null),
            processDeveloperBatch().catch(() => null),
          ]);
          return Response.json(
            {
              recovered,
              webhookAttempts,
              batchAttempts,
              analysisCleanup:
                analysisCleanup.status === "fulfilled" ? analysisCleanup.value : { ready: false },
            },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch {
          return Response.json(
            { error: "billing_maintenance_unavailable" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
