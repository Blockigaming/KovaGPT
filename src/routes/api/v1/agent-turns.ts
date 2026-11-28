import { createFileRoute } from "@tanstack/react-router";
import { handleDeveloperApi } from "@/lib/pricing/developer-platform.server";
import { handleDeveloperAgentRun } from "@/lib/pricing/developer-batches.server";
export const Route = createFileRoute("/api/v1/agent-turns")({
  server: {
    handlers: {
      GET: ({ request }) => handleDeveloperAgentRun(request),
      POST: ({ request }) => handleDeveloperApi(request, "agent-turns"),
    },
  },
});
