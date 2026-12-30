import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { githubChatTools } from "./github-chat-tools.server";
import { logAudit } from "./google-oauth.server";
import { verifyGoogleRead } from "./verify-google-read.server";

const target = z.discriminatedUnion("service", [
  z
    .object({
      service: z.enum(["gmail", "google-calendar", "google-drive", "google-docs"]),
      accountId: z.string().uuid(),
      revision: z.number().int().positive().safe(),
    })
    .strict(),
  z
    .object({
      service: z.literal("github"),
      accountId: z.string().uuid(),
      repositoryId: z.number().int().positive().safe(),
      repository: z.string().min(3).max(250),
      revision: z.string().min(1).max(64),
    })
    .strict(),
]);
export type CheckTarget = z.infer<typeof target>;

export const checkConnectionRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(target)
  .handler(async ({ context: { userId }, data }) => {
    try {
      if (data.service === "github") {
        let success = false;
        try {
          await githubChatTools.verifyRepository(userId, data);
          success = true;
        } finally {
          await logAudit({
            userId,
            provider: "github",
            action: "verify_read",
            resourceId: String(data.repositoryId),
            status: success ? "success" : "failure",
          });
        }
      } else {
        await verifyGoogleRead(userId, data.service, data.accountId, data.revision);
      }
      return { verified: true as const };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "check_limited")
        return { verified: false as const, reason: "limited" as const };
      if (message === "plan_required") return { verified: false as const, reason: "plan" as const };
      if (
        [
          "grant_changed",
          "google_connection_changed",
          "google_permission_incomplete",
          "google_reauthorization_required",
          "github_read_binding_changed",
        ].includes(message)
      )
        return { verified: false as const, reason: "access" as const };
      return { verified: false as const, reason: "unavailable" as const };
    }
  });
