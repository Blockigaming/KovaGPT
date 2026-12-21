import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const toggle = await readFile("src/components/DirectoryViewToggle.tsx", "utf8");
const routes = {
  projects: await readFile("src/routes/projects.tsx", "utf8"),
  library: await readFile("src/routes/library.tsx", "utf8"),
  apps: await readFile("src/routes/apps.tsx", "utf8"),
  images: await readFile("src/components/ImageWorkspace.tsx", "utf8"),
};
const restoreFocus = await readFile("src/lib/dialog-return-focus.ts", "utf8");
const destinationLoading = await readFile("src/components/DestinationLoading.tsx", "utf8");
function loadingComponent(name) {
  const source = destinationLoading.match(
    new RegExp(`export function ${name}\\b[\\s\\S]*?\\n\\}`),
  )?.[0];
  assert.ok(source, `${name} should exist in DestinationLoading`);
  return source;
}

test("workspace discovery routes expose one deliberate main landmark contract", () => {
  for (const [name, source] of Object.entries(routes)) {
    assert.match(source, /<main[\s\S]{0,220}id="main-content"/, name);
    assert.match(source, /tabIndex=\{-1\}/, name);
    assert.match(
      source,
      /aria-labelledby=(?:"|\{[^}]*"?)(?:projects|library|apps|images)-title/,
      name,
    );
  }
});

