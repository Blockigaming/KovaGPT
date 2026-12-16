/** Do not serve web ads inside the iOS or CarPlay app until native privacy
 * and tracking behavior has been accepted. This is an app-surface policy,
 * not an authorization or device-identity check. Regular Safari is unaffected. */
export function isIOSNativeAdvertisingSurface({ platform, userAgent } = {}) {
  return (
    platform === "ios" ||
    (typeof userAgent === "string" &&
      /(?:^|\s)KovaGPTNative\/(?:iOS|CarPlay)(?:\s|$)/.test(userAgent))
  );
}

export function canDisplayResponseAd({
  tier,
  status,
  isLastAssistant,
  temporary,
  streaming,
  content,
  generationStatus,
}) {
  return (
    tier === "free" &&
    status === "ready" &&
    isLastAssistant === true &&
    !temporary &&
    !streaming &&
    typeof content === "string" &&
    content.trim().length > 0 &&
    !generationStatus
  );
}

export function hasAdSenseConsent(data, success) {
  return (
    success === true &&
    data?.cmpStatus === "loaded" &&
    ["tcloaded", "useractioncomplete"].includes(data.eventStatus) &&
    (data.gdprApplies === false ||
      (data.purpose?.consents?.["1"] === true && data.vendor?.consents?.["755"] === true))
  );
}
