import { createFileRoute } from "@tanstack/react-router";
import { submitEnterpriseRequest } from "@/lib/enterprise-request.server";

export const Route = createFileRoute("/api/public/enterprise-request")({
  server: { handlers: { POST: ({ request }) => submitEnterpriseRequest(request) } },
});
