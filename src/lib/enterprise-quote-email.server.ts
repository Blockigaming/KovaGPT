import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readResponseBytesBounded } from "./endpoint-reliability.mjs";
import { enterpriseSalesOrigin } from "./enterprise-sales.server";
import { loose } from "./supabase-loose";

const db = () => loose(supabaseAdmin);
const delay = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const providerId = /^[a-z0-9_-]{8,100}$/iu;
type QuoteEmail = {
  proposal_id: string;
  request_id: string;
  recipient: string;
  state: "queued" | "provider_accepted";
  attempts: number;
  first_attempt_at: string;
  provider_id: string | null;
  lease_id: string;
};
async function finish(row: QuoteEmail, next: object) {
  const result = await db()
    .from("kova_enterprise_quote_emails")
    .update({ ...next, lease_id: null, lease_until: null, updated_at: new Date().toISOString() })
    .eq("proposal_id", row.proposal_id)
    .eq("lease_id", row.lease_id);
  if (result.error) throw new Error("enterprise_quote_settlement_failed");
}
async function resend(key: string, row: QuoteEmail, url: string | null) {
  try {
    const path = url ? "" : `/${row.provider_id}`;
    const result = await fetch(`https://api.resend.com/emails${path}`, {
      method: url ? "POST" : "GET",
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
      headers: {
        Authorization: `Bearer ${key}`,
        ...(url
          ? {
              "Content-Type": "application/json",
              "Idempotency-Key": `kova-enterprise-quote:${row.proposal_id}`,
            }
          : {}),
      },
      ...(url
        ? {
            body: JSON.stringify({
              from: "KovaGPT <noreply@kovagpt.com>",
              to: [row.recipient],
              reply_to: "developer@kovagpt.com",
              subject: "Your KovaGPT Enterprise proposal",
              text: `Your customized KovaGPT Enterprise proposal is ready. Sign in with the email address that requested it to view the exact terms.\n\n${url}\n\nReply to this message to discuss the proposal.`,
            }),
          }
        : {}),
    });
    const body: unknown = JSON.parse(
      new TextDecoder().decode(await readResponseBytesBounded(result, 8192, { timeoutMs: 10_000 })),
    );
    return {
      status: result.status,
      ok: result.ok,
      value: body && typeof body === "object" ? (body as Record<string, unknown>) : {},
    };
  } catch {
    return null;
  }
}

export async function retryEnterpriseQuoteEmail(key: string): Promise<number> {
  const claim = await db()
    .rpc("claim_kova_enterprise_quote_email")
    .abortSignal(AbortSignal.timeout(8000));
  // The email worker remains compatible with deployments before the sales migration.
  if (["PGRST202", "42883"].includes(claim.error?.code)) return 0;
  if (claim.error) throw new Error("enterprise_quote_claim_failed");
  if (!claim.data) return 0;
  const row = claim.data as QuoteEmail;
  const age = Date.now() - Date.parse(row.first_attempt_at);
  if (row.state === "provider_accepted") {
    if (!row.provider_id || !providerId.test(row.provider_id) || age > 72 * 3600_000) {
      await finish(row, { state: "unconfirmed" });
      return 0;
    }
    const status = await resend(key, row, null);
    const event = status?.value.last_event;
    const state = ["delivered", "opened", "clicked"].includes(String(event))
      ? "delivered"
      : ["bounced", "failed", "complained", "suppressed"].includes(String(event))
        ? "failed"
        : "provider_accepted";
    await finish(row, { state, next_attempt_at: delay(30) });
    return 0;
  }
  if (age >= 23 * 3600_000) {
    await finish(row, { state: "unconfirmed" });
    return 0;
  }
  const { data: proposal, error } = await db()
    .from("kova_enterprise_sales")
    .select("proposal_id,state")
    .eq("request_id", row.request_id)
    .maybeSingle();
  if (error) throw new Error("enterprise_quote_lookup_failed");
  if (
    proposal?.proposal_id !== row.proposal_id ||
    !["offered", "accepted", "awaiting_payment", "active"].includes(proposal?.state)
  ) {
    await finish(row, { state: "withdrawn" });
    return 0;
  }
  const link = new URL("/enterprise-sales", enterpriseSalesOrigin());
  link.searchParams.set("proposal", row.proposal_id);
  const response = await resend(key, row, link.href);
  if (response?.ok && typeof response.value.id === "string" && providerId.test(response.value.id)) {
    await finish(row, {
      state: "provider_accepted",
      provider_id: response.value.id,
      next_attempt_at: delay(10),
    });
  } else {
    const permanent =
      response &&
      response.status >= 400 &&
      response.status < 500 &&
      ![408, 409, 425, 429].includes(response.status);
    await finish(row, {
      state: permanent ? "failed" : "queued",
      next_attempt_at: delay(Math.min(180, 2 ** row.attempts)),
    });
  }
  return 1;
}
