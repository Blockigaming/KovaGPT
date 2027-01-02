import assert from "node:assert/strict";
import test from "node:test";
import {
  publishWorkProjectOutput,
  publishWorkEnterpriseOutput,
  transferEnterpriseWorkBytes,
} from "../../src/lib/work-output-publisher.mjs";
import { sha256Hex } from "../../src/lib/project-files-policy.mjs";
const OWNER = "11111111-1111-4111-8111-111111111111",
  RUN = "33333333-3333-4333-8333-333333333333";
const STEP = "44444444-4444-4444-8444-444444444444",
  PROJECT = "55555555-5555-4555-8555-555555555555";
const ARTIFACT = "66666666-6666-4666-8666-666666666666",
  FILE = "77777777-7777-4777-8777-777777777777";

test("an unresolved write cannot dispatch again and only a verified object resolves its claim", async () => {
  let present = false;
  const calls = [];
  const dependencies = {
    claim: async () => ({ claimed: false, attemptId: ARTIFACT, state: "inflight" }),
    upload: async () => {
      throw new Error("duplicate write dispatched");
    },
    verify: async () => {
      calls.push("verify");
      if (!present) throw new Error("not yet committed");
    },
    finish: async (attempt, outcome) => {
      assert.equal(attempt, ARTIFACT);
      calls.push(outcome);
    },
  };
  await assert.rejects(transferEnterpriseWorkBytes(dependencies), /not yet committed/);
  assert.deepEqual(calls, ["verify"]);
  present = true;
  await transferEnterpriseWorkBytes(dependencies);
  assert.deepEqual(calls, ["verify", "verify", "confirmed"]);
});

test("known storage receipts settle before verification while uncertain failures preserve the write fence", async () => {
  for (const outcome of ["confirmed", "rejected", "uncertain", "interrupted"]) {
    const calls = [];
    const promise = transferEnterpriseWorkBytes({
      claim: async () => ({ claimed: true, attemptId: ARTIFACT, state: "inflight" }),
      upload: async () => {
        calls.push("upload");
        if (outcome === "interrupted") throw new Error("network lost");
        return outcome;
      },
      verify: async () => {
        calls.push("verify");
        if (outcome === "uncertain") throw new Error("not yet committed");
      },
      finish: async (attempt, receipt) => {
        assert.equal(attempt, ARTIFACT);
        calls.push(receipt);
      },
    });
    if (outcome === "confirmed") {
      await promise;
      assert.deepEqual(calls, ["upload", "confirmed", "verify"]);
    } else {
      await assert.rejects(promise);
      assert.deepEqual(
        calls,
        outcome === "rejected"
          ? ["upload", "rejected"]
          : outcome === "uncertain"
            ? ["upload", "verify"]
            : ["upload"],
      );
    }
  }
});

test("a previously confirmed write is reverified without another dispatch or settlement", async () => {
  let reads = 0;
  await transferEnterpriseWorkBytes({
    claim: async () => ({ claimed: false, attemptId: ARTIFACT, state: "confirmed" }),
    upload: async () => {
      throw new Error("duplicate write dispatched");
    },
    verify: async () => {
      reads++;
    },
    finish: async () => {
      throw new Error("duplicate receipt");
    },
  });
  assert.equal(reads, 1);
});
async function fixture(options = {}) {
  const content = new TextEncoder().encode("Verified generated document");
  const output = {
    artifactId: ARTIFACT,
    sha256: await sha256Hex(content),
    mimeType: "text/plain",
    bytes: content.length,
  };
  const run = {
    id: RUN,
    ownerId: OWNER,
    epoch: 1,
    status: "running",
    stepIds: [STEP],
    request: { projectId: PROJECT },
  };
  const receipt = { runId: RUN, ownerId: OWNER, epoch: 1, stepId: STEP, inputHash: "a".repeat(64) };
  const calls = [];
  const dependencies = {
    assertLease: async () => {
      calls.push("lease");
      if (options.cancelled) throw new Error("cancelled");
    },
    readArtifact: async () => {
      calls.push("bytes");
      return { ...receipt, ...output, content: options.corrupt ? new Uint8Array([1]) : content };
    },
    publishProjectFile: async (metadata, bytes, verify, proof) => {
      calls.push("canonical_upload");
      assert.equal(metadata.projectId, PROJECT);
      assert.equal(metadata.idempotencyKey, ARTIFACT);
      assert.equal(verify, true);
      assert.equal(proof.run, run);
      assert.equal(proof.receipt, receipt);
      assert.equal(proof.output, output);
      assert.deepEqual(bytes, content);
      return { id: FILE, status: options.unconfirmed ? "pending" : "ready", project_id: PROJECT };
    },
    bindOutput: async (current, proof, descriptor, file) => {
      calls.push("durable_binding");
      assert.equal(file, FILE);
      assert.equal(proof.inputHash, receipt.inputHash);
      return { kind: "library", id: ARTIFACT };
    },
  };
  return { run, receipt, output, dependencies, calls };
}
test("fake adapter bytes pass through the real publisher contract only after hash verification and confirmed canonical upload", async () => {
  const f = await fixture();
  assert.deepEqual(await publishWorkProjectOutput(f.dependencies, f.run, f.receipt, f.output), {
    kind: "library",
    id: ARTIFACT,
  });
  assert.deepEqual(f.calls, [
    "lease",
    "bytes",
    "lease",
    "canonical_upload",
    "lease",
    "durable_binding",
  ]);
});
test("forged ownership, missing target, altered bytes, cancellation and unconfirmed Storage never publish Library references", async () => {
  for (const option of [{ corrupt: true }, { cancelled: true }, { unconfirmed: true }]) {
    const f = await fixture(option);
    await assert.rejects(publishWorkProjectOutput(f.dependencies, f.run, f.receipt, f.output));
    assert.equal(f.calls.includes("durable_binding"), false);
  }
  const f = await fixture();
  await assert.rejects(
    publishWorkProjectOutput(f.dependencies, f.run, { ...f.receipt, ownerId: PROJECT }, f.output),
    /binding/,
  );
  await assert.rejects(
    publishWorkProjectOutput(f.dependencies, { ...f.run, request: {} }, f.receipt, f.output),
    /binding/,
  );
  assert.equal(f.calls.length, 0);
});

