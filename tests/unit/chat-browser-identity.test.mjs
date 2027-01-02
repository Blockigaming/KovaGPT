import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import {
  createBrowserIdentityScope,
  reviewBrowserRedirect,
} from "../../src/lib/chat-browser-identity.ts";
import { createChatBrowserPopupScope } from "../../src/lib/chat-browser-popup.ts";
import { matchesSamlPost, samlPostTarget } from "../../src/lib/chat-browser-saml.ts";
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

test("OIDC form_post returns only to the registered callback from the approved IdP and tab", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const page = {};
  const scope = createBrowserIdentityScope(original);
  const state = "example-rp-state-1234";
  const callback = original + "/session/callback";
  const target = new URL(provider + "/authorize");
  target.search = new URLSearchParams({
    response_mode: "form_post",
    response_type: "code",
    redirect_uri: callback,
    state,
  }).toString();
  const fields = new URLSearchParams({ code: "fixture-code", state });
  scope.stage({ id, sourceOrigin: original, target });
  assert.equal(scope.takeFormPost(page, provider, callback, fields), false);
  scope.approve(id, page);
  assert.equal(scope.takeFormPost({}, provider, callback, fields), false);
  assert.equal(scope.takeFormPost(page, original, callback, fields), false);
  assert.equal(scope.takeFormPost(page, provider, callback + "?changed=1", fields), false);
  assert.equal(scope.takeFormPost(page, provider, callback, new URLSearchParams()), false);
  assert.equal(scope.takeFormPost(page, provider, callback, fields), true);
  assert.equal(scope.takeFormPost(page, provider, callback, fields), false);

  for (const invalid of [
    { callback: original + "/session/callback", expired: true },
    { callback: "https://different.example/callback", expired: false },
  ]) {
    const other = createBrowserIdentityScope(original);
    target.searchParams.set("redirect_uri", invalid.callback);
    other.stage({ id, sourceOrigin: original, target });
    other.approve(id, page);
    if (invalid.expired) t.mock.timers.tick(5 * 60_000);
    assert.equal(other.takeFormPost(page, provider, invalid.callback, fields), false);
  }
});

test("popup links can continue only as recognized HTTPS authorization requests to the original site", () => {
  const scope = createBrowserIdentityScope(original);
  const target = new URL(provider + "/authorize");
  target.search = new URLSearchParams({
    response_type: "code",
    client_id: "rp-client",
    redirect_uri: original + "/callback",
    state: "bound-state-fixture",
  }).toString();
  assert.equal(scope.canStagePopupLink(original, target), true);
  assert.equal(scope.canStagePopupLink(provider, target), false);
  for (const modify of [
    (url) => {
      url.protocol = "http:";
    },
    (url) => {
      url.hostname = "127.0.0.1";
    },
    (url) => {
      url.username = "unexpected";
    },
    (url) => url.searchParams.set("redirect_uri", provider + "/callback"),
    (url) => url.searchParams.set("response_mode", "web_message"),
    (url) => {
      url.searchParams.append("response_mode", "form_post");
      url.searchParams.append("response_mode", "query");
    },
    (url) => url.searchParams.append("response_mode", ""),
    (url) => url.searchParams.delete("client_id"),
  ]) {
    const candidate = new URL(target);
    modify(candidate);
    assert.equal(scope.canStagePopupLink(original, candidate), false);
  }
});

