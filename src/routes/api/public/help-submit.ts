import * as React from "react";
import { render } from "@react-email/components";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { TEMPLATES } from "@/lib/email-templates/registry";
import type { Database } from "@/integrations/supabase/types";
import { resolveBackendUrl } from "@/lib/backend-url";
import { resolveAnonymousClientKey } from "@/lib/chat-ingress.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { isEnterpriseTeamSizePayload } from "@/lib/enterprise-team-size.mjs";
import { sendSupportEmail } from "@/lib/support-email.server.mjs";

const MAX_BODY_BYTES = 32 * 1024;

const BodySchema = z
  .object({
    name: z.string().trim().max(120).optional().default(""),
    email: z.string().trim().email().max(254),
    topic: z.string().trim().max(200).optional().default(""),
    message: z.string().trim().min(1).max(4000),
    variant: z.enum(["help", "bug", "enterprise"]).optional().default("help"),
    company: z.string().trim().max(200).optional().default(""),
    teamSize: z.string().refine(isEnterpriseTeamSizePayload).optional().default(""),
    url: z.string().trim().max(500).optional().default(""),
    userAgent: z.string().trim().max(500).optional().default(""),
    // Honeypot - bots fill hidden fields; humans don't.
    website: z.string().max(0).optional().default(""),
  })
  .superRefine((body, context) => {
    if (body.variant !== "enterprise") return;
    for (const field of ["name", "company", "teamSize"] as const) {
      if (!body[field]) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: "This field is required for enterprise inquiries.",
        });
      }
    }
  });

function randomToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sendToFixedRecipient(args: {
  supabase: SupabaseClient<Database>;
  templateName: string;
  data: z.infer<typeof BodySchema>;
  idempotencyKey: string;
}) {
  const entry = TEMPLATES[args.templateName];
  if (!entry) throw new Error(`Unknown template ${args.templateName}`);
  if (!entry.to) {
    throw new Error("Public support email templates must define a fixed recipient");
  }
  // Only the server-configured origin may become a link in support mail. Never
  // derive branded links from the submitted URL or forwarded request headers.
  const element = React.createElement(entry.component, {
    ...args.data,
    publicOrigin: process.env.KOVA_AUTH_PUBLIC_ORIGIN,
  });
  const html = await render(element);
  const text = await render(element, { plainText: true });
  const subject = typeof entry.subject === "function" ? entry.subject(args.data) : entry.subject;
  const recipient = entry.to.trim().toLowerCase();
  const record = async (messageId: string, status: "sent" | "failed") => {
    // The log is evidence only; a logging fault must not turn an accepted
    // message into a reported failure that the visitor would send twice.
    try {
      const { error } = await args.supabase.from("email_send_log").insert({
        message_id: messageId,
        template_name: args.templateName,
        recipient_email: recipient,
        status,
      });
      if (error) console.error("help-submit send log failed", error.code);
    } catch {
      console.error("help-submit send log failed");
    }
  };
  let providerId: string;
  try {
    providerId = await sendSupportEmail({
      apiKey: process.env.RESEND_API_KEY,
      to: recipient,
      replyTo: args.data.email,
      subject,
      html,
      text,
      idempotencyKey: args.idempotencyKey,
    });
  } catch (error) {
    await record(args.idempotencyKey, "failed");
    throw error;
  }
  await record(providerId, "sent");
}

export const Route = createFileRoute("/api/public/help-submit")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const supabaseUrl = resolveBackendUrl();
        const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!supabaseUrl || !supabaseServiceKey) {
          return Response.json({ error: "Server not configured" }, { status: 500 });
        }

        const rateLimit = await consumeApplicationRateLimit({
          identity: resolveAnonymousClientKey(request.headers),
          action: "support_submission",
          limit: 5,
          windowSeconds: 3600,
        });
        if (!rateLimit.allowed) {
          return Response.json(
            {
              error:
                rateLimit.status === "limited"
                  ? "Too many requests. Please try again later."
                  : "Request protection is temporarily unavailable.",
            },
            {
              status: rateLimit.status === "limited" ? 429 : 503,
              headers: {
                "Cache-Control": "no-store",
                "Retry-After": String(rateLimit.retryAfter),
              },
            },
          );
        }

        const contentLength = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
          return Response.json({ error: "Request too large" }, { status: 413 });
        }

        const rawText = await request.text();
        if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
          return Response.json({ error: "Request too large" }, { status: 413 });
        }

        let raw: unknown;
        try {
          raw = JSON.parse(rawText);
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }
        const parsed = BodySchema.safeParse(raw);
        if (!parsed.success) {
          return Response.json({ error: "Please fill in all required fields." }, { status: 400 });
        }
        const body = parsed.data;
        if (body.website) {
          // Honeypot tripped - pretend success so bots don't probe.
          return Response.json({ success: true });
        }

        const supabase = createClient(supabaseUrl, supabaseServiceKey);
        const idem = randomToken();

        try {
          // Public submissions may send only to the template's fixed internal
          // recipient. The submitted address stays in the notification so
          // support can reply manually, but it is never an outbound target.
          if (body.variant === "enterprise") {
            await sendToFixedRecipient({
              supabase,
              templateName: "enterprise-contact-notification",
              data: body,
              idempotencyKey: `enterprise-notify-${idem}`,
            });
          } else {
            await sendToFixedRecipient({
              supabase,
              templateName: "help-contact-notification",
              data: body,
              idempotencyKey: `help-notify-${idem}`,
            });
          }
        } catch (err) {
          console.error(
            "help-submit delivery failed",
            err instanceof Error ? err.message : "unknown",
          );
          return Response.json(
            { error: "We couldn't send your message. Please try again in a moment." },
            { status: 500 },
          );
        }

        return Response.json({ success: true });
      },
    },
  },
});
