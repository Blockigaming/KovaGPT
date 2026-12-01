import { developerRateError } from "./developer-http-errors.mjs";
import { createHash } from "node:crypto";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import {
  authenticateDeveloper,
  developerDatabase,
  developerFailure,
  developerJson,
} from "./developer-platform.server";
import { developerUuid, developerRequestKey } from "./developer-platform-policy.mjs";
import { developerFileUpload, readDeveloperMultipartFile } from "./developer-file-policy.mjs";

// The RPC enforces ownership and mutation authorization. Recheck its scoped
// receipt and project only the public contract before any serialization.
function publicFileReceipt(
  operation: string,
  data: unknown,
  ownerId: string,
  projectId: string | null,
  input: Record<string, unknown>,
) {
  const unavailable = (): never => {
    throw new Error("developer_file_unavailable");
  };
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return unavailable();
    return value as Record<string, unknown>;
  };
  const receipt = object(data);
  if (operation === "delete") {
    if (receipt.id !== input.id || receipt.deleted !== true) return unavailable();
    return { id: receipt.id, deleted: true };
  }
  const fields = [
    "id",
    "project_id",
    "filename",
    "mime_type",
    "byte_size",
    "content_digest",
    "created_at",
    "expires_at",
  ];
  const record = (value: unknown, content = false) => {
    const row = object(value);
    if (
      typeof row.id !== "string" ||
      typeof row.project_id !== "string" ||
      (projectId !== null && row.project_id !== projectId) ||
      (Object.hasOwn(row, "owner_id") && row.owner_id !== ownerId) ||
      (input.id !== undefined && row.id !== input.id)
    )
      return unavailable();
    return Object.fromEntries(
      [...fields, ...(content ? ["content"] : [])]
        .filter((field) => Object.hasOwn(row, field))
        .map((field) => [field, row[field]]),
    );
  };
  if (operation === "list") {
    if (
      !Array.isArray(receipt.data) ||
      receipt.data.length > 25 ||
      receipt.page !== input.page ||
      typeof receipt.hasMore !== "boolean" ||
      receipt.maximumFiles !== 100 ||
      receipt.maximumBytes !== 2097152
    )
      return unavailable();
    return {
      data: receipt.data.map((row) => record(row)),
      page: receipt.page,
      hasMore: receipt.hasMore,
      maximumFiles: receipt.maximumFiles,
      maximumBytes: receipt.maximumBytes,
    };
  }
  if (operation !== "create" && operation !== "get") return unavailable();
  return record(receipt, operation === "get");
}

export async function handleDeveloperFiles(request: Request, ownerConsole = false) {
  try {
    let ownerId: string,
      keyId: string | null = null,
      projectId: string | null = null;
    const url = new URL(request.url);
    const params = url.searchParams;
    const allowed = new Set(
      request.method === "POST"
        ? ownerConsole
          ? ["project", "key"]
          : []
        : [
            ...(ownerConsole ? ["project"] : []),
            "id",
            ...(request.method === "GET" ? ["page"] : []),
          ],
    );
    for (const name of params.keys()) {
      if (!allowed.has(name) || params.getAll(name).length !== 1)
        throw new Error("developer_input_invalid");
    }
    if (params.has("id") && params.has("page")) throw new Error("developer_input_invalid");
    if (ownerConsole) {
      if (isCrossSiteMutation(request)) throw new Error("developer_origin_invalid");
      const caller = await requireVerifiedUser(request);
      if (caller instanceof Response) return caller;
      if (request.headers.get("x-kova-expected-user") !== caller.userId)
        throw new Error("developer_principal_conflict");
      ownerId = caller.userId;
      if (url.searchParams.has("project"))
        projectId = developerUuid(url.searchParams.get("project"));
      const rate = await consumeApplicationRateLimit({
        identity: `user:${ownerId}`,
        action: "developer_files_console",
        limit: 60,
        windowSeconds: 60,
      });
      const rateError = developerRateError(rate);
      if (rateError) throw rateError;
    } else {
      const identity = await authenticateDeveloper(request);
      if (!identity.capabilities.includes("files")) throw new Error("developer_scope_required");
      ownerId = identity.ownerId;
      keyId = identity.id;
      projectId = identity.project_id;
    }
    const db = developerDatabase();
    let operation: string, input: Record<string, unknown>;
    if (request.method === "POST") {
      if (runtimeEnv("KOVA_DEVELOPER_FILES_ENABLED") !== "true")
        throw new Error("developer_files_disabled");
      const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim();
      if (contentType !== "application/json" && contentType !== "multipart/form-data")
        throw new Error("developer_input_invalid");
      operation = "create";
      if (ownerConsole) {
        if (!projectId) throw new Error("developer_scope_required");
        keyId = developerUuid(url.searchParams.get("key"));
      }
      const requestKey = developerRequestKey(request.headers.get("idempotency-key"));
      input = {
        ...(contentType === "multipart/form-data"
          ? await readDeveloperMultipartFile(request)
          : developerFileUpload(await readBoundedJsonObject(request, 131072, request.signal))),
        requestDigest: createHash("sha256")
          .update(ownerConsole ? `owner-console:${requestKey}` : requestKey)
          .digest("hex"),
      };
    } else if (["GET", "DELETE"].includes(request.method)) {
      const id = params.has("id") ? developerUuid(params.get("id")) : null;
      if (request.method === "DELETE" && id === null) throw new Error("developer_id_invalid");
      const page = params.get("page") ?? "0";
      if (!/^[0-4]$/.test(page)) throw new Error("developer_page_invalid");
      operation = id === null ? "list" : request.method === "DELETE" ? "delete" : "get";
      input = id === null ? { page: Number(page) } : { id };
    } else throw new Error("developer_operation_invalid");
    const result = await db
      .rpc("manage_developer_files", {
        p_owner: ownerId,
        p_key: keyId,
        p_project: projectId,
        p_operation: operation,
        p_input: input,
      })
      .abortSignal(AbortSignal.timeout(10000));
    if (result.error || !result.data) {
      const known = result.error?.message?.match(
        /^developer_(?:file_not_found|file_quota_exceeded|idempotency_conflict|scope_required|file_invalid|owner_unavailable|account_unavailable)$/,
      )?.[0];
      throw new Error(known ?? "developer_file_unavailable");
    }
    return developerJson(
      publicFileReceipt(operation, result.data, ownerId, projectId, input),
      operation === "create" ? 201 : 200,
    );
  } catch (error) {
    return developerFailure(error);
  }
}
