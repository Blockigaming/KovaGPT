import type { SupabaseClient } from "@supabase/supabase-js";
import { pricingRegistryIds } from "@/lib/pricing/pricing-administration.mjs";
import { quoteEnterpriseProviderUsage } from "@/lib/enterprise-provider-pricing.mjs";
import { EnterpriseRequestError } from "@/lib/enterprise-principal.server";

export async function enterpriseProviderQuote(input: {
  db: SupabaseClient;
  organizationId: string;
  provider: "openai" | "elevenlabs";
  model: string;
  capability: string;
  maximumUsage: Record<string, number>;
  signal: AbortSignal;
}) {
  const { db, provider, model, signal } = input;
  const now = new Date().toISOString();
  const deadline = () => AbortSignal.any([signal, AbortSignal.timeout(6000)]);
  const version = await db
    .from("api_pricing_versions")
    .select("*")
    .eq("currency", "USD")
    .eq("status", "approved")
    .lte("effective_at", now)
    .gt("expires_at", now)
    .order("version", { ascending: false })
    .limit(1)
    .abortSignal(deadline())
    .maybeSingle();
  if (version.error || !version.data?.approved_by || !version.data.approved_at)
    throw new EnterpriseRequestError("enterprise_provider_pricing_unavailable");
  const prices = await db
    .from("upstream_price_registry")
    .select("*")
    .in("id", pricingRegistryIds(version.data))
    .eq("provider", provider)
    .eq("upstream_model", model)
    .eq("currency", "USD")
    .eq("active", true)
    .eq("verification_status", "approved")
    .lte("effective_at", now)
    .gt("expires_at", now)
    .limit(257)
    .abortSignal(deadline());
  if (prices.error || !prices.data || prices.data.length > 256)
    throw new EnterpriseRequestError("enterprise_provider_pricing_unavailable");
  const priceRows = prices.data as Record<string, unknown>[];
  const maximumCost = Math.max(
    1,
    quoteEnterpriseProviderUsage(priceRows, provider, model, input.maximumUsage),
  );
  const recheck = async () => {
    const at = new Date().toISOString();
    const [current, rows, controls] = await Promise.all([
      db
        .from("api_pricing_versions")
        .select("id")
        .eq("id", version.data.id)
        .eq("status", "approved")
        .lte("effective_at", at)
        .gt("expires_at", at)
        .abortSignal(deadline())
        .maybeSingle(),
      db
        .from("upstream_price_registry")
        .select("*")
        .in(
          "id",
          priceRows.map((row) => row.id),
        )
        .eq("active", true)
        .eq("verification_status", "approved")
        .lte("effective_at", at)
        .gt("expires_at", at)
        .abortSignal(deadline()),
      db
        .from("api_emergency_controls")
        .select("scope_type,scope_id")
        .eq("active", true)
        .limit(1001)
        .abortSignal(deadline()),
    ]);
    if (
      current.error ||
      !current.data ||
      rows.error ||
      rows.data?.length !== priceRows.length ||
      controls.error ||
      !controls.data ||
      controls.data.length > 1000 ||
      controls.data.some(
        (entry) =>
          entry.scope_type === "global" ||
          (entry.scope_type === "provider" && entry.scope_id === provider) ||
          (entry.scope_type === "model" && entry.scope_id === model) ||
          (entry.scope_type === "capability" && entry.scope_id === input.capability) ||
          (entry.scope_type === "plan" && entry.scope_id === "enterprise") ||
          (entry.scope_type === "organization" && entry.scope_id === input.organizationId),
      )
    )
      throw new EnterpriseRequestError("enterprise_provider_pricing_unavailable");
    for (const row of rows.data) {
      const expected = priceRows.find((price) => price.id === row.id);
      if (
        !expected ||
        [
          "provider",
          "upstream_model",
          "billing_dimension",
          "currency",
          "unit_price",
          "unit_quantity",
        ].some((key) => String(row[key]) !== String(expected[key]))
      )
        throw new EnterpriseRequestError("enterprise_provider_pricing_changed");
    }
  };
  await recheck();
  return {
    maximumCost,
    recheck,
    settle(usage: Record<string, number>) {
      if (
        Object.keys(usage).sort().join() !== Object.keys(input.maximumUsage).sort().join() ||
        Object.entries(usage).some(([key, value]) => value > input.maximumUsage[key])
      )
        throw new EnterpriseRequestError("enterprise_provider_receipt_invalid");
      const cost = quoteEnterpriseProviderUsage(priceRows, provider, model, usage);
      if (cost > maximumCost)
        throw new EnterpriseRequestError("enterprise_provider_receipt_invalid");
      return cost;
    },
  };
}