test("Enterprise Work verifies bytes and publishes into its immutable workspace without a personal project", async () => {
  const f = await fixture();
  f.run.request = { organizationId: PROJECT };
  f.run.enterpriseScope = { organizationId: PROJECT, revision: 1 };
  const dependencies = {
    ...f.dependencies,
    publishProjectFile: () => assert.fail("Enterprise output must not reach personal storage"),
    publishEnterpriseFile: async (metadata, content, proof) => {
      f.calls.push("workspace_upload");
      assert.equal(metadata.organizationId, PROJECT);
      assert.equal(proof.output.sha256, await sha256Hex(content));
      return { id: FILE, state: "ready", organization_id: PROJECT };
    },
    bindOutput: async (_run, _receipt, _output, fileId) => {
      f.calls.push("workspace_binding");
      assert.equal(fileId, FILE);
      return { kind: "enterpriseFile", id: FILE };
    },
  };
  assert.deepEqual(await publishWorkEnterpriseOutput(dependencies, f.run, f.receipt, f.output), {
    kind: "enterpriseFile",
    id: FILE,
  });
  assert.deepEqual(f.calls, [
    "lease",
    "bytes",
    "lease",
    "workspace_upload",
    "lease",
    "workspace_binding",
  ]);
  await assert.rejects(
    publishWorkProjectOutput(
      dependencies,
      { ...f.run, request: { organizationId: PROJECT, projectId: PROJECT } },
      f.receipt,
      f.output,
    ),
    /binding/,
  );
});

test("Enterprise output recovery rebinds the same confirmed file and refuses foreign workspace or unverified bytes", async () => {
  const f = await fixture();
  f.run.request = { organizationId: PROJECT };
  f.run.enterpriseScope = { organizationId: PROJECT, revision: 1 };
  const dependencies = {
    ...f.dependencies,
    findPublishedFile: async () => FILE,
    readArtifact: () => assert.fail("An already verified immutable file needs no runner transfer"),
    publishEnterpriseFile: () => assert.fail("No second upload on recovery"),
    bindOutput: async () => ({ kind: "enterpriseFile", id: FILE }),
  };
  assert.equal(
    (await publishWorkEnterpriseOutput(dependencies, f.run, f.receipt, f.output)).id,
    FILE,
  );
  await assert.rejects(
    publishWorkEnterpriseOutput(
      dependencies,
      { ...f.run, enterpriseScope: { organizationId: OWNER } },
      f.receipt,
      f.output,
    ),
    /binding/,
  );
  await assert.rejects(
    publishWorkEnterpriseOutput(
      {
        ...dependencies,
        findPublishedFile: async () => null,
        readArtifact: async () => ({ ...f.receipt, ...f.output, content: new Uint8Array([1]) }),
      },
      f.run,
      f.receipt,
      f.output,
    ),
    /bytes/,
  );
});
