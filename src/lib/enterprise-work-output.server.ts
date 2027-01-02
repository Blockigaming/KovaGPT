import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthedCaller } from "@/lib/api-auth.server";
import type { WorkRun } from "@/lib/work-execution-protocol.mjs";
import type { RunnerOutput, RunnerReceipt } from "@/lib/work-runner-transport.mjs";
import { configuredWorkRunnerAdapter } from "@/lib/work-runner.server";
import { createWorkExecutionRepository } from "@/lib/work-execution.server";
import {
  publishWorkEnterpriseOutput,
  transferEnterpriseWorkBytes,
} from "@/lib/work-output-publisher.mjs";
import { LIBRARY_ORIGINAL_BUCKET } from "@/lib/library-original-policy.mjs";
import {
  readEnterpriseStoredBytes,
  enterpriseStorageUploadOutcome,
  finishEnterpriseStoredWrite,
  reconcileEnterpriseStoredWrite,
} from "@/lib/enterprise-files.server";
import { waitForPromiseWithSignal } from "@/lib/ai/provider-transport.server.mjs";
import {
  EnterpriseRequestError,
  enterpriseErrorResponse,
  recheckEnterprisePrincipal,
} from "@/lib/enterprise-principal.server";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";

const schema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  owner_id: z.uuid(),
  generation: z.uuid(),
  source: z.literal("work"),
  storage_path: z.string(),
  file_name: z.string().max(200),
  mime_type: z.string(),
  size_bytes: z
    .number()
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  state: z.enum(["pending", "ready", "deleting", "deleted"]),
  storage_write_state: z.enum(["unstarted", "inflight", "confirmed", "rejected"]),
  storage_write_id: z.uuid().nullable(),
});
function record(value: unknown, ownerId: string, organizationId?: string, id?: string) {
  const item = schema.parse(value);
  if (
    item.owner_id !== ownerId ||
    (organizationId && item.organization_id !== organizationId) ||
    (id && item.id !== id) ||
    item.storage_path !== `enterprise/${item.organization_id}/${item.generation}.artifact`
  )
    throw new EnterpriseRequestError("work_output_binding_invalid", 403);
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
  if (result.error)
    throw new EnterpriseRequestError(
      "enterprise_work_output_unavailable",
      ({ "42501": 403, "54000": 429, P0002: 404, "40001": 409 } as Record<string, number>)[
        result.error.code
      ] ?? 503,
    );
  return result.data;
}
function proofArgs(run: WorkRun, receipt: RunnerReceipt, output: RunnerOutput) {
  return {
    p_owner_id: run.ownerId,
    p_run_id: run.id,
    p_epoch: run.epoch,
    p_receipt_epoch: receipt.epoch,
    p_step_id: receipt.stepId,
    p_input_hash: receipt.inputHash,
    p_artifact_id: output.artifactId,
    p_sha256: output.sha256,
    p_size_bytes: output.bytes,
    p_mime_type: output.mimeType,
  };
}

export async function publishEnterpriseWorkOutputs(
  caller: AuthedCaller,
  run: WorkRun,
  receipt: RunnerReceipt,
) {
  const db = caller.supabaseAdmin as unknown as SupabaseClient;
  const repository = createWorkExecutionRepository(caller);
  const adapter = configuredWorkRunnerAdapter();
  const signal = AbortSignal.timeout(90_000);
  const outputs: { kind: "enterpriseFile"; id: string }[] = [];
  for (const output of receipt.outputs)
    outputs.push(
      await publishWorkEnterpriseOutput(
        {
          assertLease: repository.assertLease,
          readArtifact: adapter.artifact,
          async findPublishedFile(current, _verified, descriptor) {
            const binding = await db
              .from("enterprise_work_outputs")
              .select("id")
              .eq("owner_id", caller.userId)
              .eq("run_id", current.id)
              .eq("artifact_id", descriptor.artifactId)
              .abortSignal(signal)
              .maybeSingle();
            if (binding.error) throw new Error("work_output_binding_unavailable");
            if (!binding.data) return null;
            const file = await db
              .from("enterprise_workspace_files")
              .select("id")
              .eq("id", binding.data.id)
              .eq("state", "ready")
              .eq("source", "work")
              .abortSignal(signal)
              .maybeSingle();
            if (file.error) throw new Error("work_output_binding_unavailable");
            return file.data?.id ?? null;
          },
          async publishEnterpriseFile(metadata, bytes, proof) {
            const args = proofArgs(proof.run, proof.receipt, proof.output);
            const item = record(
              await rpc(
                db,
                "reserve_enterprise_work_output",
                { ...args, p_file_name: metadata.fileName },
                signal,
              ),
              caller.userId,
              metadata.organizationId,
            );
            if (item.state === "pending") {
              const attemptId = crypto.randomUUID();
              await transferEnterpriseWorkBytes({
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
                        "claim_enterprise_work_output_write",
                        {
                          p_actor: caller.userId,
                          p_id: item.id,
                          p_epoch: proof.run.epoch,
                          p_attempt: attemptId,
                        },
                        signal,
                      ),
                    );
                },
                async upload() {
                  const uploaded = await waitForPromiseWithSignal(
                    db.storage.from(LIBRARY_ORIGINAL_BUCKET).upload(item.storage_path, bytes, {
                      contentType: item.mime_type,
                      upsert: false,
                    }),
                    signal,
                  );
                  return enterpriseStorageUploadOutcome(uploaded, item.storage_path);
                },
                verify: () => readEnterpriseStoredBytes(db, item, signal),
                finish: (attempt, outcome) =>
                  finishEnterpriseStoredWrite(db, item, attempt, outcome),
              });
              await repository.assertLease(proof.run);
              await rpc(
                db,
                "publish_enterprise_work_output",
                { ...args, p_file_id: item.id },
                signal,
              );
            }
            return { ...item, state: "ready" };
          },
          async bindOutput(current, verified, descriptor, fileId) {
            const result = await rpc(
              db,
              "publish_enterprise_work_output",
              { ...proofArgs(current, verified, descriptor), p_file_id: fileId },
              signal,
            );
            if (result?.id !== fileId || result.kind !== "enterpriseFile")
              throw new Error("work_output_binding_unavailable");
            return { kind: "enterpriseFile", id: fileId };
          },
        },
        run,
        receipt,
        output,
      ),
    );
  return outputs;
}

