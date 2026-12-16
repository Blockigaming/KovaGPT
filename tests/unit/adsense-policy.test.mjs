import test from "node:test";
import assert from "node:assert/strict";
import {
  canDisplayResponseAd,
  hasAdSenseConsent,
  isIOSNativeAdvertisingSurface,
} from "../../src/lib/adsense-policy.mjs";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";
const free = { tier: "free", status: "ready", isLastAssistant: true, content: "Answer" };
test("ads fail closed for paid, unresolved, temporary, incomplete, and historical responses", () => {
  assert.equal(canDisplayResponseAd(free), true);
  for (const override of [
    { tier: "plus" },
    { tier: "pro" },
    { status: "loading" },
    { status: "unavailable" },
    { status: "signed_out" },
    { temporary: true },
    { streaming: true },
    { content: " " },
    { isLastAssistant: false },
    { generationStatus: "stopped" },
    { generationStatus: "error" },
  ]) {
    assert.equal(canDisplayResponseAd({ ...free, ...override }), false, JSON.stringify(override));
  }
});
test("missing, unsettled, rejected, or withdrawn CMP consent never enables ads", () => {
  const consent = {
    cmpStatus: "loaded",
    eventStatus: "useractioncomplete",
    purpose: { consents: { 1: true } },
    vendor: { consents: { 755: true } },
  };
  assert.equal(hasAdSenseConsent(consent, true), true);
  assert.equal(
    hasAdSenseConsent({ cmpStatus: "loaded", eventStatus: "tcloaded", gdprApplies: false }, true),
    true,
  );
  assert.equal(hasAdSenseConsent({ cmpStatus: "loaded", eventStatus: "tcloaded" }, true), false);
  for (const value of [
    undefined,
    {},
    { ...consent, cmpStatus: "error" },
    { ...consent, eventStatus: "cmpuishown" },
    { ...consent, purpose: { consents: { 1: false } } },
    { ...consent, vendor: { consents: { 755: false } } },
  ])
    assert.equal(hasAdSenseConsent(value, true), false);
  assert.equal(hasAdSenseConsent(consent, false), false);
});

test("only the iOS/CarPlay native advertising surface is blocked; mobile Safari is not", () => {
  assert.equal(isIOSNativeAdvertisingSurface({ platform: "ios" }), true);
  for (const surface of ["iOS", "CarPlay"]) {
    assert.equal(
      isIOSNativeAdvertisingSurface({
        userAgent: "Mozilla/5.0 KovaGPTNative/" + surface + " KovaGPTApp/1.0",
      }),
      true,
    );
  }
  for (const input of [
    {},
    { platform: "android", userAgent: "Mozilla/5.0 KovaGPTNative/Android" },
    { userAgent: "Mozilla/5.0 (iPhone) Safari/604.1" },
  ]) {
    assert.equal(isIOSNativeAdvertisingSurface(input), false);
  }
});

test("the actual ad component makes no ad configuration or vendor script request in native iOS", async () => {
  const cases = [
    { platform: "ios", userAgent: "Mozilla/5.0", expected: 0 },
    { platform: null, userAgent: "Mozilla/5.0 KovaGPTNative/CarPlay KovaGPTApp/1.0", expected: 0 },
    { platform: null, userAgent: "Mozilla/5.0 (iPhone) Safari/604.1", expected: 1 },
    { platform: "android", userAgent: "Mozilla/5.0 KovaGPTNative/Android", expected: 1 },
  ];
  for (const { platform, userAgent, expected } of cases) {
    let configRequests = 0;
    let vendorScripts = 0;
    const fixture = reactFixture(
      "src/components/ResponseAdvertisement.tsx",
      (exports) => exports.ResponseAdvertisement,
      {
        modules: {
          "@/hooks/useTier": { useTier: () => ({ tier: "free", status: "ready" }) },
          "@/lib/adsense-policy.mjs": { hasAdSenseConsent, isIOSNativeAdvertisingSurface },
          "@/lib/kova-native": { nativeKovaPlatform: () => platform },
          "@/lib/adsense.functions": {
            getAdSenseConfiguration: async () => {
              configRequests++;
              return { enabled: false };
            },
          },
        },
        globals: {
          navigator: { userAgent },
          window: {},
          document: {
            createElement: () => {
              vendorScripts++;
              throw Error("Unexpected vendor script");
            },
          },
        },
      },
    );
    await fixture.flush();
    assert.equal(configRequests, expected, userAgent);
    assert.equal(vendorScripts, 0, userAgent);
    assert.equal(fixture.tree, null);
    fixture.unmount();
  }
});
