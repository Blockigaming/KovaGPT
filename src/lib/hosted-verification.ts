import type { Session } from "@supabase/supabase-js";
import { SUPABASE_BROWSER_CONFIG } from "@/integrations/supabase/config";
import { resolveLegacyAuthContext } from "@/integrations/supabase/client";
import { hostedVerificationProject } from "@/lib/auth-security.mjs";

export interface VerificationStatus {
  ok: true;
  enabled: boolean;
  required: boolean;
  trusted: boolean;
  sms: boolean;
  remaining: number;
  fresh?: boolean;
  canManage?: boolean;
  maskedPhone?: string;
  devices?: { id: string; current: boolean }[];
  pending?: { id: string; expiresAt: string }[];
  codes?: string[];
  code?: string;
  id?: string;
}

export function hostedVerificationAvailable() {
  return hostedVerificationProject(SUPABASE_BROWSER_CONFIG.url);
}

export async function hostedVerification(
  session: Session,
  action: string,
  input: { id?: string; code?: string } = {},
  signal?: AbortSignal,
): Promise<VerificationStatus> {
  if (!hostedVerificationAvailable() || !session?.user.id || !session.access_token)
    throw new Error("verification_unavailable");
  const context = await resolveLegacyAuthContext();
  async function check() {
    signal?.throwIfAborted();
    const current = await context.auth.getSession();
    context.assertCurrent();
    signal?.throwIfAborted();
    if (
      current.error ||
      current.data.session?.access_token !== session.access_token ||
      current.data.session?.user.id !== session.user.id
    )
      throw new Error("verification_account_changed");
  }
  await check();
  const response = await fetch("/api/auth/mfa/factors", {
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
      "X-Kova-Owner": session.user.id,
    },
    body: JSON.stringify({ action, id: input.id, code: input.code }),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("verification_rejected");
  const data = await response.json();
  await check();
  if (
    data?.ok !== true ||
    (action === "status" &&
      (typeof data.required !== "boolean" ||
        typeof data.enabled !== "boolean" ||
        (data.required && !data.enabled)))
  )
    throw new Error("verification_unavailable");
  return data;
}
