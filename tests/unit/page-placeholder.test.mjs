import assert from "node:assert/strict";
import test from "node:test";
import * as seo from "../../src/lib/seo-policy.mjs";
import * as website from "../../src/lib/public-website-paths.mjs";
import { loadUiModule, elements } from "../helpers/ui-state-harness.mjs";
const { PagePlaceholder } = loadUiModule("src/components/PagePlaceholder.tsx", {
  "lucide-react": new Proxy({}, { get: (_, key) => String(key) }),
  "@/components/WorkspacePageHeader": { WorkspacePageHeader: "WorkspacePageHeader" },
  "@/lib/seo-policy.mjs": seo,
  "@/lib/public-website-paths.mjs": website,
});
test("pending layouts keep destination shapes and expose no private content or duplicate landmarks", () => {
  for (const [path, kind] of Object.entries({
    "/files": "files",
    "/goals": "goals",
    "/work": "work",
    "/organization": "organization",
    "/sites": "sites",
    "/prompt-studio": "prompt-studio",
    "/audit-log": "activity",
    "/translate/fr-en": "translate",
    "/writing": "writing",
    "/write": "editor",
    "/projects/private-id/chat/private-chat": "transcript",
    "/share/private-token": "transcript",
    "/pricing": "pricing",
    "/overview": "overview",
    "/help": "help",
    "/status": "status",
    "/privacy": "legal",
    "/login": "account-entry",
    "/signup": "account-entry",
    "/inbox": "inbox",
    "/summary": "summary",
    "/knowledge-graph": "Knowledge Graph",
    "/brain": "Kova Brain",
    "/study": "Study",
    "/trusted-contacts": "Trusted contacts",
    "/context-packs": "Context Packs",
    "/finances": "Finances",
    "/kovas": "Custom Kovas",
    "/share-inbox": "Review shared text",
  })) {
    const tree = PagePlaceholder({ path });
    assert.equal(tree.props["data-loading-layout"], kind, path);
    assert.equal(tree.props["aria-hidden"], "true");
    assert.ok(elements(tree, (n) => n.props.className?.includes("bg-muted")).length, path);
    assert.equal(
      elements(tree, (n) => ["main", "input", "button", "a"].includes(n.type)).length,
      0,
      path,
    );
    assert.doesNotMatch(JSON.stringify(tree), /private-(token|id|chat)/);
  }
});
test("unknown paths never borrow a layout", () => {
  for (const path of ["/not-a-real-page", "/projects/a/chat/b/extra", "/translate/a/b"])
    assert.equal(PagePlaceholder({ path }).props["data-loading-layout"], undefined, path);
});
