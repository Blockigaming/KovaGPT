import { createFileRoute } from "@tanstack/react-router";
import { requireUser } from "@/lib/api-auth.server";
import { getGoogleAccountsHealth } from "@/lib/google-oauth.server";
import { enforceGoogleRateLimit } from "@/lib/google-rate-limit.server";
import { safeConnectorError } from "@/lib/connectors.server";
import { enforceLockdownCapability } from "@/lib/lockdown-policy.mjs";
import { connectorWriteAllowed } from "@/lib/connector-write-policy.server";

export const Route = createFileRoute("/api/google/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await requireUser(request);
        if (auth instanceof Response) return auth;
        const lockdown = await enforceLockdownCapability(
          auth.supabaseAdmin,
          auth.userId,
          "connector_read",
        );
        if (lockdown) return lockdown;
        const limited = await enforceGoogleRateLimit(auth.userId, "status", 30);
        if (limited) return limited;
        try {
          const health = await getGoogleAccountsHealth(auth.userId);
          const selected = health.selectedConnectionId;
          const [gmail, calendar, drive] =
            selected && health.connected
              ? await Promise.all([
                  connectorWriteAllowed(auth.userId, "gmail", selected).catch(() => false),
                  connectorWriteAllowed(auth.userId, "google-calendar", selected).catch(
                    () => false,
                  ),
                  health.has?.driveWrite === true
                    ? connectorWriteAllowed(auth.userId, "google-drive", selected).catch(
                        () => false,
                      )
                    : false,
                ])
              : [false, false, false];
          return Response.json(
            { ...health, writeAccess: { gmail, calendar, drive } },
            {
              headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
            },
          );
        } catch (error) {
          console.error("[google status]", safeConnectorError(error));
          return Response.json(
            {
              connected: false,
              state: "temporarily_unavailable",
              scopes: [],
              has: {
                gmail: false,
                gmailWrite: false,
                calendar: false,
                calendarWrite: false,
                drive: false,
              },
            },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
