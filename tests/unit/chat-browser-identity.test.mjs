import assert from "node:assert/strict";
import test from "node:test";
import {
  createBrowserIdentityScope,
  reviewBrowserRedirect,
} from "../../src/lib/chat-browser-identity.ts";
import { parseCloudBrowserControl } from "../../src/lib/cloud-browser-control.ts";

const original = "https://application.net";
const provider = "https://identity-provider.net";
const id = "75361397-312d-4be8-8123-9f6de919b17a";
const input = {
  source: original + "/login",
  location: provider + "/authorize?state=private",
  status: 303,
  method: "POST",
  ownerAuth: true,
};

test("credential POST redirects never replay a body or allow an unsafe origin", () => {
  assert.equal(reviewBrowserRedirect(input)?.origin, provider);
  for (const patch of [
    { ownerAuth: false },
    { status: 307 },
    { status: 308 },
    { method: "PUT" },
    { location: "http://identity-provider.net/" },
    { location: "https://user:secret@identity-provider.net/" },
    { location: "https://127.0.0.1/" },
    { location: "https://metadata.internal/" },
  ])
    assert.equal(reviewBrowserRedirect({ ...input, ...patch }), null);
});

test("origin authority requires the exact pending review and is never transferred to another session", () => {
  const scope = createBrowserIdentityScope(original);
  const independent = createBrowserIdentityScope(original);
  const target = reviewBrowserRedirect(input);
  scope.stage({ id, sourceOrigin: original, target });
  assert.deepEqual(scope.summary(), { id, origin: provider });
  assert.equal(scope.allows(provider), false);
  assert.throws(() => scope.approve("stale"));
  assert.equal(scope.allows(provider), false);
  scope.approve(id);
  assert.equal(scope.allows(provider), true);
  assert.equal(independent.allows(provider), false);
  assert.equal(scope.summary(), undefined);
  assert.throws(() => scope.approve(id));
  const another = new URL("https://third-party.net/signin");
  scope.stage({ id, sourceOrigin: provider, target: another });
  scope.clear();
  assert.throws(() => scope.approve(id));
  assert.equal(scope.allows(another.origin), false);
});

test("the owner action accepts only an issued redirect identifier, never a client URL", () => {
  const action = { kind: "approve-identity-redirect", redirectId: id };
  assert.deepEqual(parseCloudBrowserControl(action), action);
  assert.equal(parseCloudBrowserControl({ ...action, url: provider }), null);
  assert.equal(parseCloudBrowserControl({ ...action, redirectId: "invalid" }), null);
});
