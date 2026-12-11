import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { processAppleStoreNotification } from "@/lib/apple-store.server";

export const Route = createFileRoute("/api/billing/apple-notifications")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { "Cache-Control": "no-store" };
        try {
          if (!request.headers.get("content-type")?.startsWith("application/json"))
            return Response.json({ error: "invalid_request" }, { status: 400, headers });
          const bytes = await readResponseBytesBounded(request, 32 * 1024, {
            signal: request.signal,
            timeoutMs: 3000,
          });
          const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          if (
            !data ||
            typeof data !== "object" ||
            Array.isArray(data) ||
            Object.keys(data).length !== 1 ||
            typeof data.signedPayload !== "string"
          )
            return Response.json({ error: "invalid_request" }, { status: 400, headers });
          await processAppleStoreNotification(supabaseAdmin, data.signedPayload, request.signal);
          return Response.json({ ok: true }, { headers });
        } catch {
          // Apple retries failed deliveries; never acknowledge an unverifiable or
          // unreconciled notification, nor include provider payloads in diagnostics.
          return Response.json(
            { error: "apple_store_notification_unavailable" },
            { status: 503, headers },
          );
        }
      },
    },
  },
});