export async function handleEnterpriseWorkOutput(request: Request, auth: AuthedCaller, id: string) {
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]);
  try {
    const query = new URL(request.url).searchParams;
    const remove = request.method === "POST";
    if (remove && (query.get("operation") !== "delete" || isCrossSiteMutation(request)))
      throw new EnterpriseRequestError("work_output_mutation_forbidden", 403);
    await recheckEnterprisePrincipal(request, auth);
    if (remove) {
      const rate = await consumeApplicationRateLimit({
        identity: `user:${auth.userId}`,
        action: "enterprise_work_output_delete",
        limit: 20,
        windowSeconds: 60,
      });
      if (!rate.allowed)
        throw new EnterpriseRequestError(
          "work_output_rate_limited",
          rate.status === "limited" ? 429 : 503,
        );
    }
    const db = auth.supabaseAdmin as unknown as SupabaseClient;
    const args = { p_actor: auth.userId, p_id: id };
    const item = record(
      await rpc(
        db,
        "access_enterprise_work_output",
        { ...args, p_operation: remove ? "retire" : "read" },
        signal,
      ),
      auth.userId,
      undefined,
      id,
    );
    const json = (body: unknown) =>
      Response.json(body, {
        headers: { "Cache-Control": "no-store", Vary: "Cookie, Authorization" },
      });
    if (remove) {
      if (item.state !== "deleted") {
        await reconcileEnterpriseStoredWrite(db, item, signal);
        const removed = await waitForPromiseWithSignal(
          db.storage.from(LIBRARY_ORIGINAL_BUCKET).remove([item.storage_path]),
          signal,
        );
        if (removed.error) throw new EnterpriseRequestError("work_output_delete_unconfirmed");
        await rpc(db, "access_enterprise_work_output", { ...args, p_operation: "deleted" }, signal);
      }
      return json({ ok: true });
    }
    if (query.get("download") !== "1")
      return json({
        url: `/api/work/output?id=${id}&download=1`,
        expiresIn: 0,
        requiresSession: true,
      });
    const bytes = await readEnterpriseStoredBytes(db, item, signal);
    await rpc(db, "access_enterprise_work_output", { ...args, p_operation: "read" }, signal);
    await recheckEnterprisePrincipal(request, auth);
    return new Response(bytes as BodyInit, {
      headers: {
        "Content-Type": item.mime_type,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(item.file_name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        Vary: "Cookie, Authorization",
      },
    });
  } catch (error) {
    return enterpriseErrorResponse(error);
  }
}

export async function listEnterpriseWorkOutputs(
  request: Request,
  auth: AuthedCaller,
  runId: string,
) {
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
  try {
    await recheckEnterprisePrincipal(request, auth);
    const result = await rpc(
      auth.supabaseAdmin as unknown as SupabaseClient,
      "list_enterprise_work_outputs",
      { p_actor: auth.userId, p_run: runId },
      signal,
    );
    const parsed = z
      .object({
        outputs: z
          .array(
            z.object({
              kind: z.literal("enterpriseFile"),
              id: z.uuid(),
              fileName: z.string().max(200),
              state: z.enum(["pending", "ready", "deleting"]),
              bytes: z
                .number()
                .int()
                .min(1)
                .max(10 * 1024 * 1024),
            }),
          )
          .max(1000),
      })
      .parse(result);
    await recheckEnterprisePrincipal(request, auth);
    return Response.json(parsed, {
      headers: { "Cache-Control": "no-store", Vary: "Cookie, Authorization" },
    });
  } catch (error) {
    return enterpriseErrorResponse(error);
  }
}
