import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { optionalUser } from "@/lib/api-auth.server";
import type { SupabaseClient } from "@supabase/supabase-js";

// Enable only after AdSense site approval and the certified CMP are configured.
export const getAdSenseConfiguration = createServerFn({ method: "GET" }).handler(async () => {
  setResponseHeader("Cache-Control", "private, no-store");
  setResponseHeader("Vary", "Cookie, Authorization");
  if (runtimeEnv("KOVA_ADSENSE_ENABLED") !== "true") return { enabled: false };
  const auth = await optionalUser(getRequest());
  if (auth instanceof Response) return { enabled: false };
  if (!auth) return { enabled: true };
  const { data, error } = await (auth.supabaseAdmin as unknown as SupabaseClient)
    .rpc("read_enterprise_organization_scope", { p_actor: auth.userId, p_organization_id: null })
    .abortSignal(AbortSignal.timeout(5000));
  // Ad-free is a non-consumptive member benefit. Unknown authority suppresses
  // the optional ad until it can be read; it never grants execution or credit.
  if (error || !Array.isArray(data)) return { enabled: false };
  return {
    enabled: !data.some(
      (scope) => scope.active === true && scope.role && scope.features?.adFree === true,
    ),
  };
});
