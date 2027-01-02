import { createFileRoute } from "@tanstack/react-router";
import { authenticateEmailWorkerRequest } from "@/lib/kova-email-worker-auth.server.mjs";
import {
  emailWorkerConfiguration,
  runProductionEmailWorker,
} from "@/lib/kova-email-worker.server.mjs";
import { readUtf8BodyBounded } from "@/lib/endpoint-reliability.mjs";
import { retryEnterpriseRequestEmail } from "@/lib/enterprise-request.server";
import { retryEnterpriseQuoteEmail } from "@/lib/enterprise-quote-email.server";
import { retryTeamInvitationEmail } from "@/lib/team-invitations.server";

export const Route = createFileRoute("/api/internal/email-dispatch")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { "Cache-Control": "no-store" };
        let config;
        try {
          config = emailWorkerConfiguration();
        } catch {
          return Response.json(
            { ok: false, error: "email_worker_not_configured" },
            { status: 503, headers },
          );
        }
        let run;
        try {
          if (new URL(request.url).origin !== config.publicOrigin) throw new Error("origin");
          run = authenticateEmailWorkerRequest(
            request,
            undefined,
            undefined,
            config.enterpriseStaging,
          );
          // The signed body is exactly {}. No account, recipient, event ID, batch
          // size, deadline or arbitrary payload can cross this service boundary.
          if ((await readUtf8BodyBounded(request, 2)) !== "{}") throw new Error("body");
        } catch {
          return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers });
        }
        try {
          if (config.enterpriseStaging) {
            // The selected staging intake is claimed once by an atomic row update.
            // Production worker leases require the production email-worker migration.
            if (!run.requestId) throw new Error("staging_request_missing");
            const enterpriseEmailAttempted = await retryEnterpriseRequestEmail(
              config.resendKey,
              run.requestId,
            );
            return Response.json(
              {
                ok: true,
                claimed: enterpriseEmailAttempted === 1,
                attempted: 0,
                enterpriseEmailAttempted,
              },
              { headers },
            );
          }
          const summary = await runProductionEmailWorker(run, config);
          const teamEmailAttempted =
            summary.claimed && summary.attempted === 0 ? await retryTeamInvitationEmail() : 0;
          const enterpriseEmailAttempted =
            summary.claimed && summary.attempted === 0 && teamEmailAttempted === 0
              ? await retryEnterpriseRequestEmail(config.resendKey)
              : 0;
          const enterpriseQuoteAttempted =
            summary.claimed &&
            summary.attempted === 0 &&
            teamEmailAttempted === 0 &&
            enterpriseEmailAttempted === 0
              ? await retryEnterpriseQuoteEmail(config.resendKey)
              : 0;
          return Response.json(
            {
              ok: true,
              ...summary,
              teamEmailAttempted,
              enterpriseEmailAttempted,
              enterpriseQuoteAttempted,
            },
            { headers },
          );
        } catch {
          return Response.json(
            { ok: false, error: "email_worker_pending" },
            { status: 503, headers },
          );
        }
      },
    },
  },
});
