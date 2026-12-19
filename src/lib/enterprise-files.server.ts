import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";
import { waitForPromiseWithSignal } from "@/lib/ai/provider-transport.server.mjs";
import { transferEnterpriseWorkBytes as transferEnterpriseStorageBytes } from "@/lib/work-output-publisher.mjs";
import {
  LIBRARY_ORIGINAL_BUCKET,
  LIBRARY_ORIGINAL_MAX_BYTES,
  LibraryOriginalError,
  originalDocumentSha256,
  validateOriginalDocument,
} from "@/lib/library-original-policy.mjs";
import {
  EnterpriseRequestError,
  enterpriseErrorResponse,
  recheckEnterprisePrincipal,
} from "@/lib/enterprise-principal.server";

const querySchema = z.strictObject({
  kind: z.literal("file"),
  organizationId: z.uuid(),
  operation: z.enum(["list", "download", "upload", "delete"]),
  id: z.uuid().optional(),
  generation: z.uuid().optional(),
  requestId: z.uuid().optional(),
});
const rowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  owner_id: z.uuid(),
  source: z.literal("upload"),
  generation: z.uuid(),
  storage_path: z.string(),
  file_name: z.string().max(200),
  mime_type: z.string(),
  size_bytes: z.number().int().min(8).max(LIBRARY_ORIGINAL_MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  state: z.enum(["pending", "ready", "deleting", "deleted"]),
  storage_write_state: z.enum(["unstarted", "inflight", "confirmed", "rejected"]),
  storage_write_id: z.uuid().nullable(),
});
type FileRecord = z.infer<typeof rowSchema>;
type StorageWriteRecord = Pick<
  FileRecord,
  | "id"
  | "owner_id"
  | "generation"
  | "storage_path"
  | "size_bytes"
  | "sha256"
  | "storage_write_state"
  | "storage_write_id"
> & { source: "upload" | "work" };
const json = (value: unknown) =>
  Response.json(value, { headers: { "Cache-Control": "no-store", Vary: "Cookie, Authorization" } });
function record(value: unknown, org: string, id: string, generation?: string) {
  const item = rowSchema.parse(value);
  if (
    item.organization_id !== org ||
    item.id !== id ||
    (generation && item.generation !== generation) ||
    !["pdf", "docx", "xlsx", "pptx"].some(
      (extension) => item.storage_path === `enterprise/${org}/${item.generation}.${extension}`,
    )
  )
    throw new EnterpriseRequestError("enterprise_file_invalid");
  return item;
}
async function rpc(
  db: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
) {
  const result = await db
    .rpc(name, args)
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(10_000)]));
  if (result.error) {
    const status =
      (
        {
          "42501": 403,
          "54000": 429,
          "23505": 409,
          "40001": 409,
          P0002: 404,
          "22023": 400,
        } as Record<string, number>
      )[result.error.code] ?? 503;
    throw new EnterpriseRequestError(
      status === 429 ? "enterprise_storage_or_upload_limit" : "enterprise_file_unavailable",
      status,
    );
  }
  return result.data;
}
export async function readEnterpriseStoredBytes(
  db: SupabaseClient,
  item: Pick<FileRecord, "storage_path" | "size_bytes" | "sha256">,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const response = await waitForPromiseWithSignal(
    db.storage.from(LIBRARY_ORIGINAL_BUCKET).download(item.storage_path),
    signal,
  );
  signal.throwIfAborted();
  if (response.error || !response.data || response.data.size !== item.size_bytes)
    throw new EnterpriseRequestError("enterprise_file_unavailable");
  const value = new Uint8Array(await waitForPromiseWithSignal(response.data.arrayBuffer(), signal));
  if ((await originalDocumentSha256(value)) !== item.sha256)
    throw new EnterpriseRequestError("enterprise_file_unavailable");
  return value;
}

