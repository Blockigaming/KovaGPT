import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const run = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const workerdBinary = require("workerd").default;
const workerdDirectory = dirname(require.resolve("workerd/package.json"));

test(
  "App Store imports let workerd start before the official verifier rejects forged requests",
  { timeout: 30_000 },
  async () => {
    const fixture = await mkdtemp(join(tmpdir(), "kova-apple-store-worker-"));
    try {
      // Bundle the real verifier and its installed SDK, without building the application.
      const bundle = await build({
        stdin: {
          contents: `
            import { APPLE_STORE_BUNDLE_ID, createAppleStoreVerifier }
              from "./src/lib/apple-store-verification.server.mjs";

            export default {
              async fetch(request) {
                if (new URL(request.url).pathname === "/api/health") {
                  return Response.json({ status: "ok", bundleId: APPLE_STORE_BUNDLE_ID });
                }
                const verifier = await createAppleStoreVerifier({
                  environment: "Production", appAppleId: 123456789,
                });
                try {
                  await verifier.verifyAndDecodeTransaction(await request.text());
                  return Response.json({ accepted: true });
                } catch (error) {
                  const { VerificationException, VerificationStatus } =
                    await import("@apple/app-store-server-library");
                  if (!(error instanceof VerificationException) ||
                      error.status !== VerificationStatus.INVALID_CERTIFICATE) throw error;
                  return Response.json({ rejectedByApple: true }, { status: 400 });
                }
              },
            };
          `,
          resolveDir: root,
          sourcefile: "apple-store-worker-fixture.mjs",
        },
        bundle: true,
        platform: "node",
        format: "esm",
        target: "es2022",
        write: false,
        // Nitro uses unenv for this unsupported built-in and supplies Node globals.
        alias: { punycode: require.resolve("unenv/node/punycode") },
        banner: {
          js: `
            import { createRequire } from "node:module";
            import { Buffer } from "node:buffer";
            const loadNodeModule = createRequire("/worker.mjs");
            const require = (id) => {
              const value = loadNodeModule(id);
              return value.default ?? value;
            };
          `,
        },
      });
      await writeFile(join(fixture, "worker.mjs"), bundle.outputFiles[0].contents);
      await writeFile(
        join(fixture, "requests.mjs"),
        `
          import assert from "node:assert/strict";
          import { Buffer } from "node:buffer";
          export default {
            async test(_controller, env) {
              const health = await env.APP.fetch("https://fixture/api/health");
              assert.equal(health.status, 200, await health.clone().text());
              assert.deepEqual(await health.json(), {
                status: "ok", bundleId: "com.kovagpt.chat",
              });
              const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
              const transaction = {
                bundleId: "com.kovagpt.chat", environment: "Production",
                transactionId: "200", originalTransactionId: "100",
                appAccountToken: "11111111-1111-4111-8111-111111111111",
                productId: "fixture.plus", subscriptionGroupIdentifier: "1234",
                type: "Auto-Renewable Subscription", inAppOwnershipType: "PURCHASED",
                signedDate: Date.now(), expiresDate: Date.now() + 86400000,
              };
              for (const header of [
                { alg: "none" },
                { alg: "HS256", x5c: [] },
                { alg: "ES256", x5c: ["bad", "bad", "bad"] },
              ]) {
                const forged = encode(header) + "." + encode(transaction) + ".YQ";
                const response = await env.APP.fetch("https://fixture/verify", {
                  method: "POST", body: forged,
                });
                assert.equal(response.status, 400, await response.clone().text());
                assert.deepEqual(await response.json(), { rejectedByApple: true });
              }
              const stillHealthy = await env.APP.fetch("https://fixture/api/health");
              assert.equal(stillHealthy.status, 200);
            },
          };
        `,
      );
      await writeFile(
        join(fixture, "config.capnp"),
        `using Workerd = import "/workerd.capnp";
          const config :Workerd.Config = (services = [
            (name = "app", worker = (
              modules = [(name = "worker.mjs", esModule = embed "worker.mjs")],
              compatibilityDate = "2025-09-24", compatibilityFlags = ["nodejs_compat"]
            )),
            (name = "requests", worker = (
              modules = [(name = "requests.mjs", esModule = embed "requests.mjs")],
              compatibilityDate = "2025-09-24", compatibilityFlags = ["nodejs_compat"],
              bindings = [(name = "APP", service = "app")]
            ))
          ]);`,
      );
      try {
        await run(
          workerdBinary,
          ["test", "-I", workerdDirectory, join(fixture, "config.capnp"), "requests"],
          { timeout: 15_000, maxBuffer: 128 * 1024 },
        );
      } catch (error) {
        assert.fail(`App Store Worker startup/request regression:\n${error.stderr ?? error}`);
      }
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  },
);
