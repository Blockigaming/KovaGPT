import { createFileRoute } from "@tanstack/react-router";
import { recordEnterpriseDelivery } from "@/lib/enterprise-request.server";
import { receiveEnterpriseDelivery } from "@/lib/resend-enterprise-delivery.server.mjs";

export const Route = createFileRoute("/api/public/email/enterprise-delivery")({
  server: {
    handlers: {
      POST: ({ request }) =>
        receiveEnterpriseDelivery(request, {
          secret: process.env.RESEND_ENTERPRISE_WEBHOOK_SECRET,
          record: recordEnterpriseDelivery,
        }),
    },
  },
});
