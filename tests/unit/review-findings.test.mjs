import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const read = (path) => readFileSync(path, "utf8");

test("Playwright starts the built preview app before browser tests", () => {
  const config = read("playwright.config.ts");
  assert.match(config, /webServer:\s*{/);
  assert.match(config, /npm run preview -- --host 127\.0\.0\.1 --port 4189/);
  assert.match(config, /url:\s*"http:\/\/127\.0\.0\.1:4189"/);
});

test("retired compatibility email routes are absent and support delivery remains fail closed", () => {
  const support = read("src/routes/api/public/help-submit.ts");
  for (const path of [
    "src/routes/lovable/email/transactional/send.ts",
    "src/routes/lovable/email/auth/preview.ts",
  ]) {
    assert.equal(existsSync(path), false, path);
  }
  assert.match(support, /sendSupportEmail/u);
  assert.match(read("src/lib/support-email.server.mjs"), /support_email_not_configured/u);
  assert.doesNotMatch(support, /\/lovable|legacyLovable/iu);
});

test("MCP validates Supabase bearer tokens and uses the real user id for created tasks", () => {
  const mcp = read("src/lib/mcp/index.ts");
  assert.match(mcp, /supabase\.auth\.getUser\(token\)/);
  assert.match(mcp, /isAuthenticated:\s*\(\) => Boolean\(token && userId\)/);
  assert.match(mcp, /const userId = ctx\.getUserId\(\)/);
  assert.match(mcp, /created_by: userId/);
  assert.doesNotMatch(mcp, /created_by:\s*ctx\.getUserId\(\) \|\| null/);
});

test("image generation validates n before quota and supports exactly one image", () => {
  const route = read("src/routes/api/generate-image.ts");
  const workflow =
    read("src/lib/multimodal/image-request-policy.mjs") +
    read("src/lib/multimodal/image-request-policy.d.mts");
  assert.ok(route.indexOf("normalizeImageSettings(parsed)") < route.indexOf("enforceQuota("));
  assert.match(workflow, /n:\s*1;/);
  assert.match(workflow, /input\.n !== undefined && input\.n !== 1/);
  assert.match(workflow, /One image is supported per request/);
  assert.match(workflow, /n:\s*1,/);
});

test("sitemap excludes private and noindex workflows", () => {
  const sitemapPolicy = read("src/lib/seo-policy.mjs");
  for (const path of [
    "/checkout/return",
    "/summary",
    "/audit-log",
    "/projects",
    "/scheduled-tasks",
    "/write",
    "/apps",
    "/library",
    "/reset-password",
    "/unsubscribe",
  ]) {
    assert.equal(
      sitemapPolicy.includes('{ path: "' + path + '",'),
      false,
      path + " must not be advertised in the public sitemap",
    );
  }
  for (const path of ["/", "/pricing", "/study-assistant", "/privacy"]) {
    assert.equal(
      sitemapPolicy.includes('{ path: "' + path + '",'),
      true,
      path + " should remain in the public sitemap",
    );
  }
});

test("study assistant only promises upload formats supported by the composer", () => {
  const study = read("src/routes/study-assistant.tsx");
  const composer = read("src/components/ChatInput.tsx");
  assert.doesNotMatch(study, /upload PDFs?/i);
  assert.match(study, /Paste text or upload images of your notes/i);
  assert.match(composer, /f\.type\.startsWith\("image\/"\)/);
  assert.match(composer, /f\.type\.startsWith\("text\/"\)/);
});

test("model selectors only advertise backed intelligence modes", () => {
  const desktop = read("src/components/ChatInput.tsx");
  const responsive = read("src/components/ResponsiveModelSelector.tsx");
  const chat = read("src/routes/api/chat.ts");
  const shell = read("src/routes/index.tsx");
  assert.match(desktop, /ResponsiveModelSelector as ModelSelector/);
  assert.match(desktop, /<ModelSelector/);
  assert.match(responsive, /versionGroupsForTier\(userTier\)/);
  for (const selector of [desktop, responsive])
    assert.doesNotMatch(selector, /KOVA_VERSIONS|kova-version|KovaGPT version|Kova 3\.[345]/);
  assert.doesNotMatch(shell, /kovaVersion|kova-version/);
  assert.doesNotMatch(
    chat,
    /kovaVersion|KOVA_VERSION|IS_LEGACY_KOVA|previous-generation model|Math\.random\(\) \* 4000/,
  );
  assert.match(chat, /if \(m\.reasoning\)/);
  assert.equal(existsSync("src/lib/kova-version.ts"), false);
});

test("uploads retain authoritative tier quotas and reject invalid sizes before autosave", () => {
  const composer = read("src/components/ChatInput.tsx");
  const modes = read("src/lib/modes.ts");
  const chat = read("src/routes/api/chat.ts");
  const quota = read("src/lib/upload-quota.server.mjs");
  assert.match(modes, /DAILY_UPLOAD_LIMIT_BY_TIER[\s\S]*?free: DAILY_PLAN_ALLOWANCES.free.uploads/);
  assert.doesNotMatch(composer, /tryUseUpload\(|u\.uploads >= DAILY_UPLOAD_LIMIT/);
  assert.match(
    composer,
    /<ComposerUploadAllowance ownerId=\{isLoaded \? \(user\?\.id \?\? null\) : null\}/,
  );
  assert.match(
    chat,
    /reserveUploads\(\s*auth,\s*uploadedAttachments,\s*DAILY_UPLOAD_LIMIT_BY_TIER\[callerTier\],\s*signal/,
  );
  // Only pasted cards (validated at ingress to the typed-message limit) skip the allowance.
  assert.match(
    chat,
    /const uploadedAttachments = currentAttachments\.filter\(\s*\(attachment\) => !\(attachment\.kind === "text_file" && attachment\.pasted\),\s*\);/,
  );
  assert.match(chat, /if \(!uploadAllowed\)[\s\S]*?status: 429/);
  assert.match(quota, /try_reserve_daily_uploads/);
  assert.match(
    quota,
    /if \(error \|\| typeof data !== "boolean"\) throw new Error\("upload_quota_unavailable"\)/,
  );
  assert.match(quota, /item\.kind !== "library_file"/);
  for (const [guard, next] of [
    ["f.size > MAX_IMAGE_FILE_BYTES", "attachmentAutoSave.save(completed, readScope)"],
    [
      "f.size > (isDocument ? 10 * 1024 * 1024 : MAX_TEXT_FILE_BYTES)",
      "attachmentAutoSave.save(completed, readScope, isDocument ? f : undefined)",
    ],
  ]) {
    const start = composer.indexOf(guard);
    const save = composer.indexOf(next, start);
    assert.ok(start >= 0 && save > start, "Validate file size before persistence/admission");
    const rejection = composer.slice(start, composer.indexOf("const uploading:", start));
    assert.match(rejection, /status: "failed"/);
    assert.match(rejection, /continue;/);
  }
});

test("scheduled task surfaces stay truthful while the runner is disabled", () => {
  const server = read("src/lib/scheduled-tasks.functions.ts");
  const route = read("src/routes/scheduled-tasks.tsx");
  const sidebar = read("src/components/Sidebar.tsx");
  const palette = read("src/components/CommandPalette.tsx");
  const capabilities = read("src/platform/capabilities.ts");
  const capabilityRegistry = read("src/lib/capability-registry.ts");
  const help = read("src/routes/help.tsx");
  const study = read("src/routes/study-assistant.tsx");
  const product = read("src/lib/product-completeness.server.ts");
  const notifications = read("src/routes/notifications.tsx");
  const parity = read("docs/chatgpt-feature-parity.md");
  assert.match(server, /activeScheduledExecutionReadiness\(\)/);
  assert.match(
    read("src/lib/scheduled-execution-readiness.server.ts"),
    /scheduled_task_runtime_ready/,
  );
  assert.match(route, /Scheduled Tasks Status/);
  assert.match(route, /Upgrading will not enable scheduled/);
  assert.doesNotMatch(route, /Schedule KovaGPT to do something for you later/);
  // Approved navigation uses the concise destination name. Truthfulness lives in
  // the destination's runtime readiness notice and creation gate, not a suffix.
  assert.match(sidebar, /const availableShortcuts = SIDEBAR_ITEMS.filter/);
  assert.match(route, /!executionAvailable[\s\S]*?aria-label="Scheduled Tasks Status"/);
  assert.match(route, /visibleAccess === "eligible" && \(/);
  // Exercise the actual JSX creation gate rather than pinning one spelling of
  // the disabled expression. Loading must retain the placeholder control while
  // keeping creation unavailable even if an older readiness value was true.
  const tree = ts.createSourceFile(
    "scheduled-tasks.tsx",
    route,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const creationButtons = [];
  const visit = (node) => {
    if (
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(tree) === "Button" &&
      node.children.some(
        (child) => ts.isJsxText(child) && child.text.includes("New scheduled task"),
      )
    ) {
      creationButtons.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  assert.equal(creationButtons.length, 1, "One new-task creation control");
  const button = creationButtons[0];
  const attribute = (name) =>
    button.openingElement.attributes.properties.find(
      (item) => ts.isJsxAttribute(item) && item.name.getText(tree) === name,
    );
  const disabled = attribute("disabled")?.initializer;
  assert.ok(disabled && ts.isJsxExpression(disabled) && disabled.expression);
  const creationDisabled = new Function(
    "visibleAccess",
    "executionAvailable",
    `return (${disabled.expression.getText(tree)});`,
  );
  assert.match(
    attribute("onClick")?.getText(tree) ?? "",
    /openTaskEditor\("new", "settings", event\.currentTarget\)/,
  );
  let visibility = button.parent;
  while (
    visibility &&
    !(
      ts.isJsxExpression(visibility) &&
      visibility.expression &&
      ts.isBinaryExpression(visibility.expression) &&
      visibility.expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    )
  ) {
    visibility = visibility.parent;
  }
  assert.ok(visibility, "Creation remains inside its access-state gate");
  const creationVisible = new Function(
    "visibleAccess",
    `return (${visibility.expression.left.getText(tree)});`,
  );
  for (const [access, ready, visible, isDisabled] of [
    ["loading", false, true, true],
    ["loading", true, true, true],
    ["eligible", false, true, true],
    ["eligible", true, true, false],
    ["unavailable", false, false, true],
    ["signed-out", false, false, true],
    ["error", false, false, true],
  ]) {
    assert.equal(creationVisible(access), visible, `${access}: creation visibility`);
    assert.equal(
      creationDisabled(access, ready),
      isDisabled,
      `${access}, runner=${ready}: creation gate`,
    );
  }
  assert.match(route, /<AutomationBuilder[\s\S]*?open=\{executionAvailable && builderOpen\}/);
  assert.match(
    route,
    /<ScheduledTaskEditor[\s\S]*?executionAvailable=\{executionAvailable && visibleAccess === "eligible"\}/,
  );
  assert.match(read("src/components/ScheduledTaskEditor.tsx"), /!task && !executionAvailable/);
  assert.match(palette, /Scheduled Tasks status/);
  assert.match(capabilities, /label: "Scheduled Tasks status"/);
  assert.match(
    capabilityRegistry,
    /Background scheduled execution is unavailable until an approved scheduler and fresh heartbeat are connected/,
  );
  assert.match(capabilityRegistry, /Previously saved task records can still be managed/);
  assert.doesNotMatch(help, /image generation, scheduled tasks/);
  assert.doesNotMatch(study, /scheduled reminders/i);
  assert.match(product, /title: "Scheduled execution unavailable"/);
  assert.match(notifications, /historical task notifications/);
  assert.match(parity, /\| Tasks\s+\| CRUD, recurrence, pause\/resume/);
  assert.match(parity, /live scheduler\/OAuth callbacks/);
});

test("billing checkout and entitlements use exact supported plan keys", () => {
  const plans = read("src/lib/billing-plans.ts");
  const checkout = read("src/utils/payments.functions.ts");
  const apiAuth = read("src/lib/api-auth.server.ts");
  const clientTier = read("src/hooks/useTier.ts");
  const webhook = read("src/routes/api/public/payments/webhook.ts");
  const policy = read("src/lib/billing-policy.mjs");
  const checkoutParams = read("src/lib/billing-policy-params.ts");
  assert.match(plans, /plus_monthly:\s*\{[^}]*tier: "plus"[^}]*trialPeriodDays: 0/);
  assert.match(plans, /pro_monthly:\s*\{[^}]*tier: "pro"[^}]*trialPeriodDays: 0/);
  assert.match(plans, /export const BILLING_ENV = "live" as const/);
  assert.match(plans, /Object\.prototype\.hasOwnProperty\.call\(BILLING_PLANS, value\)/);
  assert.ok(
    checkout.indexOf("const plan = resolveBillingPlan(data.priceId)") <
      checkout.indexOf("const session = await createMonthlyIntroCheckout("),
  );
  assert.match(checkout, /if \(!plan\) throw new Error\("Invalid priceId"\)/);
  // Live checkout keeps the resolved plan; only the trusted staging fixture replaces its price.
  assert.match(
    checkout,
    /const staging = stagingCheckoutConfiguration\(process\.env, plan\.lookupKey, userId\)/,
  );
  assert.match(checkout, /const environment = staging \? "sandbox" : BILLING_ENV/);
  assert.match(
    checkout,
    /createMonthlyIntroCheckout\(\{[\s\S]*?\n\s*plan: staging \? \{ \.\.\.plan, livePriceId: staging\.priceId \} : plan,/,
  );
  assert.match(policy, /lookup_keys: \[plan\.lookupKey\]/);
  assert.match(policy, /price\.id !== plan\.livePriceId/);
  assert.match(checkoutParams, /line_items: \[\{ price: input\.priceId, quantity: 1 \}\]/);
  assert.doesNotMatch(checkoutParams, /trial_period_days:|trial_end:/);
  for (const source of [checkout, apiAuth, clientTier])
    assert.doesNotMatch(source, /\.includes\(["'](?:plus|pro)["']\)/);
  assert.match(apiAuth, /resolveEffectiveBillingTier\(caller\.supabaseAdmin, userId\)/);
  assert.match(apiAuth, /return getUserTier\(caller, caller\.userId\)/);
  assert.match(clientTier, /getMyPlanTier/);
  assert.match(read("src/utils/plan.functions.ts"), /resolveEffectiveBillingTier/);
  assert.doesNotMatch(apiAuth, /tierForLookupKey|\.from\("subscriptions"\)/);
  assert.doesNotMatch(clientTier, /tierForLookupKey|\.from\("subscriptions"\)/);
  assert.match(webhook, /from\("billing_plan_tiers"\)/);
  assert.match(webhook, /mapping\.stripe_price_id|stripe_price_id/);
});
