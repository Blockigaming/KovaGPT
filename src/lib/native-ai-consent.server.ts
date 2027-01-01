import { AsyncLocalStorage } from "node:async_hooks";
import { optionalUser, type AuthedCaller } from "@/lib/api-auth.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import {
  makeNativeAIConsentPolicy,
  nativeAPIRequiresConsent,
  isNativeIOSRequest,
  NATIVE_AI_CONSENT_PATH,
  NATIVE_AI_CONSENT_VERSION,
} from "./native-ai-consent-policy.mjs";
type Rpc = (
  name: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: unknown }>;
const enabled = () => runtimeEnv("KOVA_NATIVE_AI_CONSENT_ENABLED") === "true";
async function rpc(auth: AuthedCaller, name: string, args: Record<string, unknown>) {
  const { data, error } = await (auth.supabaseAdmin.rpc.bind(auth.supabaseAdmin) as unknown as Rpc)(
    name,
    args,
  );
  if (error) throw new Error("native_ai_consent_rpc_failed");
  return data;
}
const policy = makeNativeAIConsentPolicy({
  authenticate: optionalUser,
  read: (auth) => rpc(auth, "kova_native_ai_consent_state", { p_user: auth.userId }),
  decide: (auth, accepted) =>
    rpc(auth, "kova_native_ai_consent_decide", {
      p_user: auth.userId,
      p_version: NATIVE_AI_CONSENT_VERSION,
      p_accepted: accepted,
    }),
  enabled,
});
type NativeRequest = { request: Request };
const key = Symbol.for("kovagpt.native-ai-consent.request");
const shared = globalThis as typeof globalThis & { [key]?: AsyncLocalStorage<NativeRequest> };
const context = shared[key] ?? (shared[key] = new AsyncLocalStorage<NativeRequest>());

export async function nativeAIConsentAdmission(request: Request) {
  if (new URL(request.url).pathname === NATIVE_AI_CONSENT_PATH) return policy.endpoint(request);
  if (!enabled() || !nativeAPIRequiresConsent(request)) return null;
  return policy.requireConsent(request);
}
export function withNativeAIConsentRequest<T>(request: Request, run: () => T): T {
  if (!enabled() || !isNativeIOSRequest(request)) return run();
  return context.run({ request }, run);
}
// Server functions may not use /api routes. Recheck the current account
// consent immediately before shared provider egress, not on the client only.
export async function assertNativeAIProviderConsent(): Promise<void> {
  const scope = context.getStore();
  if (!scope) return;
  const denied = await policy.requireConsent(scope.request);
  if (denied) throw new Error("native_ai_consent_required");
}

export async function nativeAIBackgroundAllowed(
  kind: "scheduled_task" | "chat_summary" | "workspace_index",
  jobId: string,
): Promise<boolean> {
  if (!enabled()) return true;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as Rpc)(
      "kova_native_ai_background_allowed",
      { p_kind: kind, p_job: jobId },
    );
    return !error && data === true;
  } catch {
    return false;
  }
}
