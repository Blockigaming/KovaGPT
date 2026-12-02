import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/enterprise/workspace-chat")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { readEnterpriseInferenceUsage } = await import("@/lib/enterprise-inference.server");
        return readEnterpriseInferenceUsage(request);
      },
      POST: async ({ request }) => {
        if (new URL(request.url).searchParams.get("operation") === "research") {
          const { handleEnterpriseResearch } = await import("@/lib/enterprise-research.server");
          return handleEnterpriseResearch(request);
        }
        if (new URL(request.url).searchParams.get("operation") === "image") {
          const { handleEnterpriseImage } = await import("@/lib/enterprise-image.server");
          return handleEnterpriseImage(request);
        }
        const { handleEnterpriseInference } = await import("@/lib/enterprise-inference.server");
        return handleEnterpriseInference(request);
      },
    },
  },
});
