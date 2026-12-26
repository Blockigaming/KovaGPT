import { handleSmsHook } from "./handler.mjs";

Deno.serve((request) =>
  handleSmsHook(request, {
    secret: Deno.env.get("SEND_SMS_HOOK_SECRET"),
    apiKey: Deno.env.get("CONTIGUITY_API_KEY"),
    async reserve(requestHash: string, destinationHash: string) {
      const url = Deno.env.get("SUPABASE_URL");
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!url || !key) return false;
      const response = await fetch(`${url}/rest/v1/rpc/kova_reserve_sms_delivery`, {
        method: "POST",
        signal: AbortSignal.timeout(1200),
        redirect: "error",
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          p_request_hash: requestHash,
          p_destination_hash: destinationHash,
        }),
      });
      return response.ok && (await response.json()) === true;
    },
  }),
);
