import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasGoogleCapability } from "./google-account-policy.mjs";
import {
  canUsePaidGoogleConnector,
  getGoogleConnection,
  getValidGoogleAccessToken,
  logAudit,
} from "./google-oauth.server";
import { enforceGoogleRateLimit } from "./google-rate-limit.server";
import { assertLockdownAllows } from "./lockdown-policy.mjs";
import { readProviderJsonObject } from "./provider-response.server.mjs";

type Service = "gmail" | "google-calendar" | "google-drive" | "google-docs";
const capability = {
  gmail: "gmail.read",
  "google-calendar": "calendar.read",
  "google-drive": "drive.read",
  "google-docs": "drive.read",
} as const;

// Exercise the actual list API. Request only a response marker or a count,
// never subject lines, event summaries, filenames or document contents.
function checkRequest(service: Service) {
  const nonce = crypto.randomUUID();
  if (service === "gmail") {
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.searchParams.set("maxResults", "1");
    url.searchParams.set("q", "subject:" + nonce);
    url.searchParams.set("fields", "resultSizeEstimate");
    return url;
  }
  if (service === "google-calendar") {
    const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    url.searchParams.set("q", nonce);
    url.searchParams.set("maxResults", "1");
    url.searchParams.set("fields", "kind");
    return url;
  }
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  const doc =
    service === "google-docs" ? " and mimeType = 'application/vnd.google-apps.document'" : "";
  url.searchParams.set("q", "trashed = false and name = '" + nonce + "'" + doc);
  url.searchParams.set("pageSize", "1");
  url.searchParams.set("fields", "kind");
  return url;
}

export async function verifyGoogleRead(
  owner: string,
  service: Service,
  id: string,
  revision: number,
) {
  if (!Object.hasOwn(capability, service) || !id || !Number.isSafeInteger(revision) || revision < 1)
    throw new Error("invalid_target");
  const required = capability[service];
  const guard = async () => {
    await assertLockdownAllows(supabaseAdmin, owner, "connector_read");
    if (
      (service === "gmail" || service === "google-docs") &&
      !(await canUsePaidGoogleConnector(owner))
    )
      throw new Error("plan_required");
  };
  await guard();
  const denied = await enforceGoogleRateLimit(owner, "verify_read", 12);
  if (denied) throw new Error(denied.status === 429 ? "check_limited" : "check_failed");
  const account = async () => {
    const row = await getGoogleConnection(owner, id);
    if (
      row.id !== id ||
      row.user_id !== owner ||
      row.revoked_at ||
      !row.google_sub ||
      !row.grant_id ||
      row.reauthorization_required ||
      !hasGoogleCapability(row.scopes, required)
    )
      throw new Error("grant_changed");
    return row;
  };
  const initial = await account();
  if (initial.credential_revision !== revision) throw new Error("grant_changed");
  const token = await getValidGoogleAccessToken(owner, {
    connectionId: id,
    grantId: initial.grant_id,
    expectedGoogleSub: initial.google_sub!,
    capability: required,
  });
  if (typeof token !== "string" || !token.trim()) throw new Error("grant_changed");
  const current = async () => {
    await guard();
    const row = await account();
    if (row.grant_id !== initial.grant_id || row.google_sub !== initial.google_sub)
      throw new Error("grant_changed");
    return row.credential_revision;
  };
  // Refresh may rotate only the credential. Pin that revision for this request.
  const activeRevision = await current();
  let success = false;
  try {
    const response = await fetch(checkRequest(service), {
      method: "GET",
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(
        response.status === 429
          ? "check_limited"
          : response.status === 401 || response.status === 403
            ? "grant_changed"
            : "check_failed",
      );
    }
    const result = await readProviderJsonObject(response, 8192);
    if (
      "error" in result ||
      "errors" in result ||
      (service === "gmail"
        ? !(
            typeof result.resultSizeEstimate === "number" &&
            Number.isSafeInteger(result.resultSizeEstimate) &&
            result.resultSizeEstimate >= 0
          )
        : result.kind !== (service === "google-calendar" ? "calendar#events" : "drive#fileList"))
    )
      throw new Error("check_failed");
    if ((await current()) !== activeRevision) throw new Error("grant_changed");
    success = true;
  } finally {
    await logAudit({
      userId: owner,
      provider: "google",
      action: "verify_read",
      status: success ? "success" : "failure",
      resourceId: id,
      metadata: { service },
    });
  }
}
