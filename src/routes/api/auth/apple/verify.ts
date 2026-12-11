import { createFileRoute } from "@tanstack/react-router";
import { handleAppleVerify } from "@/lib/kova-apple-auth.server";

export const Route = createFileRoute("/api/auth/apple/verify")({
  server: { handlers: { POST: ({ request }) => handleAppleVerify(request) } },
});
