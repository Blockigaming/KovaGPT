import { createFileRoute } from "@tanstack/react-router";
import { handleAppleAvailability, handleAppleOptions } from "@/lib/kova-apple-auth.server";

export const Route = createFileRoute("/api/auth/apple/options")({
  server: {
    handlers: {
      GET: ({ request }) => handleAppleAvailability(request),
      POST: ({ request }) => handleAppleOptions(request),
    },
  },
});
