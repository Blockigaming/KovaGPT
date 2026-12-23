// Only the existing clock may request a batch. The request cannot supply a task,
// prompt, owner, provider or endpoint. Supabase also verifies the gateway JWT.
import { timingSafeEqual } from "node:crypto";
import { runScheduledExecutionBatch } from "../../src/lib/scheduled-execution.server.ts";
import {
  getAiProviderConfig,
  providerCapabilityConfigured,
} from "../../src/lib/ai/provider.server.ts";
import { runtimeEnv } from "../../src/lib/runtime-env.server.ts";

function reply(status, data = {}) {
  return Response.json(
    { ok: status === 200, ...data },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply(405);
  const secret = runtimeEnv("SCHEDULED_TASK_SECRET");
  if (!secret || secret.length < 32) return reply(503);
  const encoder = new TextEncoder();
  const expected = encoder.encode(secret);
  const supplied = encoder.encode(request.headers.get("x-kova-task-secret") ?? "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied))
    return reply(401);

  try {
    // Refuse an Azure or ambiguous provider before publishing a heartbeat or claiming work.
    if (
      runtimeEnv("KOVA_TEXT_PROVIDER") !== "openai" ||
      !providerCapabilityConfigured("chat") ||
      getAiProviderConfig("chat").provider !== "openai"
    )
      return reply(503);
    const { claimed, complete, failed } = await runScheduledExecutionBatch({ limit: 1 });
    return reply(200, { claimed, complete, failed });
  } catch {
    return reply(503);
  }
});