export function enterpriseStorageUploadOutcome(
  result: {
    data: { path: string } | null;
    error: { name: string; status?: number } | null;
  },
  path: string,
): "confirmed" | "rejected" | "uncertain" {
  if (!result.error && result.data?.path === path) return "confirmed";
  // Timeouts, conflicts, generic 400s and 5xx never establish an unused write.
  if (
    result.error?.name === "StorageApiError" &&
    [401, 403, 404, 405, 413, 415, 422].includes(result.error.status ?? 0)
  )
    return "rejected";
  return "uncertain";
}

export async function finishEnterpriseStoredWrite(
  db: SupabaseClient,
  item: StorageWriteRecord,
  attemptId: string,
  outcome: "confirmed" | "rejected",
) {
  // Receipts bind the stored owner and exact attempt, even after revocation.
  const result = await rpc(
    db,
    item.source === "work" ? "finish_enterprise_work_output_write" : "finish_enterprise_file_write",
    {
      p_actor: item.owner_id,
      p_id: item.id,
      p_generation: item.generation,
      p_attempt: attemptId,
      p_outcome: outcome,
    },
    AbortSignal.timeout(10_000),
  );
  if (result !== true)
    throw new EnterpriseRequestError("enterprise_storage_write_unconfirmed", 409);
}

export async function reconcileEnterpriseStoredWrite(
  db: SupabaseClient,
  item: StorageWriteRecord,
  signal: AbortSignal,
) {
  if (item.storage_write_state !== "inflight") return;
  try {
    await readEnterpriseStoredBytes(db, item, signal);
    if (!item.storage_write_id) throw new Error("enterprise_storage_write_missing");
    await finishEnterpriseStoredWrite(db, item, item.storage_write_id, "confirmed");
  } catch {
    throw new EnterpriseRequestError("enterprise_storage_upload_unresolved", 409);
  }
}

