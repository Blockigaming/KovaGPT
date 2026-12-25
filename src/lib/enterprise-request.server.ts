import { createHash, randomUUID } from "node:crypto";
import { configuredAdministratorIds } from "@/lib/administrator.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { BoundedJsonError, readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { resolveAnonymousClientKey } from "@/lib/chat-ingress.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { enterpriseRequestSchema, type EnterpriseRequest } from "@/lib/enterprise-request";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { loose } from "@/lib/supabase-loose";
import {
  configuredEnterpriseDeliverySecret,
  type EnterpriseDelivery,
} from "@/lib/resend-enterprise-delivery.server.mjs";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const providerIdPattern = /^[a-zA-Z0-9_-]{8,100}$/;
const JSON_HEADERS = { "Cache-Control": "no-store" };

type Receipt = { data: unknown; error: unknown };
type RequestRow = {
  id: string;
  email_body: unknown;
  email_status: "queued" | "provider_accepted";
  email_attempts: number;
  email_lease_id: string;
  email_first_attempt_at: string;
  email_provider_id: string | null;
  email_accepted_at: string | null;
};
type EnterpriseDb = {
  rpc(name: string, args?: Record<string, unknown>): Promise<Receipt>;
  from(name: string): {
    update(value: Record<string, unknown>): {
      eq(
        column: string,
        value: string,
      ): {
        eq(column: string, value: string): Promise<Receipt>;
      };
    };
  };
};
const db = supabaseAdmin as unknown as EnterpriseDb;

function requestEmail(id: string, request: EnterpriseRequest) {
  const fields: Array<[string, string | number | undefined]> = [
    ["Contact", request.contactName],
    ["Business email", request.email],
    ["Company", request.organizationName],
    ["Website", request.website],
    ["Organization size", request.organizationSize],
    ["Requested seats", request.requestedSeats],
    ["Use cases", request.useCases],
    ["Expected use", request.expectedUsage],
    ["Requested capabilities", request.requestedCapabilities],
    ["Security and SSO", request.securityRequirements],
    ["Billing", request.billingPreference],
    ["Budget", request.estimatedBudget],
    ["Additional customization", request.customization],
  ];
  return {
    from: "KovaGPT <noreply@kovagpt.com>",
    to: ["developer@kovagpt.com"],
    reply_to: request.email,
    subject: `KovaGPT Enterprise request ${id}`,
    text: [
      `Enterprise request ${id}`,
      ...fields.map(([label, value]) => `${label}: ${value || "Not provided"}`),
    ].join("\n\n"),
  };
}

export async function submitEnterpriseRequest(request: Request) {
  const response = (value: object, status: number, headers?: HeadersInit) =>
    Response.json(value, { status, headers: { ...JSON_HEADERS, ...headers } });
  if (isCrossSiteMutation(request)) return response({ error: "Request origin is invalid." }, 403);
  const administrators = [...configuredAdministratorIds()].filter((id) => UUID.test(id));
  try {
    const ipLimit = await consumeApplicationRateLimit({
      identity: resolveAnonymousClientKey(request.headers),
      action: "enterprise_request",
      limit: 8,
      windowSeconds: 3600,
    });
    if (!ipLimit.allowed)
      return response(
        { error: "Request submission is temporarily unavailable. Try again later." },
        ipLimit.status === "limited" ? 429 : 503,
        { "Retry-After": String(ipLimit.retryAfter) },
      );

    const input = enterpriseRequestSchema.safeParse(await readBoundedJsonObject(request, 24576));
    if (!input.success) return response({ error: "Check the required fields and try again." }, 400);

    const { addressLine2: _, ...details } = input.data;
    const emailLimit = await consumeApplicationRateLimit({
      identity: `email:${details.email}`,
      action: "enterprise_request_email",
      limit: 4,
      windowSeconds: 3600,
    });
    if (!emailLimit.allowed)
      return response(
        { error: "Request submission is temporarily unavailable. Try again later." },
        emailLimit.status === "limited" ? 429 : 503,
        { "Retry-After": String(emailLimit.retryAfter) },
      );

    const id = randomUUID();
    const fingerprint = createHash("sha256").update(JSON.stringify(details)).digest("hex");
    const result = await db.rpc("submit_kova_enterprise_request", {
      p_id: id,
      p_details: details,
      p_fingerprint: fingerprint,
      p_email_body: requestEmail(id, details),
      p_admin_ids: administrators,
    });
    if (result.error || typeof result.data !== "string" || !UUID.test(result.data))
      return response({ error: "We could not save the request. Please try again." }, 503);
    return response({ requestId: result.data }, result.data === id ? 201 : 200);
  } catch (cause) {
    if (cause instanceof BoundedJsonError)
      return response({ error: "Check the request size and try again." }, cause.status);
    return response({ error: "We could not save the request. Please try again." }, 503);
  }
}

const nextAttemptAt = (minutes: number) => new Date(Date.now() + minutes * 60000).toISOString();
const age = (value: string | null) => (value ? Date.now() - Date.parse(value) : Infinity);

async function updateEmail(row: RequestRow, patch: Record<string, unknown>) {
  const receipt = await db
    .from("kova_enterprise_requests")
    .update({
      ...patch,
      email_lease_id: null,
      email_lease_until: null,
    })
    .eq("id", row.id)
    .eq("email_lease_id", row.email_lease_id);
  if (receipt.error) throw new Error("enterprise_email_settlement_failed");
}

type ProviderReply = { status: number; ok: boolean; value: Record<string, unknown> };

