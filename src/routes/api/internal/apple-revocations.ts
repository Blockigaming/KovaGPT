import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqualText } from "@/lib/http-security.server";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { runAppleRevocationBatch } from "@/lib/kova-apple-auth.server";

export const Route = createFileRoute("/api/internal/apple-revocations")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = runtimeEnv("KOVA_APPLE_REVOCATION_WORKER_SECRET");
        const headers = { "Cache-Control": "no-store" };
        if (!secret || secret.length < 32)
          return Response.json({ error: "worker_unavailable" }, { status: 503, headers });
        const supplied = /^Bearer\s+(.+)$/iu.exec(
          request.headers.get("authorization")?.trim() ?? "",
        )?.[1];
        if (!supplied || !timingSafeEqualText(supplied, secret))
          return Response.json({ error: "unauthorized" }, { status: 401, headers });
        if (new URL(request.url).search) {
          void request.body?.cancel().catch(() => {});
          return Response.json({ error: "arguments_not_supported" }, { status: 400, headers });
        }
        // HTTP adapters can represent a bodyless POST as an empty stream.
        // Accept only zero actual bytes; Content-Length alone proves nothing.
        try {
          await readResponseBytesBounded(request, 0, { signal: request.signal });
        } catch {
          return Response.json({ error: "arguments_not_supported" }, { status: 400, headers });
        }
        try {
          return Response.json(
            await runAppleRevocationBatch(
              AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
            ),
            { headers },
          );
        } catch {
          return Response.json({ error: "worker_unavailable" }, { status: 503, headers });
        }
      },
    },
  },
});