export async function handleEnterpriseFiles(request: Request) {
  if (request.method !== "GET" && isCrossSiteMutation(request))
    return enterpriseErrorResponse(new EnterpriseRequestError("cross_site_request_blocked", 403));
  const auth = await requireVerifiedUser(request);
  if (auth instanceof Response) return auth;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]);
  try {
    const query = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    if (
      (request.method === "GET") !== ["list", "download"].includes(query.operation) ||
      (query.operation !== "list" && !query.id) ||
      (["download", "delete"].includes(query.operation) && !query.generation) ||
      (query.operation === "upload" && !query.requestId)
    )
      throw new EnterpriseRequestError("enterprise_file_request_invalid", 400);
    await recheckEnterprisePrincipal(request, auth, "uploads");
    const rate = await consumeApplicationRateLimit({
      identity: `user:${auth.userId}`,
      action: "enterprise_files",
      limit: 30,
      windowSeconds: 60,
    });
    if (!rate.allowed)
      throw new EnterpriseRequestError(
        "enterprise_file_rate_limited",
        rate.status === "limited" ? 429 : 503,
      );
    const db = auth.supabaseAdmin as unknown as SupabaseClient;
    const args = {
      p_actor: auth.userId,
      p_org: query.organizationId,
      p_id: query.id ?? null,
      p_generation: query.generation ?? null,
    };
    if (query.operation === "list") {
      const result = await rpc(
        db,
        "access_enterprise_file",
        { ...args, p_operation: "list" },
        signal,
      );
      await recheckEnterprisePrincipal(request, auth, "uploads");
      return json(result);
    }
    if (query.operation === "download") {
      const item = record(
        await rpc(db, "access_enterprise_file", { ...args, p_operation: "read" }, signal),
        query.organizationId,
        query.id!,
        query.generation,
      );
      const value = await readEnterpriseStoredBytes(db, item, signal);
      await rpc(db, "access_enterprise_file", { ...args, p_operation: "read" }, signal);
      await recheckEnterprisePrincipal(request, auth, "uploads");
      return new Response(value as BodyInit, {
        headers: {
          "Content-Type": item.mime_type,
          "Content-Length": String(value.length),
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(item.file_name)}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox",
          "Cross-Origin-Resource-Policy": "same-origin",
          Vary: "Cookie, Authorization",
        },
      });
    }
    if (query.operation === "delete") {
      const item = record(
        await rpc(db, "access_enterprise_file", { ...args, p_operation: "retire" }, signal),
        query.organizationId,
        query.id!,
        query.generation,
      );
      if (item.state !== "deleted") {
        await reconcileEnterpriseStoredWrite(db, item, signal);
        const removed = await waitForPromiseWithSignal(
          db.storage.from(LIBRARY_ORIGINAL_BUCKET).remove([item.storage_path]),
          signal,
        );
        if (removed.error) throw new EnterpriseRequestError("enterprise_file_delete_unconfirmed");
        await rpc(db, "access_enterprise_file", { ...args, p_operation: "deleted" }, signal);
      }
      return json({ ok: true });
    }
    const type = request.headers.get("content-type") ?? "";
    if (!type.startsWith("multipart/form-data;"))
      throw new EnterpriseRequestError("enterprise_file_form_required", 415);
    const body = await readResponseBytesBounded(
      new Response(request.body, { headers: request.headers }),
      LIBRARY_ORIGINAL_MAX_BYTES + 250_000,
      { signal, timeoutMs: 15_000 },
    );
    const form = await new Response(body as BodyInit, {
      headers: { "Content-Type": type },
    }).formData();
    const file = form.get("file"),
      text = form.get("text");
    if ([...form.keys()].length !== 2 || !(file instanceof File) || typeof text !== "string")
      throw new EnterpriseRequestError("enterprise_file_form_invalid", 400);
    const document = validateOriginalDocument({
      id: query.id,
      name: file.name,
      contentType: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
      text,
    });
    await recheckEnterprisePrincipal(request, auth, "uploads");
    const item = record(
      await rpc(
        db,
        "reserve_enterprise_file_upload",
        {
          p_actor: auth.userId,
          p_org: query.organizationId,
          p_req: query.requestId,
          p_id: document.id,
          p_name: document.name,
          p_mime: document.contentType,
          p_size: document.bytes.length,
          p_sha256: await originalDocumentSha256(document.bytes),
          p_text: document.text,
        },
        signal,
      ),
      query.organizationId,
      query.id!,
    );
    if (item.state === "pending") {
      const attemptId = crypto.randomUUID();
      await transferEnterpriseStorageBytes({
        async claim() {
          return z
            .object({
              claimed: z.boolean(),
              attemptId: z.uuid(),
              state: z.enum(["inflight", "confirmed"]),
            })
            .parse(
              await rpc(
                db,
                "claim_enterprise_file_write",
                {
                  p_actor: auth.userId,
                  p_org: query.organizationId,
                  p_id: item.id,
                  p_generation: item.generation,
                  p_attempt: attemptId,
                },
                signal,
              ),
            );
        },
        async upload() {
          return enterpriseStorageUploadOutcome(
            await waitForPromiseWithSignal(
              db.storage.from(LIBRARY_ORIGINAL_BUCKET).upload(item.storage_path, document.bytes, {
                contentType: document.contentType,
                upsert: false,
              }),
              signal,
            ),
            item.storage_path,
          );
        },
        verify: () => readEnterpriseStoredBytes(db, item, signal),
        finish: (attempt, outcome) => finishEnterpriseStoredWrite(db, item, attempt, outcome),
      });
      await recheckEnterprisePrincipal(request, auth, "uploads");
      await rpc(
        db,
        "access_enterprise_file",
        { ...args, p_generation: item.generation, p_operation: "publish" },
        signal,
      );
    }
    await recheckEnterprisePrincipal(request, auth, "uploads");
    return json({ id: item.id, generation: item.generation });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof LibraryOriginalError)
      return enterpriseErrorResponse(
        new EnterpriseRequestError("enterprise_file_request_invalid", 400),
      );
    return enterpriseErrorResponse(error);
  }
}
