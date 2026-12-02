import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/enterprise/workspace-chat")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { readEnterpriseInferenceUsage } = await import("@/lib/enterprise-inference.server");
        return readEnterpriseInferenceUsage(request);
      },
      POST: async ({ request }) => {
        const { handleEnterpriseInference } = await import("@/lib/enterprise-inference.server");
        return handleEnterpriseInference(request);
      },
    },
  },
});