test("a SAML return requires the original consumer URL, reviewed IdP, exact tab and request state", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const protocol = "urn:oasis:names:tc:SAML:2.0:protocol";
  const callback = original + "/saml/acs?tenant=fixture&flow=sso";
  const escapedCallback = callback.replaceAll("&", "&amp;");
  const endpoint = provider + "/sso";
  const state = "opaque-fixture-relay-state";
  const requestXml = `<p:AuthnRequest xmlns:p="${protocol}" Version="2.0" ID="_fixture" Destination="${endpoint}" AssertionConsumerServiceURL="${escapedCallback}"/>`;
  const newTarget = (xml = requestXml) => {
    const target = new URL(endpoint);
    target.searchParams.set("SAMLRequest", deflateRawSync(xml).toString("base64"));
    target.searchParams.set("RelayState", state);
    return target;
  };
  const responseXml = `<p:Response xmlns:p="${protocol}" Version="2.0" InResponseTo="_fixture" Destination="${escapedCallback}"/>`;
  const newResponse = (xml = responseXml) =>
    new URLSearchParams({
      SAMLResponse: Buffer.from(xml).toString("base64"),
      RelayState: state,
    });
  const target = newTarget();
  const response = newResponse();
  const grant = samlPostTarget(original, target);
  assert.ok(grant);
  assert.equal(matchesSamlPost(grant, response), true);
  for (const xml of [
    requestXml.replace(escapedCallback, provider + "/acs"),
    requestXml.replace(endpoint, provider + "/different"),
    requestXml.replace(protocol, "urn:not-saml"),
    requestXml.replace("/>", ">") + "x".repeat(16384) + "</p:AuthnRequest>",
    `<!DOCTYPE AuthnRequest>${requestXml}`,
  ])
    assert.equal(samlPostTarget(original, newTarget(xml)), undefined);

  const page = {};
  const scope = createBrowserIdentityScope(original);
  assert.equal(scope.canStagePopupLink(original, target), true);
  assert.equal(scope.canStagePopupLink(provider, target), false);
  assert.equal(
    scope.canStagePopupLink(
      original,
      newTarget(requestXml.replace(escapedCallback, provider + "/acs")),
    ),
    false,
  );
  scope.stage({ id, sourceOrigin: original, target });
  assert.equal(scope.takeFormPost(page, provider, callback, response), false);
  scope.approve(id, page);
  assert.equal(scope.requiresFormPostReview(original, target, page), false);
  assert.equal(scope.requiresFormPostReview(original, target, {}), true);
  assert.equal(scope.takeFormPost({}, provider, callback, response), false);
  assert.equal(scope.takeFormPost(page, original, callback, response), false);
  assert.equal(scope.takeFormPost(page, provider, callback + "&alternate=1", response), false);
  assert.equal(
    scope.takeFormPost(
      page,
      provider,
      callback,
      newResponse(responseXml.replace("_fixture", "_other")),
    ),
    false,
  );
  assert.equal(
    scope.takeFormPost(
      page,
      provider,
      callback,
      newResponse(responseXml.replace(escapedCallback, provider + "/acs")),
    ),
    false,
  );
  const privateField = new URLSearchParams(response);
  privateField.set("password", "synthetic-fixture-value");
  assert.equal(scope.takeFormPost(page, provider, callback, privateField), false);
  const changedState = new URLSearchParams(response);
  changedState.set("RelayState", "different");
  assert.equal(scope.takeFormPost(page, provider, callback, changedState), false);
  assert.equal(scope.takeFormPost(page, provider, callback, response), true);
  assert.equal(scope.takeFormPost(page, provider, callback, response), false);
  assert.equal(scope.requiresFormPostReview(original, target, page), true);
  scope.stage({ id, sourceOrigin: original, target });
  scope.approve(id, page);
  t.mock.timers.tick(5 * 60_000);
  assert.equal(scope.takeFormPost(page, provider, callback, response), false);
});

test("device handoff approval is private to one top-level provider page and expires", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const scope = createBrowserIdentityScope(original);
  const page = {};
  const stage = () => scope.stage({ id, sourceOrigin: original, target: new URL(input.location) });
  stage();
  expectNoReview();
  scope.approve(id, page, true);
  expectNoReview();
  stage();
  scope.approve(id, page);
  assert.equal(scope.deviceReviewId(page, provider), id);
  assert.equal(scope.deviceReviewId({}, provider), undefined);
  assert.equal(scope.deviceReviewId(page, original), undefined);
  t.mock.timers.tick(300000);
  expectNoReview();
  stage();
  scope.approve(id, page);
  scope.clear();
  expectNoReview();
  function expectNoReview() {
    assert.equal(scope.deviceReviewId(page, provider), undefined);
  }
});

test("a slow owner click can still review the held popup when Chromium publishes its page", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const context = new EventEmitter();
  const scope = createChatBrowserPopupScope(context);
  const opener = new EventEmitter();
  opener.waitForEvent = (name, { timeout }) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("popup timeout")), timeout);
      opener.once(name, (page) => {
        clearTimeout(timer);
        resolve(page);
      });
    });
  const frame = {};
  const popup = {
    opener: async () => opener,
    mainFrame: () => frame,
    isClosed: () => false,
    close: t.mock.fn(async () => {}),
  };
  context.pages = () => [opener, popup];
  const request = {
    isNavigationRequest: () => true,
    method: () => "GET",
    url: () => provider + "/authorize",
    frame: () => frame,
  };
  const review = t.mock.fn(() => true);
  const fulfill = t.mock.fn(async () => {});
  const capture = scope.capture(
    opener,
    async () => {
      // Actionability can take longer than the popup event budget.
      t.mock.timers.tick(600);
      assert.equal(await scope.holdRequest({ request: () => request, fulfill }), true);
      assert.equal(review.mock.callCount(), 0);
    },
    review,
  );
  await new Promise((resolve) => setImmediate(resolve));
  context.emit("page", popup);
  opener.emit("popup", popup);
  await capture;
  assert.equal(fulfill.mock.callCount(), 1);
  assert.equal(review.mock.callCount(), 1);
  assert.equal(review.mock.calls[0].arguments[0], popup);
  assert.equal(review.mock.calls[0].arguments[1].href, request.url());
  assert.equal(popup.close.mock.callCount(), 0);
  assert.equal(opener.listenerCount("popup"), 0);
  assert.equal(await scope.holdRequest({ request: () => request, fulfill }), false);
});
