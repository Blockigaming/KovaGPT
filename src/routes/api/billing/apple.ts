import { createFileRoute } from "@tanstack/react-router";
import { requireVerifiedUser, assertNotBanned } from "@/lib/api-auth.server";
import { rejectCrossSiteRequest } from "@/lib/http-security.server";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { appleStoreCatalog, syncAppleStorePurchase } from "@/lib/apple-store.server";

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", Vary: "Authorization, Cookie" },
  });

export const Route = createFileRoute("/api/billing/apple")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireVerifiedUser(request);
          if (auth instanceof Response) return auth;
          if (new URL(request.url).searchParams.get("expectedUserId") !== auth.userId)
            return reply({ error: "account_changed" }, 409);
          const ban = await assertNotBanned(auth);
          if (ban) return ban;
          const result = await appleStoreCatalog(auth.supabaseAdmin, auth.userId);
          if (auth.revalidateSession && !(await auth.revalidateSession()))
            return reply({ error: "account_changed" }, 409);
          return reply(result);
        } catch {
          return reply({ error: "apple_store_unavailable" }, 503);
        }
      },
      POST: async ({ request }) => {
        const csrf = rejectCrossSiteRequest(request);
        if (csrf) return csrf;
        try {
          const auth = await requireVerifiedUser(request);
          if (auth instanceof Response) return auth;
          const ban = await assertNotBanned(auth);
          if (ban) return ban;
          if (!request.headers.get("content-type")?.startsWith("application/json"))
            return reply({ error: "invalid_request" }, 400);
          const bytes = await readResponseBytesBounded(request, 2048, {
            signal: request.signal,
            timeoutMs: 3000,
          });
          const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          if (
            !data ||
            typeof data !== "object" ||
            Array.isArray(data) ||
            Object.keys(data).length !== 2 ||
            typeof data.transactionId !== "string" ||
            !/^[0-9]{1,64}$/u.test(data.transactionId)
          )
            return reply({ error: "invalid_request" }, 400);
          if (data.expectedUserId !== auth.userId) return reply({ error: "account_changed" }, 409);
          const rate = await consumeApplicationRateLimit({
            identity: `user:${auth.userId}`,
            action: "apple_store_reconcile",
            limit: 60,
            windowSeconds: 3600,
          });
          if (!rate.allowed)
            return reply(
              { error: "apple_store_try_later" },
              rate.status === "unavailable" ? 503 : 429,
            );
          const result = await syncAppleStorePurchase(
            auth.supabaseAdmin,
            auth.userId,
            data.transactionId,
            request.signal,
          );
          if (auth.revalidateSession && !(await auth.revalidateSession()))
            return reply({ error: "account_changed" }, 409);
          return reply(result);
        } catch {
          return reply({ error: "apple_store_unavailable" }, 503);
        }
      },
    },
  },
});
