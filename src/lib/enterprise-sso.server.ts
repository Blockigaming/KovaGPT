import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { resolveAnonymousClientKey } from "@/lib/chat-ingress.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { resolveKovaAuthMode, supabaseAuthEnabled } from "@/lib/kova-auth-contract.mjs";
import { configuredOrganizationSsoProvider } from "@/lib/organization-domain.server";
import { normalizeOrganizationDomain } from "@/lib/organization-policy.mjs";

const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function startEnterpriseSso(request: Request) {
  const unavailable = () =>
    reply({ error: "Enterprise sign-in is unavailable for this domain." }, 404);
  if (isCrossSiteMutation(request) || !supabaseAuthEnabled(resolveKovaAuthMode()))
    return unavailable();
  let domain: string;
  try {
    domain = normalizeOrganizationDomain((await readBoundedJsonObject(request, 1024)).domain);
  } catch {
    return reply({ error: "Enter a valid work email domain." }, 400);
  }
  const db = supabaseAdmin as unknown as SupabaseClient;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  try {
    const limit = await consumeApplicationRateLimit({
      identity: resolveAnonymousClientKey(request.headers),
      action: "enterprise_sso_begin",
      limit: 12,
      windowSeconds: 900,
    });
    if (!limit.allowed)
      return reply(
        { error: "Enterprise sign-in could not start. Try again later." },
        limit.status === "limited" ? 429 : 503,
      );
    const result = await db
      .from("organization_domains")
      .select("id,organization_id,domain,state,challenge_token,verification_expires_at")
      .eq("domain", domain)
      .eq("state", "verified")
      .gt("verification_expires_at", new Date().toISOString())
      .abortSignal(signal)
      .maybeSingle();
    const verified = result.data;
    if (result.error || !verified) return unavailable();
    const [connection, contract, organization] = await Promise.all([
      db
        .from("organization_sso_connections")
        .select("provider_id")
        .eq("organization_id", verified.organization_id)
        .eq("domain_id", verified.id)
        .eq("state", "configured")
        .abortSignal(signal)
        .maybeSingle(),
      db
        .from("enterprise_workspace_contracts")
        .select("organization_id")
        .eq("organization_id", verified.organization_id)
        .eq("state", "active")
        .or(`valid_until.is.null,valid_until.gt.${new Date().toISOString()}`)
        .contains("plan", { entitlements: { features: { sso: true } } })
        .abortSignal(signal)
        .maybeSingle(),
      db
        .from("organizations")
        .select("id")
        .eq("id", verified.organization_id)
        .eq("state", "active")
        .abortSignal(signal)
        .maybeSingle(),
    ]);
    if ([connection, contract, organization].some((row) => row.error || !row.data))
      return unavailable();
    const providerId = configuredOrganizationSsoProvider(verified.organization_id, verified);
    if (connection.data?.provider_id !== providerId) return unavailable();
    return reply({ providerId });
  } catch {
    return unavailable();
  }
}
