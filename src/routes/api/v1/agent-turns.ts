import { createFileRoute } from "@tanstack/react-router";
import { handleDeveloperApi } from "@/lib/pricing/developer-platform.server";
import {
  handleDeveloperAgentRun,
  handleDeveloperBatches,
} from "@/lib/pricing/developer-batches.server";
export const Route = createFileRoute("/api/v1/agent-turns")({
  server: {
    handlers: {
      GET: ({ request }) =>
        new URL(request.url).searchParams.has("mode")
          ? handleDeveloperBatches(request, "agent")
          : handleDeveloperAgentRun(request),
      POST: ({ request }) =>
        new URL(request.url).searchParams.has("mode")
          ? handleDeveloperBatches(request, "agent")
          : handleDeveloperApi(request, "agent-turns"),
    },
  },
});