test("Connections uses one page name and one truthful signed-out action", () => {
  assert.match(routes.apps, /title="Connections"/);
  assert.match(routes.apps, /\{!isLoaded \? \([\s\S]*\{!isSignedIn && \(/);
  assert.match(routes.apps, /Sign in to connect tools/);
  assert.match(
    routes.apps,
    /<SignInButton mode="modal">\s*<Button variant="outline">Sign in<\/Button>/,
  );
  assert.doesNotMatch(routes.apps, /FILTER_CATEGORIES|You haven't connected any apps/);
  assert.match(routes.apps, /GitHub connection status is unavailable/);
  assert.match(routes.apps, /min-h-11/);
  assert.match(
    routes.apps,
    /import \{ ConnectionsLoading, ConnectionsLoadingDirectory \} from "@\/components\/DestinationLoading"/,
  );
  assert.match(routes.apps, /\{!isLoaded \? \(\s*<ConnectionsLoadingDirectory\s*\/>/);
  assert.match(
    loadingComponent("ConnectionsLoading"),
    /role="status" className="sr-only">\s*Loading connections…/,
  );
  assert.doesNotMatch(routes.apps, /aria-busy=\{!isLoaded \|\| undefined\}/);
});

test("Library preserves search and pagination controls and presents honest empty states", () => {
  assert.match(routes.library, /\(isSignedIn \|\| items\.length > 0\) && !loadError \? \(/);
  assert.match(routes.library, /nextPage && !loadError && \(/);
  assert.match(routes.library, /onClick=\{\(\) => void load\(true\)\}/);
  assert.match(routes.library, /Load more saved items/);
  assert.match(routes.library, /Nothing saved in this browser/);
  assert.match(routes.library, /Saved in this browser/);
  assert.match(routes.library, /role="group"\s+aria-label="Library filters"/);
  assert.match(routes.library, /aria-pressed=\{filter === item\.id\}/);
  // Keep the header's action space while account-owned rows are still loading.
  // Interaction guards are asserted here and exercised by directory-mobile-density.
  assert.match(
    routes.library,
    /actions=\{\s*<>\s*<Button\s+size="sm"\s+variant="outline"\s+className="kova-directory-refresh rounded-full"/,
  );
  assert.match(
    routes.library,
    /disabled=\{!principalReady \|\| loading \|\| folderBusy\}\s+onClick=\{principalReady \? refreshLibrary : undefined\}/,
  );
  assert.match(
    routes.library,
    /\{isSignedIn && \(\s*<Button\s+className="spec400-library-upload"\s+disabled=\{!principalReady\}\s+onClick=\{principalReady \? \(\) => setUploadOpen\(true\) : undefined\}/,
  );
  assert.doesNotMatch(routes.library, /principalReady && \(items\.length > 0 \|\| loadError\)/);
  assert.match(
    routes.library,
    /import \{ LibraryLoadingRows \} from "@\/components\/DestinationLoading"/,
  );
  assert.match(
    routes.library,
    /loading && items\.length === 0 \? \(\s*<LibraryLoadingRows view=\{view\}\s*\/>/,
  );
  const loading = loadingComponent("LibraryLoadingRows");
  assert.match(loading, /role="status"\s+aria-labelledby="library-loading-title"/);
  assert.match(loading, /<h2 id="library-loading-title"[^>]*>\s*Loading Library\s*<\/h2>/);
  assert.doesNotMatch(routes.library, /aria-busy=\{!isLoaded \|\| loading \|\| undefined\}/);
  assert.doesNotMatch(routes.library, /Storage totals require backend usage records/);
  assert.doesNotMatch(routes.library, />\s*\{loadError\}\s*</);
});

test("Library preview owns modal focus and mutation errors stay actionable", () => {
  assert.match(routes.library, /from "@\/components\/ui\/dialog"/);
  assert.match(
    routes.library,
    /const previewReturnFocusRef = useRef<HTMLButtonElement \| null>\(null\)/,
  );
  assert.match(routes.library, /onFocus=\{\(event\) => \{\s*previewReturnFocusRef\.current/);
  assert.match(routes.library, /onPointerDown=\{\(event\) => \{\s*previewReturnFocusRef\.current/);
  assert.match(routes.library, /<Dialog\s+open=\{Boolean\(detailKey \|\| visiblePreviewItem\)\}/);
  assert.match(routes.library, /<DialogContent[\s\S]*?onCloseAutoFocus=\{/);
  assert.match(
    routes.library,
    /restoreDialogFocus\(\s*trigger\?\.isConnected\s*\? trigger\s*:\s*\(librarySearchRef\.current \?\? libraryRootRef\.current\)/,
  );
  assert.match(restoreFocus, /openedUrl !== window\.location\.href/);
  assert.match(restoreFocus, /!target\?\.isConnected/);
  assert.match(restoreFocus, /target\.focus\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(routes.library, /window\.addEventListener\("keydown"/);
  assert.match(routes.library, /Could not delete this Library item\. Please try again\./);
  assert.match(
    routes.library,
    /Some removals were canceled or could not be confirmed\. Review the remaining items and try again\./,
  );
  assert.match(
    routes.library,
    /restoreDeletedItem\(\);\s*toast\.error\("Could not delete this Library item/,
  );
  assert.match(
    routes.library,
    /reconcileDeleted\(savedIds\.filter\([\s\S]{0,100}status === "fulfilled"/,
  );
  assert.doesNotMatch(routes.library, /toast\.error\([^;]*\.message/);
});

test("Images gives every repeated control a single contextual accessible name", () => {
  assert.match(routes.images, /aria-label=\{`Use \$\{p\.label\} style`\}/);
  assert.match(routes.images, /src=\{p\.image\}[\s\S]{0,80}alt=""/);
  assert.match(routes.images, /aria-label=\{`Open image: \$\{h\.prompt\}`\}/);
  assert.match(routes.images, /src=\{h\.imageUrl\}[\s\S]{0,80}alt=""/);
  assert.match(routes.images, /aria-label=\{`Download image: \$\{h\.prompt\}`\}/);
  assert.match(routes.images, /aria-label=\{`Remove image: \$\{h\.prompt\}`\}/);
  assert.match(routes.images, /Image history/);
  assert.match(routes.images, /!isSignedIn \? \([\s\S]*Sign in to generate images/);
  assert.match(routes.images, /role="status"\s+aria-labelledby="image-generating-label"/);
  assert.match(routes.images, /<span id="image-generating-label"[^>]*>\s*Generating image…/);
  assert.doesNotMatch(routes.images, /aria-busy=\{loading \|\| undefined\}/);
  assert.match(
    routes.images,
    /Image generation failed\. Your prompt is kept here so you can try again\./,
  );
  assert.match(
    routes.images,
    /error === IMAGE_GENERATION_UNAVAILABLE\s*\? IMAGE_GENERATION_UNAVAILABLE\s*: error\.startsWith\("Enter valid custom dimensions:"\)\s*\? error\s*: "Image generation failed\. Your prompt is kept here so you can try again\."/,
  );
  assert.doesNotMatch(routes.images, /Check your prompt and try again/);
  assert.doesNotMatch(routes.images, />\s*\{error\}\s*</);
});

test("Projects exposes contextual repeated controls and state semantics", () => {
  assert.match(routes.projects, /aria-label=\{`Options for \$\{p\.name\}`\}/);
  assert.match(routes.projects, /<DirectoryViewToggle view=\{view\} onChange=\{setView\}/);
  assert.match(toggle, /aria-pressed=\{view === value\}/);
  assert.match(routes.projects, /aria-expanded=\{showArchived\}/);
  assert.match(routes.projects, />\s*Clear search\s*</);
});
