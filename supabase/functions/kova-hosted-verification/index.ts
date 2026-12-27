import { verifyHosted } from "./handler.mjs";

const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const url = Deno.env.get("SUPABASE_URL");
Deno.serve((request) =>
  verifyHosted(request, {
    serviceKey,
    secret: Deno.env.get("SEND_SMS_HOOK_SECRET"),
    apiKey: Deno.env.get("CONTIGUITY_API_KEY"),
    async rpc(name: string, args: Record<string, unknown>) {
      if (
        !url ||
        !serviceKey ||
        !["kova_hosted_verification", "kova_reserve_sms_delivery"].includes(name)
      )
        throw new Error("unavailable");
      const response = await fetch(new URL("/rest/v1/rpc/" + name, url), {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(1800),
        headers: {
          apikey: serviceKey,
          authorization: "Bearer " + serviceKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(args),
      });
      if (!response.ok) throw new Error("unavailable");
      return response.json();
    },
  }),
);