async function providerRequest(key: string, row: RequestRow): Promise<ProviderReply | null> {
  const tracking = row.email_status === "provider_accepted";
  const url = tracking
    ? `https://api.resend.com/emails/${row.email_provider_id}`
    : "https://api.resend.com/emails";
  try {
    const result = await fetch(url, {
      method: tracking ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${key}`,
        ...(tracking
          ? {}
          : { "Content-Type": "application/json", "Idempotency-Key": `kova-enterprise:${row.id}` }),
      },
      body: tracking ? undefined : JSON.stringify(row.email_body),
    });
    const text = new TextDecoder().decode(
      await readResponseBytesBounded(result, 8192, { timeoutMs: 10000 }),
    );
    const value = JSON.parse(text);
    return {
      status: result.status,
      ok: result.ok,
      value: value && typeof value === "object" ? value : {},
    };
  } catch {
    return null;
  }
}

function claimStagingRequest(requestId: string): PromiseLike<Receipt> {
  const now = new Date();
  return loose(supabaseAdmin)
    .from("kova_enterprise_requests")
    .update({
      email_attempts: 1,
      email_first_attempt_at: now.toISOString(),
      email_lease_id: randomUUID(),
      email_lease_until: new Date(now.getTime() + 120_000).toISOString(),
    })
    .eq("id", requestId)
    .eq("email_status", "queued")
    .eq("email_attempts", 0)
    .is("email_lease_id", null)
    .gte("created_at", new Date(now.getTime() - 15 * 60_000).toISOString())
    .lte("created_at", now.toISOString())
    .lte("email_next_attempt_at", now.toISOString())
    .select("*")
    .abortSignal(AbortSignal.timeout(8000))
    .maybeSingle();
}

export async function recordEnterpriseDelivery(event: EnterpriseDelivery): Promise<void> {
  const table = () => loose(supabaseAdmin).from("kova_enterprise_requests");
  const updated = await table()
    .update({
      email_status: event.deliveredAt ? "delivered" : "failed",
      email_delivered_at: event.deliveredAt,
      email_error_code: event.errorCode,
      email_lease_id: null,
      email_lease_until: null,
    })
    .eq("id", event.requestId)
    .eq("email_provider_id", event.providerId)
    .in("email_status", ["provider_accepted", "delivery_unconfirmed"])
    .select("id")
    .abortSignal(AbortSignal.timeout(8000))
    .maybeSingle();
  if (updated.error) throw new Error("enterprise_delivery_settlement_failed");
  if (updated.data) return;
  const current = await table()
    .select("email_status,email_provider_id")
    .eq("id", event.requestId)
    .abortSignal(AbortSignal.timeout(8000))
    .maybeSingle();
  // A receipt can arrive before the send worker records the provider ID.
  if (
    current.error ||
    (current.data?.email_status === "queued" && !current.data.email_provider_id) ||
    (current.data?.email_provider_id === event.providerId &&
      ["provider_accepted", "delivery_unconfirmed"].includes(current.data.email_status))
  )
    throw new Error("enterprise_delivery_pending");
}

export async function retryEnterpriseRequestEmail(
  key: string,
  stagingRequestId?: string,
): Promise<number> {
  const result = stagingRequestId
    ? await claimStagingRequest(stagingRequestId)
    : await db.rpc("claim_kova_enterprise_request_email");
  if (result.error) throw new Error("enterprise_email_claim_failed");
  if (!result.data) return 0;
  const row = result.data as RequestRow;

  if (row.email_status === "provider_accepted") {
    if (
      !row.email_provider_id ||
      !providerIdPattern.test(row.email_provider_id) ||
      age(row.email_accepted_at) >= 48 * 3600000
    ) {
      await updateEmail(row, {
        email_status: "delivery_unconfirmed",
        email_error_code: "tracking_window_closed",
      });
      return 0;
    }
    if (configuredEnterpriseDeliverySecret(process.env.RESEND_ENTERPRISE_WEBHOOK_SECRET)) {
      await updateEmail(row, { email_next_attempt_at: nextAttemptAt(30) });
      return 0;
    }
    const provider = await providerRequest(key, row);
    const event = provider?.ok ? provider.value.last_event : null;
    if (event === "delivered" || event === "opened" || event === "clicked") {
      await updateEmail(row, {
        email_status: "delivered",
        email_delivered_at: new Date().toISOString(),
        email_error_code: null,
      });
    } else if (event === "bounced" || event === "failed" || event === "complained") {
      await updateEmail(row, { email_status: "failed", email_error_code: `provider_${event}` });
    } else {
      await updateEmail(row, {
        email_next_attempt_at: nextAttemptAt(30),
        email_error_code: provider?.ok ? null : "tracking_temporarily_unavailable",
      });
    }
    return 0;
  }

  if (age(row.email_first_attempt_at) >= 23 * 3600000) {
    await updateEmail(row, {
      email_status: "delivery_unconfirmed",
      email_error_code: "retry_window_closed",
    });
    return 0;
  }
  const provider = await providerRequest(key, row);
  const id = provider?.value.id;
  if (provider?.ok && typeof id === "string" && providerIdPattern.test(id)) {
    await updateEmail(row, {
      email_status: "provider_accepted",
      email_provider_id: id,
      email_accepted_at: new Date().toISOString(),
      email_next_attempt_at: nextAttemptAt(10),
      email_error_code: null,
    });
  } else {
    const permanent =
      provider &&
      provider.status >= 400 &&
      provider.status < 500 &&
      ![408, 409, 425, 429].includes(provider.status);
    await updateEmail(row, {
      email_status: permanent
        ? "failed"
        : row.email_attempts >= 8
          ? "delivery_unconfirmed"
          : "queued",
      email_error_code: permanent ? "provider_rejected" : "provider_response_unconfirmed",
      email_next_attempt_at: nextAttemptAt(Math.min(180, 5 * 2 ** (row.email_attempts - 1))),
    });
  }
  return 1;
}
