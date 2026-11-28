import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8");

test("Send on Enter is shared, reactive, and applied across main and project chat", () => {
  const composer = read("src/components/ChatInput.tsx");
  const preferences = read("src/lib/composer-preferences.ts");
  const storage = read("src/lib/composer-preference-storage.mjs");
  const settings = read("src/components/SettingsDialog.tsx");
  const main = read("src/routes/index.tsx");
  const project = read("src/routes/projects.$projectId.chat.$chatId.tsx");

  assert.match(composer, /useSharedSendOnEnter\(user\?\.id \?\? null\)/);
  assert.match(composer, /const effectiveSendOnEnter = sendOnEnter \?\? sharedSendOnEnter/);
  assert.match(composer, /keyCode: native\.keyCode/);
  assert.match(composer, /isCoarsePointer/);
  assert.equal(
    (main.match(/sendOnEnter=\{settings\.sendOnEnter\}/g) ?? []).length,
    0,
    "main composers must not mask reactive per-user store updates with a stale settings prop",
  );

  assert.match(preferences, /useSyncExternalStore/);
  assert.match(preferences, /listeners\.get\(scope\)\?\.forEach\(\(listener\) => listener\(\)\)/);
  assert.match(preferences, /window\.addEventListener\("storage"/);
  assert.match(preferences, /event\.key === composerPreferenceKey\(scope\)/);
  assert.match(storage, /readPersistedSendOnEnter/);
  assert.match(storage, /Migration still applies in memory/);
  assert.doesNotMatch(preferences, /useState\([^\n]*localStorage/);

  const sendSetting = settings.slice(
    settings.indexOf('id="settings-send-shortcut"'),
    settings.indexOf('id="settings-send-shortcut"') + 1150,
  );
  assert.match(settings, /useSharedSendOnEnter\(user\?\.id \?\? null\)/);
  assert.match(settings, /value=\{sharedSendOnEnter \? "enter" : "modifier"\}/);
  assert.match(sendSetting, /aria-label="Send shortcut"/);
  assert.match(settings, /setSharedSendOnEnter\(user\?\.id \?\? null, enabled\)/);
  assert.doesNotMatch(
    settings,
    /useEffect\(\(\) => \{[\s\S]{0,240}setSharedSendOnEnter/,
    "opening Settings must not write a stale DEFAULT_SETTINGS value into the shared store",
  );

  assert.match(project, /<ChatInput/);
  assert.doesNotMatch(project, /useSharedSendOnEnter|shouldSubmitComposerOnEnter|<Textarea/);
  assert.doesNotMatch(project, /e\.key === "Enter" && !e\.shiftKey/);
});

test("paid billing remains reachable and every unavailable state has a truthful next action", () => {
  const settings = read("src/components/SettingsDialog.tsx");
  const billing = read("src/utils/payments.functions.ts");
  const pricing = read("src/routes/pricing.tsx");

  assert.match(settings, /v: "billing",\s*label: "Subscriptions"/);
  assert.doesNotMatch(settings, /hideBilling|tabs\.filter\(\(t\) => t\.v !== "billing"\)/);
  assert.match(settings, /onClick=\{handleRestore\}/);
  assert.match(settings, /Refresh billing status/);
  assert.match(settings, /Select Refresh billing status to retry/);
  assert.match(settings, /This shared plan is managed by the Family Sharing owner/);
  assert.match(
    settings,
    /Your own .* subscription is\s+still[\s\S]*billed and can be managed below/,
  );
  assert.match(settings, /billing conflict was detected/i);
  assert.match(settings, /No Stripe billing account is linked/);
  assert.doesNotMatch(settings, /plan changes in the Stripe billing portal/);
  assert.match(pricing, /Choose a plan on Pricing, then review/);
  assert.match(pricing, /Available plan changes/);
  assert.match(settings, /parseAllowedBillingPortalUrl\(res\.url\)/);
  assert.match(settings, /createPortalSession\(\{ data: \{\} \}\)/);
  assert.match(settings, /billingPortalAvailable/);
  assert.match(settings, /self-service portal is not configured/);
  assert.doesNotMatch(settings, /window\.open\(/);

  const portal = billing.slice(billing.indexOf("export const createPortalSession"));
  assert.match(portal, /\.validator\(\(data: \{ priceId\?: string \}\)/);
  assert.match(
    portal,
    /if \(data\.priceId !== undefined && !resolveBillingPlan\(data\.priceId\)\)/,
  );
  assert.match(portal, /subscriptionPortalFlow\(/);
  assert.match(
    portal,
    /return_url: billingReturnUrls\(process\.env\.KOVA_BILLING_RETURN_ORIGIN\)\.portal/,
  );
  assert.match(portal, /configuration/);
  assert.match(billing, /STRIPE_BILLING_PORTAL_CONFIGURATION_ID/);
  assert.doesNotMatch(portal, /data\.environment|data\.returnUrl/);
  assert.match(billing, /parseAllowedBillingPortalUrl\(portal\.url\)/);
  assert.match(billing, /existingError/);
  assert.match(billing, /activeSubscriptionCount/);
  assert.match(billing, /billingConflict/);
  assert.match(billing, /effectiveTier/);
  assert.match(billing, /summaryError/);
  assert.doesNotMatch(billing, /getStripeErrorMessage/);
  assert.doesNotMatch(billing, /return \{ error: error\./);
});

test("data controls describe the available privacy surface truthfully", () => {
  const settings = read("src/components/SettingsDialog.tsx");

  assert.doesNotMatch(settings, /Improve the model for everyone|Help improve Kova/);
  assert.doesNotMatch(settings, /GuestToggleRow/);
  assert.match(settings, />AI data controls</);
  assert.match(settings, /Model-training preferences are not available in Settings\./);
  assert.match(settings, /to="\/privacy"/);
  assert.match(settings, /how chats may be processed by KovaGPT and its AI providers/);
  assert.doesNotMatch(settings, /removed model-improvement switch/i);
  assert.doesNotMatch(settings, /removed guest training and marketing switches/i);
});

test("settings does not expose local switches for unenforced email, family, or location behavior", () => {
  const settings = read("src/components/SettingsDialog.tsx");
  const mapWidget = read("src/components/MapWidget.tsx");

  assert.match(settings, /<AccountEmailPreferences ownerId=\{isLoaded \? userKey : null\}/);
  assert.doesNotMatch(settings, /Always on|cannot be turned\s+off for security/);
  assert.match(settings, /Family controls are not available yet/);
  assert.match(settings, /Device location is not requested/);
  assert.doesNotMatch(settings, /title="Product updates"|title="Tips & guides"/);
  assert.doesNotMatch(settings, /title="Family-safe mode"/);
  assert.doesNotMatch(settings, /navigator\.geolocation|getCurrentPosition/);
  assert.doesNotMatch(settings, /kova-safe-audience|kova-family-pin/);

  assert.match(settings, /const controlId = useId\(\)/);
  assert.match(settings, /<label htmlFor=\{controlId\}/);
  assert.match(settings, /aria-describedby=\{hintId\}/);

  assert.match(mapWidget, /Map previews are not available yet/);
  assert.doesNotMatch(mapWidget, /localStorage|getItem\("kova-location"\)|<iframe/);
});

test("Settings delegates connector lifecycle to the server-backed Apps surface", () => {
  const settings = read("src/components/SettingsDialog.tsx");

  assert.match(settings, /onClick=\{\(\) => onOpenChange\(false\)\}/);
  const connections = read("src/components/SettingsConnectedConnections.tsx");
  assert.match(connections, /to="\/apps"/);
  assert.match(
    settings,
    /<SettingsConnectedConnections ownerId=\{userKey\} onNavigate=\{closeForNavigation\}/,
  );
  assert.match(connections, /Open connections page/);
  assert.match(connections, /composerPluginConnection/);
  assert.match(connections, /canReadConnection/);
  assert.match(connections, /entry.brandAsset.src/);
  for (const obsolete of [
    "linked-accounts",
    "getLinkedAccounts",
    "connectProvider",
    "disconnectProvider",
    "CONNECTOR_CATALOG",
    "ConnectorRow",
  ]) {
    assert.doesNotMatch(settings, new RegExp(obsolete), obsolete);
  }
});
