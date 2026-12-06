import { readResponseBytesBounded } from "./endpoint-reliability.mjs";

export const SUPPORT_SENDER = "KovaGPT <noreply@kovagpt.com>";

/**
 * Hand one support message to Resend. The caller chooses the fixed internal
 * recipient; the visitor's address is only ever the reply address. Success
 * requires a provider message ID, and nothing is retried automatically.
 */
export async function sendSupportEmail(
  { apiKey, to, replyTo, subject, html, text, idempotencyKey },
  fetcher = fetch,
) {
  if (!apiKey) throw new Error("support_email_not_configured");
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      from: SUPPORT_SENDER,
      to: [to],
      reply_to: replyTo,
      subject,
      html,
      text,
    }),
  });
  let value = null;
  try {
    const bytes = await readResponseBytesBounded(response, 8192, { timeoutMs: 8_000 });
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    // An unreadable provider reply is not proof of acceptance.
  }
  if (!response.ok || typeof value?.id !== "string" || !/^[A-Za-z0-9_-]{8,100}$/u.test(value.id))
    throw new Error(`support_email_not_accepted_${response.status}`);
  return value.id;
}
