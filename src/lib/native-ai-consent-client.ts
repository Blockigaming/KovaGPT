import { supabase } from "@/integrations/supabase/client";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { NATIVE_AI_CONSENT_PATH, NATIVE_AI_CONSENT_VERSION } from "./native-ai-consent-policy.mjs";

export type NativeAIConsent = { version: string; decided: boolean; accepted: boolean };

export async function nativeAIConsent(
  ownerId: string,
  signal: AbortSignal,
  decision?: boolean,
): Promise<NativeAIConsent | null> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (deadline.aborted || session?.user.id !== ownerId || !session.access_token)
    throw new Error("native_consent_identity_changed");
  const response = await fetch(NATIVE_AI_CONSENT_PATH, {
    method: decision === undefined ? "GET" : "POST",
    cache: "no-store",
    signal: deadline,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "X-Kova-Expected-User": ownerId,
      ...(decision === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(decision === undefined
      ? {}
      : { body: JSON.stringify({ version: NATIVE_AI_CONSENT_VERSION, accepted: decision }) }),
  });
  if (response.status === 404 && decision === undefined) return null;
  if (!response.ok) throw new Error("native_ai_consent_unavailable");
  const bytes = await readResponseBytesBounded(response, 1024, {
    signal: deadline,
    timeoutMs: 15000,
  });
  if (deadline.aborted) throw new Error("native_consent_canceled");
  const result = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (
    result?.version !== NATIVE_AI_CONSENT_VERSION ||
    typeof result.decided !== "boolean" ||
    typeof result.accepted !== "boolean" ||
    (result.accepted && !result.decided) ||
    (decision !== undefined && (!result.decided || result.accepted !== decision))
  )
    throw new Error("native_ai_consent_unverified");
  return result;
}
