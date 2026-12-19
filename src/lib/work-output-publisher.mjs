import { workUuid } from "./work-execution-protocol.mjs";
import { sha256Hex } from "./project-files-policy.mjs";

const EXTENSIONS = {
  "text/plain": "txt",
  "text/csv": "csv",
  "text/markdown": "md",
  "application/json": "json",
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

/** A lost upload response never permits another write or an unsafe cleanup. */
export async function transferEnterpriseWorkBytes(dependencies) {
  const admission = await dependencies.claim();
  if (
    !admission ||
    typeof admission.claimed !== "boolean" ||
    !["inflight", "confirmed"].includes(admission.state)
  )
    throw new Error("work_output_write_invalid");
  workUuid(admission.attemptId);
  let confirmed = admission.state === "confirmed";
  if (admission.claimed) {
    if (confirmed) throw new Error("work_output_write_invalid");
    const outcome = await dependencies.upload();
    if (!["confirmed", "rejected", "uncertain"].includes(outcome))
      throw new Error("work_output_write_invalid");
    if (outcome !== "uncertain") {
      await dependencies.finish(admission.attemptId, outcome);
      if (outcome === "rejected") throw new Error("work_output_upload_rejected");
      confirmed = true;
    }
  }
  // A successfully read, exact immutable object also resolves a lost response.
  // A retry that cannot prove the object exists retains the original claim.
  await dependencies.verify();
  if (!confirmed) await dependencies.finish(admission.attemptId, "confirmed");
}

/** A descriptor alone is never authority; transport bytes and Storage are both verified. */
export async function publishWorkProjectOutput(dependencies, run, receipt, output) {
  if (
    !run.request.projectId ||
    run.request.organizationId ||
    run.status !== "running" ||
    receipt.ownerId !== run.ownerId ||
    receipt.runId !== run.id ||
    (receipt.epoch !== run.epoch &&
      !(run.step?.epoch === receipt.epoch && run.step.id === receipt.stepId)) ||
    !run.stepIds.includes(receipt.stepId) ||
    !/^[a-f0-9]{64}$/.test(receipt.inputHash ?? "")
  )
    throw new Error("work_output_binding_invalid");
  workUuid(run.request.projectId);
  workUuid(output.artifactId);
  const extension = EXTENSIONS[output.mimeType];
  if (!extension) throw new Error("work_output_type_invalid");
  await dependencies.assertLease(run);
  const publishedFile = await dependencies.findPublishedFile?.(run, receipt, output);
  if (publishedFile) {
    // The binding RPC rechecks the current ready file, access and digest. Already
    // published immutable artifacts do not consume another transfer on recovery.
    return dependencies.bindOutput(run, receipt, output, workUuid(publishedFile));
  }
  const artifact = await dependencies.readArtifact(receipt, output);
  if (
    !(artifact.content instanceof Uint8Array) ||
    artifact.content.byteLength !== output.bytes ||
    (await sha256Hex(artifact.content)) !== output.sha256 ||
    artifact.ownerId !== run.ownerId ||
    artifact.runId !== run.id ||
    artifact.epoch !== receipt.epoch ||
    artifact.stepId !== receipt.stepId ||
    artifact.inputHash !== receipt.inputHash
  )
    throw new Error("work_output_bytes_invalid");
  await dependencies.assertLease(run);
  const file = await dependencies.publishProjectFile(
    {
      projectId: run.request.projectId,
      fileName: `work-${output.artifactId}.${extension}`,
      requestedKind: output.mimeType.startsWith("image/") ? "image" : "file",
      idempotencyKey: output.artifactId,
    },
    artifact.content,
    true,
    { run, receipt, output },
  );
  if (!file || file.status !== "ready" || file.project_id !== run.request.projectId)
    throw new Error("work_output_storage_unconfirmed");
  await dependencies.assertLease(run);
  // The binding transaction independently checks current Project membership,
  // ready canonical file identity, digest, size, MIME, run and owner fences.
  return dependencies.bindOutput(run, receipt, output, file.id);
}

/** Organization output uses the same verified runner receipt without personal storage. */
export async function publishWorkEnterpriseOutput(dependencies, run, receipt, output) {
  const organizationId = run.request.organizationId;
  if (
    !organizationId ||
    run.enterpriseScope?.organizationId !== organizationId ||
    run.status !== "running" ||
    receipt.ownerId !== run.ownerId ||
    receipt.runId !== run.id ||
    (receipt.epoch !== run.epoch &&
      !(run.step?.epoch === receipt.epoch && run.step.id === receipt.stepId)) ||
    !run.stepIds.includes(receipt.stepId) ||
    !/^[a-f0-9]{64}$/.test(receipt.inputHash ?? "")
  )
    throw new Error("work_output_binding_invalid");
  workUuid(organizationId);
  workUuid(output.artifactId);
  const extension = EXTENSIONS[output.mimeType];
  if (!extension) throw new Error("work_output_type_invalid");
  await dependencies.assertLease(run);
  const published = await dependencies.findPublishedFile?.(run, receipt, output);
  if (published) return dependencies.bindOutput(run, receipt, output, workUuid(published));
  const artifact = await dependencies.readArtifact(receipt, output);
  if (
    !(artifact.content instanceof Uint8Array) ||
    artifact.content.byteLength !== output.bytes ||
    (await sha256Hex(artifact.content)) !== output.sha256 ||
    artifact.ownerId !== run.ownerId ||
    artifact.runId !== run.id ||
    artifact.epoch !== receipt.epoch ||
    artifact.stepId !== receipt.stepId ||
    artifact.inputHash !== receipt.inputHash
  )
    throw new Error("work_output_bytes_invalid");
  await dependencies.assertLease(run);
  const file = await dependencies.publishEnterpriseFile(
    { organizationId, fileName: `work-${output.artifactId}.${extension}` },
    artifact.content,
    { run, receipt, output },
  );
  if (!file || file.state !== "ready" || file.organization_id !== organizationId)
    throw new Error("work_output_storage_unconfirmed");
  await dependencies.assertLease(run);
  return dependencies.bindOutput(run, receipt, output, file.id);
}
