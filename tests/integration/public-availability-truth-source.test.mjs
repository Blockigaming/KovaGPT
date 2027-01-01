import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8");

test("external assistant and developer surfaces do not publish unfinished integrations", () => {
  const connect = read("src/routes/connect.tsx");
  const mcp = read("src/routes/mcp.ts");
  const oauthResource = read("src/routes/[.well-known]/oauth-protected-resource.ts");
  const developers = read("src/routes/developers.index.tsx");
  const developerDoc = read("src/routes/developers.$docSlug.tsx");

  assert.match(connect, /Assistant connections are not available yet/);
  assert.match(connect, /not\s+an installable MCP server/);
  assert.doesNotMatch(connect, /claude mcp add|create-connector=true|New plugin dialog/);

  assert.match(mcp, /handleDeveloperMcp/);
  const developerRuntime = read("src/lib/pricing/developer-platform.server.ts");
  assert.match(developerRuntime, /KOVA_DEVELOPER_API_ENABLED/);
  assert.match(developerRuntime, /KOVA_DEVELOPER_BILLING_ENABLED/);
  assert.match(developerRuntime, /developer_platform_disabled/);
  assert.match(developerRuntime, /authenticateDeveloper/);
  assert.doesNotMatch(mcp, /listTools/);

  assert.match(oauthResource, /mcpOAuthMetadata\(true\)/);
  const oauthRuntime = read("src/lib/pricing/mcp-oauth.server.ts");
  assert.match(oauthRuntime, /KOVA_MCP_OAUTH_ENABLED/);
  assert.match(oauthRuntime, /external_connection_unavailable/);
  assert.doesNotMatch(oauthResource, /resolveBackendUrl/);

  assert.match(
    developers,
    /Paid execution requires an enabled, funded account and current pricing/,
  );
  assert.match(developers, /No official SDK is published yet/);
  assert.match(developers, /noindex, nofollow/);
  assert.match(developerDoc, /throw notFound\(\)/);
  assert.match(developerDoc, /DEVELOPER_REFERENCE_BY_SLUG/);
  assert.match(developerDoc, /noindex, follow/);
  assert.doesNotMatch(developerDoc, /noindex, nofollow/);
  assert.match(
    read("src/lib/developer-reference.mjs"),
    /Browser OAuth discovery is available only when/,
  );
});

test("draft review pages cannot be returned through the generic public route", () => {
  const route = read("src/routes/$slug.tsx");
  const reviewGuard = route.indexOf("if (item?.review) throw notFound()");
  const publicReturn = route.indexOf('return { kind: "page" as const, item, related:');

  assert.ok(reviewGuard >= 0, "review content must have an explicit not-found guard");
  assert.ok(
    publicReturn > reviewGuard,
    "the review guard must run before returning public content",
  );
});

test("public capability copy excludes retired or unsupported claims", () => {
  const llms = read("public/llms.txt");
  const writer = read("src/routes/ai-writer.tsx");

  assert.match(llms, /Free users use Argon Lite normally and Argon Medium with Thinking enabled/);
  assert.match(llms, /Plus includes all models in Lite, Medium, High, Extra High and Max/);
  assert.match(llms, /Ultra uses four parallel subagents of the selected foundation/);
  assert.match(llms, /Product labels do not imply separately trained model weights/);
  assert.match(llms, /Pro includes all models through Ultra/);
  assert.doesNotMatch(llms, /Free includes Lite and Thinking modes/);
  assert.match(llms, /Voice input is not currently part of the supported web product/);
  assert.match(llms, /Scheduled background work and image editing are not currently available/);
  assert.doesNotMatch(llms, /Creative, Precise, Code, Study|use voice/);

  assert.match(writer, /exact voice match is not guaranteed/);
  assert.match(writer, /check the result before sending or publishing it/);
  assert.doesNotMatch(writer, /learns your voice|publishable prose in seconds|preserving voice/);
});

test("install metadata is complete and support identity is consistent", () => {
  const rootRoute = read("src/routes/__root.tsx");
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  const help = [read("src/routes/help.tsx"), read("src/lib/help-center-data.ts")].join("\n");
  const unsubscribe = read("src/routes/unsubscribe.tsx");
  const helpNotification = read("src/lib/email-templates/help-contact-notification.tsx");

  assert.match(rootRoute, /rel: "manifest", href: "\/manifest\.webmanifest"/);
  assert.equal(manifest.name, "KovaGPT");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.ok(manifest.icons.length >= 2);
  assert.ok(manifest.icons.every((icon) => icon.src.startsWith("/") && icon.type === "image/png"));

  for (const source of [help, unsubscribe, helpNotification]) {
    assert.doesNotMatch(source, /help@kovagpt\.com/);
    assert.match(source, /support@kovagpt\.com/);
  }
  assert.match(help, /Settings → Billing/);
  assert.doesNotMatch(help, /Settings → Subscription/);
});

test("enterprise inquiry form is labeled and describes direct submission truthfully", () => {
  const dialog = read("src/components/EnterpriseContactDialog.tsx");
  const submit = dialog.slice(dialog.indexOf("const submit"), dialog.indexOf("return ("));

  for (const id of [
    "enterprise-name",
    "enterprise-email",
    "enterprise-company",
    "enterprise-team-size",
    "enterprise-needs",
  ]) {
    assert.match(dialog, new RegExp(`htmlFor="${id}"`));
    assert.match(dialog, new RegExp(`id="${id}"`));
  }
  assert.match(dialog, /This does not start a subscription or charge you/);
  assert.match(dialog, /accepted for delivery/);
  assert.match(dialog, /grid-cols-1.*sm:grid-cols-2/);
  assert.match(dialog, /"\/api\/public\/help-submit"/);
  assert.match(dialog, /variant: "enterprise"/);
  assert.match(dialog, /inFlight\.current/);
  assert.doesNotMatch(dialog, /mailto:|window\.location\.href\s*=/);
  assert.doesNotMatch(submit, /onOpenChange\(false\)/);
});
