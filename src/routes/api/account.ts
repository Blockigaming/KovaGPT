import { createFileRoute } from "@tanstack/react-router";
import { requireUser } from "@/lib/api-auth.server";
import { makeAccountLifecycleHandlers } from "@/lib/account-lifecycle-handlers.mjs";

// DELETE schedules; PATCH recovers; flag-gated POST requests immediate cleanup
// after fresh authentication for the SAME account. These paths never receive
// cleanup/Stripe callbacks. Destruction is isolated to the due worker.
export const Route = createFileRoute("/api/account")({
  server: { handlers: makeAccountLifecycleHandlers({ authenticate: requireUser }) },
});
