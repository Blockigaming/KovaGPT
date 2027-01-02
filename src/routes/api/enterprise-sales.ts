import { createFileRoute } from "@tanstack/react-router";
import { handleEnterpriseSales } from "@/lib/enterprise-sales.server";

export const Route = createFileRoute("/api/enterprise-sales")({
  server: {
    handlers: {
      GET: ({ request }) => handleEnterpriseSales(request),
      POST: ({ request }) => handleEnterpriseSales(request),
    },
  },
});
