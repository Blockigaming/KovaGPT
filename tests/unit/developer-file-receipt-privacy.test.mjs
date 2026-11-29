import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as httpErrors from "../../src/lib/pricing/developer-http-errors.mjs";

const source = await readFile(
  new URL("../../src/lib/pricing/developer-files.server.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const owner = id(1),
  project = id(2),
  key = id(3),
  file = id(4),
  foreign = id(5);
const secret = "synthetic-private-receipt";
const record = {
  id: file,
  project_id: project,
  owner_id: owner,
  filename: "safe.txt",
  mime_type: "text/plain",
  byte_size: 5,
  content_digest: "a".repeat(64),
  created_at: "2026-11-28T00:00:00Z",
  expires_at: "2026-11-29T00:00:00Z",
  content: "hello",
  request_digest: secret,
  secret_digest: secret,
  consumer_chat_id: secret,
};
const page = (rows) => ({
  data: rows,
  page: 0,
  hasMore: false,
  maximumFiles: 100,
  maximumBytes: 2097152,
});
function fixture(data, options = {}) {
  const calls = [];
  const db = {
    rpc(name, args) {
      calls.push({ name, args });
      return { abortSignal: async () => ({ data, error: options.error ?? null }) };
    },
  };
  const dependencies = {
    "./developer-http-errors.mjs": httpErrors,
    "node:crypto": crypto,
    "@/lib/api-auth.server": { requireVerifiedUser: async () => ({ userId: owner }) },
    "@/lib/auth-security.mjs": { isCrossSiteMutation: () => false },
    "@/lib/distributed-rate-limit.server": {
      consumeApplicationRateLimit: async () => ({ allowed: true, status: "allowed" }),
    },
    "./developer-platform-policy.mjs": { developerUuid: (value) => value },
    "./developer-platform.server": {
      authenticateDeveloper: async () => ({
        ownerId: owner,
        project_id: project,
        id: key,
        capabilities: options.scopes ?? ["files"],
      }),
      developerDatabase: () => db,
      developerJson: (body, status = 200) => Response.json(body, { status }),
      developerFailure: (error) => {
        const { status, code, message } = httpErrors.developerHttpError(error);
        return Response.json({ error: { code, message } }, { status });
      },
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    URL,
    Response,
    AbortSignal,
    Error,
    require: (name) => dependencies[name] ?? {},
  });
  const send = (method, query, console = false, principal = owner) =>
    exports.handleDeveloperFiles(
      new Request(`https://kova.test/files?${query}`, {
        method,
        headers: { "x-kova-expected-user": principal },
      }),
      console,
    );
  return { calls, send };
}

test("bearer and owner file detail keep authorized content but redact all private fields", async () => {
  for (const console of [false, true]) {
    const f = fixture(record);
    const response = await f.send(
      "GET",
      `id=${file}${console ? `&project=${project}` : ""}`,
      console,
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.content, "hello");
    assert.equal(body.project_id, project);
    assert.equal(body.owner_id, undefined);
    assert.doesNotMatch(JSON.stringify(body), /synthetic-private/);
    assert.equal(f.calls[0].args.p_owner, owner);
    assert.equal(f.calls[0].args.p_key, console ? null : key);
  }
});

test("file list never returns content, credentials or private envelope metadata", async () => {
  const f = fixture({ ...page([record]), credential: secret });
  const response = await f.send("GET", "page=0");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.data[0].id, file);
  assert.equal(body.data[0].content, undefined);
  assert.doesNotMatch(JSON.stringify(body), /synthetic-private|owner_id/);
});

test("file reads reject foreign owner/project, substituted id and consumer-only records", async () => {
  for (const row of [
    { ...record, owner_id: foreign },
    { ...record, project_id: foreign },
    { ...record, id: foreign },
    { id: file, content: secret },
  ]) {
    const f = fixture(row);
    const response = await f.send("GET", `id=${file}`);
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /synthetic-private/);
  }
});

test("one foreign file invalidates the entire list rather than returning a partial leak", async () => {
  const f = fixture(page([record, { ...record, id: foreign, project_id: foreign }]));
  const response = await f.send("GET", "page=0");
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /hello|synthetic-private/);
});

test("unauthorized delete or mismatched browser principal cannot reach the mutation RPC", async () => {
  const withoutScope = fixture(null, { scopes: [] });
  assert.equal((await withoutScope.send("DELETE", `id=${file}`)).status, 403);
  assert.equal(withoutScope.calls.length, 0);
  const wrongPrincipal = fixture(null);
  assert.equal((await wrongPrincipal.send("DELETE", `id=${file}`, true, foreign)).status, 409);
  assert.equal(wrongPrincipal.calls.length, 0);
  const denied = fixture(null, { error: { message: "developer_file_not_found" } });
  assert.equal((await denied.send("DELETE", `id=${foreign}`)).status, 404);
  assert.equal(denied.calls[0].args.p_owner, owner);
  assert.equal(denied.calls[0].args.p_project, project);
});

test("delete receipt must name the requested file and omit private fields", async () => {
  const valid = fixture({ id: file, deleted: true, secret_digest: secret });
  const response = await valid.send("DELETE", `id=${file}`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: file, deleted: true });
  const invalid = fixture({ id: foreign, deleted: true });
  assert.equal((await invalid.send("DELETE", `id=${file}`)).status, 503);
});
