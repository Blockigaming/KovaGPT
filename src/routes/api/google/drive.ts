// Google Drive read-only actions.
import { createFileRoute } from "@tanstack/react-router";
import { requireUser } from "@/lib/api-auth.server";
import { parseGoogleBinding } from "@/lib/google-account-policy.mjs";
import {
  canUsePaidGoogleConnector,
  getValidGoogleAccessToken,
  logAudit,
} from "@/lib/google-oauth.server";
import { enforceGoogleRateLimit } from "@/lib/google-rate-limit.server";
import { enforceLockdownCapability } from "@/lib/lockdown-policy.mjs";
import { BoundedJsonError, readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { searchDriveFiles, readDriveFile } from "@/lib/google-drive.server";

type JsonRecord = Record<string, unknown>;

export const Route = createFileRoute("/api/google/drive")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if (auth instanceof Response) return auth;
        const lockdown = await enforceLockdownCapability(
          auth.supabaseAdmin,
          auth.userId,
          "connector_read",
        );
        if (lockdown) return lockdown;
        const limited = await enforceGoogleRateLimit(auth.userId, "drive", 60);
        if (limited) return limited;
        let body: JsonRecord;
        try {
          body = await readBoundedJsonObject(request, 64 * 1024);
        } catch (error) {
          if (error instanceof BoundedJsonError)
            return Response.json({ error: error.code }, { status: error.status });
          return Response.json({ error: "invalid_request_body" }, { status: 400 });
        }
        const action = body.action;
        if (action !== "search" && action !== "read")
          return Response.json({ error: "unknown_action" }, { status: 400 });
        let token: string;
        try {
          token = await getValidGoogleAccessToken(
            auth.userId,
            parseGoogleBinding({ connectionId: body.connectionId, capability: "drive.read" }),
          );
        } catch {
          return Response.json({ error: "google_not_connected" }, { status: 400 });
        }
        try {
          const docsAllowed = await canUsePaidGoogleConnector(auth.userId);
          if (action === "search") {
            const q = String(body.query ?? "").slice(0, 300);
            const files = await searchDriveFiles(token, q, Number(body.maxResults ?? 15), {
              docsAllowed,
            });
            await logAudit({
              userId: auth.userId,
              provider: "drive",
              action,
              summary: `Searched Drive for "${q}"`,
            });
            return Response.json({ files });
          }
          const file = await readDriveFile(token, body.id, 60_000, { docsAllowed });
          if ("error" in file)
            return file.error === "docs_plan_required"
              ? Response.json({ error: "Google Docs requires Kova Plus or Pro." }, { status: 403 })
              : Response.json({ error: file.error }, { status: 400 });
          await logAudit({
            userId: auth.userId,
            provider: "drive",
            action,
            resourceId: file.id,
            summary: `Read Drive file: ${file.name}`,
          });
          return Response.json(file);
        } catch {
          await logAudit({
            userId: auth.userId,
            provider: "drive",
            action,
            status: "failure",
            summary: "Google Drive could not complete the read.",
          });
          return Response.json({ error: "drive_failed" }, { status: 502 });
        }
      },
    },
  },
});
