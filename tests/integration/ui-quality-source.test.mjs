import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import postcss from "postcss";
import ts from "typescript";

const styles = await readFile("src/styles.css", "utf8");
const coreStyles = await readFile("src/styles/core-system.css", "utf8");
const menuStyles = await readFile("src/styles/composer-core.css", "utf8");
const sidebarStyles = await readFile("src/styles/sidebar-core.css", "utf8");
const responseStyles = await readFile("src/components/response-action-refinement.css", "utf8");
const popover = await readFile("src/components/ui/popover.tsx", "utf8");
const composerStyles = await readFile("src/styles/spec400-chat.css", "utf8");
const home =
  (await readFile("src/routes/index.tsx", "utf8")) +
  "\n" +
  (await readFile("src/components/HomeChatStarters.tsx", "utf8"));
const root = await readFile("src/routes/__root.tsx", "utf8");
const message = await readFile("src/components/ChatMessage.tsx", "utf8");
const streamingStatus = await readFile("src/components/StreamingStatus.tsx", "utf8");
const composer = await readFile("src/components/ChatInput.tsx", "utf8");
const starters = await readFile("src/components/HomeChatStarters.tsx", "utf8");
const homeFrame = await readFile("src/components/HomeChatFrame.tsx", "utf8");
const modelSelector = await readFile("src/components/ResponsiveModelSelector.tsx", "utf8");
const pricing = await readFile("src/routes/pricing.tsx", "utf8");
const publicShell = await readFile("src/components/public/PublicShell.tsx", "utf8");
const publicFooter = await readFile("src/components/PublicFooter.tsx", "utf8");
const publicSite = await readFile("src/components/public/PublicSite.tsx", "utf8");
const resetPassword = await readFile("src/routes/reset-password.tsx", "utf8");
const seoLanding = await readFile("src/components/SeoLanding.tsx", "utf8");
const sidebar = await readFile("src/components/Sidebar.tsx", "utf8");
const states = await readFile("src/components/states.tsx", "utf8");
const logo = await readFile("src/components/NovaLogo.tsx", "utf8");
const logoAsset = await readFile("public/kova-logo.png");
const runtime = await readFile("src/components/PlatformRuntime.tsx", "utf8");
const uiQuality = await readFile("tests/e2e/ui-quality.spec.ts", "utf8");
const packageJson = JSON.parse(await readFile("package.json", "utf8"));

function openingTag(source, name, marker) {
  // Arrow handlers contain ">" too; parse TSX so an attribute cannot truncate
  // the tag before its accessible name and disabled-state assertions.
  const file = ts.createSourceFile(
    "component.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const matches = [];
  function visit(node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(file) === name
    ) {
      const tag = node.getText(file);
      if (marker.test(tag)) matches.push(tag);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.equal(matches.length, 1, `one ${name} element must match ${marker}`);
  return matches[0];
}

function declarations(source, selector, media = null) {
  const matches = [];
  postcss.parse(source).walkRules((rule) => {
    if (!rule.selectors.some((value) => value.replace(/\s+/g, " ").trim() === selector)) return;
    const mediaParents = [];
    for (let parent = rule.parent; parent; parent = parent.parent) {
      if (parent.type === "atrule" && parent.name === "media") mediaParents.unshift(parent.params);
    }
    if ((mediaParents.join(" / ") || null) === media) matches.push(rule);
  });
  assert.ok(matches.length > 0, `the canonical stylesheet must own ${selector} under ${media}`);
  return Object.assign(
    {},
    ...matches.map((rule) =>
      Object.fromEntries(
        rule.nodes.filter((node) => node.type === "decl").map((node) => [node.prop, node.value]),
      ),
    ),
  );
}

test("shared interaction styles cover composer, menus, motion, and narrow phones", () => {
  const focus = declarations(
    composerStyles,
    '.spec400-composer[data-focus-origin="keyboard"]:focus-within',
  );
  assert.equal(focus.outline, "none");
  assert.equal(focus["outline-offset"], "0");
  assert.match(styles, /\[role="menuitem"\]:focus-visible/);
  assert.match(styles, /@media \(max-width: 359px\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  // The current prompts are vertical rows. Portaled menus own a higher,
  // viewport-bounded layer instead of hiding an obsolete starter grid.
  assert.doesNotMatch(starters, /className="spec400-starter-actions"/);
  assert.doesNotMatch(starters, /kova-starter-grid/);
  assert.match(popover, /<PopoverPrimitive\.Portal>/);
  assert.match(popover, /z-50/);
  assert.match(popover, /var\(--radix-popover-content-available-height/);
  assert.match(popover, /overflow-y-auto overflow-x-hidden overscroll-contain/);
  const scrim = declarations(sidebarStyles, "button.kova-sidebar-scrim");
  assert.equal(scrim["border-radius"], "0");
  assert.equal(scrim.background, "rgb(0 0 0 / 45%)");
  assert.equal(scrim["backdrop-filter"], undefined);
  assert.match(
    coreStyles,
    /@media \(prefers-reduced-transparency: reduce\)[\s\S]*?\.kova-composer-menu\)[\s\S]*?background: var\(--background\) !important;/,
  );
  assert.match(home, /const greeting = useHomeGreeting/);
  assert.match(starters, /headingId="chat-greeting"\s+heading=\{greeting\}/);
  assert.match(homeFrame, /<h1\s+id=\{headingId\}/);
  assert.match(homeFrame, /className="kova-home-greeting-text">\{heading\}<\/span>/);
  assert.match(homeFrame, /<NovaLogo mark className="kova-home-welcome-logo" \/>/);
  assert.equal(
    declarations(sidebarStyles, ".kova-assistant button.kova-sidebar-scrim").background,
    "transparent",
  );
  assert.match(composer, /COMPOSER_TOOLS/);
  assert.match(composer, /renderComposerActions\(isMobileLayout\)/);
  assert.doesNotMatch(starters, /EMPTY_STATE_STARTERS\.map/);

  // A blocked attachment may explain the blocker, but it must not submit the message.
  assert.match(composer, /const blockedAttachmentMessage = blockedAttachment/);
  assert.match(
    composer,
    /const canSubmit =\s*!conversationFull &&\s*!pasteOffer &&\s*!disabled &&\s*\(online \|\| localEligible\) &&\s*Boolean\(value\.trim\(\) \|\| validAttachmentInstruction\) &&\s*!blockedAttachmentMessage;/,
  );
  const sendButton = openingTag(composer, "button", /aria-label="Send message"/);
  assert.match(sendButton, /disabled=\{!canSubmit\}/);
  // A long-press consumes its own click; an ordinary activation submits.
  assert.match(
    sendButton,
    /if \(event\.detail > 0 && sendHoldConsumed\.current\) return;\s*triggerSubmit\(\);/,
  );
  assert.match(sendButton, /hidden=\{!hasDraft\}/);
  const submit = composer.slice(
    composer.indexOf("const triggerSubmit ="),
    composer.indexOf("const nextSubmittingRef ="),
  );
  assert.match(submit, /if \(blockedAttachmentMessage\) \{[\s\S]*?return;\s*\}/);
  assert.ok(submit.indexOf("if (blockedAttachmentMessage)") < submit.indexOf("onSubmit("));
  assert.match(
    composer,
    /const localEligible = Boolean\(\s*workspace && !attachments\.length && !selectedTool && localTask\(value\),?\s*\);/,
  );
  assert.match(submit, /if \(!online && !localEligible\) return;/);
  assert.match(
    composer,
    /blockedAttachmentMessage\s*\?\?\s*\(conversationFull\s*\? conversationLimitMessage\(userTier\)\s*:\s*!online\s*\? localEligible\s*\? "Use on-device model"\s*: "Reconnect to send"/,
  );
  assert.match(
    composer,
    /\{blockedAttachmentMessage && \(\s*<p className="spec400-composer-hint" role="status">\s*\{blockedAttachmentMessage\}/,
  );
});

test("core chat surfaces use shared workspace primitives", () => {
  for (const className of ["kova-message", "kova-user-message", "kova-assistant-message"]) {
    assert.match(message, new RegExp(className));
  }
  for (const className of ["spec400-composer", "spec400-toolbar-button", "spec400-send-button"]) {
    assert.match(composer, new RegExp(className));
  }
  assert.match(sidebar, /kova-sidebar/);
  assert.match(sidebar, /kova-chat-row/);
  assert.match(sidebar, /kova-new-chat/);
  assert.match(styles, /overflow-anchor: auto/);
  assert.match(logo, /kova-logo-mark/);
  assert.match(logo, /<img\s+src="\/kova-logo\.png"/);
  assert.equal(logoAsset.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.match(logo, /decorative = false/);
  assert.match(logo, /alt = "KovaGPT"/);
  assert.match(logo, /aria-hidden=\{decorative \|\| undefined\}/);
  assert.match(logo, /aria-label=\{decorative \? undefined : alt\}/);
  assert.match(logo, /alt=\{decorative \? "" : alt\}/);
  assert.match(logo, /data-logo-variant=\{mark \? "mark" : "standard"\}/);
  assert.doesNotMatch(logo, /<svg|onError=/);
  assert.doesNotMatch(styles, /\.kova-logo-mark\s*\{[\s\S]*?mask: url/);
  const sidebarBrand = sidebar.match(
    /<span\b[^>]*className="kova-sidebar-brand[^"]*"[^>]*>([\s\S]*?)<\/span>/,
  )?.[1];
  assert.ok(sidebarBrand, "expanded navigation keeps one brand label");
  assert.match(sidebarBrand, /<NovaLogo decorative sidebar className="h-6 w-6" \/>/);
  assert.equal(sidebarBrand.replace(/<NovaLogo[^>]*\/>/, "").trim(), "KovaGPT");
  const railSource = sidebar.slice(
    sidebar.indexOf('aria-label="Collapsed navigation"'),
    sidebar.indexOf("<aside"),
  );
  assert.match(railSource, /Expand sidebar/);
  assert.match(railSource, /kova-rail-header/);
  assert.equal(
    (sidebar.match(/<NovaLogo\b/g) ?? []).length,
    1,
    "expanded navigation owns the brand; rail owns navigation controls",
  );
  assert.doesNotMatch(starters, /<NovaLogo/);
  assert.doesNotMatch(home, /<NovaLogo/);
  assert.match(publicSite, /<PublicShell>/);
  assert.doesNotMatch(publicSite, /<NovaLogo/);
  const publicShellStart = publicShell.indexOf("export function PublicShell(");
  assert.ok(publicShellStart > 0, "the public header and platform shell have separate owners");
  const publicHeader = publicShell.slice(0, publicShellStart);
  const platformShell = publicShell.slice(publicShellStart);
  assert.match(openingTag(publicHeader, "NovaLogo", /decorative/), /className="h-6 w-6"/);
  assert.match(openingTag(platformShell, "NovaLogo", /decorative/), /className="h-6 w-6"/);
  assert.match(
    platformShell,
    /if \(isIOSApp\) \{\s*return \([\s\S]*?<NovaLogo decorative className="h-6 w-6" \/>\s*Back to KovaGPT[\s\S]*?\n\s*\);\s*\}\s*return \(/,
    "the iOS return header is exclusive with the full public shell",
  );
  const footerLogo = openingTag(publicFooter, "NovaLogo", /decorative/);
  assert.match(footerLogo, /\bmark\b/);
  assert.match(footerLogo, /className="h-6 w-6"/);
  assert.match(seoLanding, /<PublicShell>/);
  assert.doesNotMatch(seoLanding, /<NovaLogo/);
  assert.match(pricing, /data-billing-page/);
  assert.match(pricing, /<PublicShell>/);
  assert.doesNotMatch(pricing, /<NovaLogo/);
  const recoveryLogo = openingTag(resetPassword, "NovaLogo", /\bmark\b/);
  assert.match(recoveryLogo, /className="mb-6 h-8 w-8"/);
  assert.doesNotMatch(
    recoveryLogo,
    /\bdecorative\b/,
    "the standalone recovery mark keeps its accessible name",
  );
  // Guest navigation uses the owner mark with the wordmark; the browser
  // contract verifies its decorative semantics and fetches the real asset.
  assert.match(uiQuality, /await expect\(sidebarBrand\)\.toHaveText\("KovaGPT"\)/);
  assert.match(uiQuality, /sidebarBrand\.locator\("img"\)\)\.toHaveCount\(1\)/);
  assert.match(uiQuality, /const ownerAsset = await page\.request\.get\("\/kova-logo\.png"\)/);
  assert.match(uiQuality, /expect\(ownerAsset\.ok\(\)\)\.toBe\(true\)/);
  assert.match(uiQuality, /ownerAsset\.headers\(\)\["content-type"\]\)\.toContain\("image\/png"\)/);
  assert.match(
    uiQuality,
    /expect\(\(await ownerAsset\.body\(\)\)\.byteLength\)\.toBeGreaterThan\(0\)/,
  );
});

test("canonical reference styles own shell and composer contracts without retired layers", () => {
  const imports = [];
  postcss.parse(styles).walkAtRules("import", (rule) => imports.push(rule.params));
  for (const file of [
    "core-system.css",
    "sidebar-core.css",
    "composer-core.css",
    "spec400-chat.css",
    "visual-tokens.css",
    "control-geometry.css",
    "reference-surfaces.css",
    "workspace-layout.css",
  ]) {
    assert.equal(
      imports.filter((value) => value === `"./styles/${file}"`).length,
      1,
      `${file} is imported once`,
    );
  }
  for (const file of [
    "chatgpt-parity.css",
    "chatgpt-final-parity.css",
    "assistant.css",
    "assistant-modern.css",
  ]) {
    assert.ok(!imports.some((value) => value.includes(file)), `${file} must remain retired`);
    assert.doesNotMatch(runtime, new RegExp(file.replaceAll(".", "\\.")));
  }
  assert.ok(
    imports.indexOf('"./styles/spec400-chat.css"') >
      imports.indexOf('"./styles/composer-core.css"'),
  );
  assert.doesNotMatch(styles, /@import "\.\/styles\/core-workspace\.css";/);
  assert.doesNotMatch(
    styles,
    /DAY10 composer focus contract|FINAL composer keyboard focus contract/,
  );

  // Shared legacy utilities cannot take geometry or a permanent outline back
  // from the scoped composer, sidebar and empty-page owners.
  postcss.parse(styles).walkRules((rule) => {
    assert.doesNotMatch(
      rule.selector,
      /\.(?:kova-composer|spec400-composer|kova-sidebar|kova-empty-chat)(?![-\w])/,
    );
  });
  const surface = declarations(composerStyles, ".spec400-composer");
  assert.equal(surface.display, "flex");
  assert.equal(surface["flex-direction"], "column");
  assert.equal(surface["grid-template-columns"], undefined);
  assert.equal(surface["grid-template-areas"], undefined);
  assert.equal(surface["min-height"], "148px");
  assert.equal(surface["border-radius"], "var(--kova-radius-composer, 26px)");
  assert.equal(surface.background, "var(--composer-background, var(--surface-secondary))");
  assert.equal(surface.outline, undefined, "an idle composer has no permanent outline");
  assert.equal(
    declarations(composerStyles, '.spec400-composer[data-focus-origin="keyboard"]:focus-within')
      .outline,
    "none",
  );
  const send = declarations(composerStyles, ".spec400-send-button");
  for (const key of ["width", "height", "min-width", "min-height"]) assert.equal(send[key], "36px");
  assert.equal(send["border-radius"], "50%");
  const phone = declarations(composerStyles, ".spec400-composer", "(width < 1024px)");
  assert.equal(phone.display, "flex");
  assert.equal(phone["flex-direction"], "column");
  const touchSend = declarations(composerStyles, ".spec400-send-button", "(width < 1024px)");
  for (const key of ["width", "height", "min-width", "min-height"])
    assert.equal(touchSend[key], "44px");

  assert.match(message, /import "\.\/response-action-refinement\.css";/);
  const actionSelector =
    ".kova-message .kova-message-actions.kova-response-action-bar button.kova-message-icon-action";
  const compactAction = declarations(responseStyles, actionSelector);
  const touchAction = declarations(
    responseStyles,
    actionSelector,
    "(width < 1024px), (pointer: coarse)",
  );
  for (const key of ["width", "height", "min-width", "min-height"]) {
    assert.equal(compactAction[key], "28px");
    assert.equal(touchAction[key], key.includes("height") ? "44px" : "36px");
  }
  assert.equal(declarations(responseStyles, ".kova-message-actions")["flex-wrap"], "wrap");
  assert.match(message, /kova-response-action-bar[^"\n]*overflow-x-auto/);
  assert.doesNotMatch(message, /Edit in Canvas|Compare versions/);
  assert.equal(declarations(menuStyles, ".kova-composer-menu").background, "var(--popover)");

  const coreStart = styles.indexOf("/* Core workspace overhaul:");
  const coreEnd = styles.indexOf("/* End core workspace overhaul.");
  assert.ok(
    coreStart >= 0 && coreEnd > coreStart,
    "the remaining shared utility section stays bounded",
  );
  assert.equal((styles.match(/\/\* Core workspace overhaul:/g) ?? []).length, 1);
  const trailingStyles = styles.slice(styles.indexOf("*/", coreEnd) + 2);
  const trailingRules = postcss
    .parse(trailingStyles)
    .nodes.filter((node) => node.type !== "comment");
  assert.ok(trailingRules.every((node) => node.type === "rule"));
  assert.deepEqual(
    trailingRules.map((rule) => rule.selector.replace(/\s+/g, "")),
    [
      '[role="dialog"]forminput.border-input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="hidden"])',
      '[role="dialog"]form:is(label,div:has(>label)):has(+:is(input.border-input,textarea.border-input))',
      '[role="dialog"]formlabel>:is(input.border-input,textarea.border-input)',
      ':root[data-kova-input-modality="pointer"]:is(button,a,[role="button"],[role="menu"],[role="menuitem"],[role="tab"],[data-slot="select-trigger"],[data-slot="select-item"],[data-slot="menu-item"],[role="option"],[role="combobox"],[tabindex="-1"]):focus',
      ':root:not([data-kova-input-modality="pointer"]):is(button,a,input,textarea,select,[tabindex],[role="option"],[role="menuitem"],[role="combobox"]):focus-visible',
    ],
    "only scoped dialog-field and accessible focus repairs may follow shared utilities",
  );
});

test("composer focus, menu placement, and truthful guest controls cannot regress", async () => {
  assert.doesNotMatch(composer, /outlineWidth:\s*"2px"/);
  assert.doesNotMatch(composer, /outlineColor:\s*"currentColor"/);
  assert.match(composer, /surface\?: "empty" \| "conversation"/);
  const syntax = ts.createSourceFile(
    "ChatInput.tsx",
    composer,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const positionedPopovers = [];
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(syntax) === "PopoverContent")
      positionedPopovers.push(node.attributes.getText(syntax));
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  for (const className of ["kova-composer-menu spec400-attach-menu kova-composer-full-menu"]) {
    const popover = positionedPopovers.find((props) => props.includes(`className="${className}"`));
    assert.ok(popover, `${className} retains its positioned popover`);
    assert.match(popover, /aria-label="Attach files and tools"/);
    assert.match(popover, /side=\{longDraft \? "top" : "bottom"\}/);
    assert.match(popover, /sideOffset=\{5\}/);
    assert.match(popover, /collisionPadding=\{8\}/);
  }
  assert.doesNotMatch(composer, /spec400-options-panel|setOptionsOpen/);
  assert.match(composerStyles, /\.spec400-toolbar-button,[\s\S]*?min-height: 44px;/);
  assert.match(composer, /\["ArrowDown", "ArrowUp", "Home", "End"\]\.includes\(event\.key\)/);
  assert.match(composer, /button:not\(:disabled\),a\[href\]/);
  assert.match(composer, /controls\[next\]\?\.focus\(\)/);
  assert.match(composer, /onKeyDown=\{handleMenuKeyDown\}/);
  assert.match(composer, /isComposing: Boolean\(native\.isComposing \|\| composingRef\.current\)/);
  const stopButton = openingTag(composer, "button", /aria-label="Stop generating"/);
  assert.match(stopButton, /type="button"/);
  assert.match(stopButton, /onClick=\{onStop\}/);
  assert.doesNotMatch(stopButton, /disabled=|aria-disabled=/);
  assert.match(home, /surface=\{showEmptyChat \? "empty" : "conversation"\}/);
  assert.doesNotMatch(home, /<HomeChatStarters/);
  assert.doesNotMatch(starters, /EMPTY_STATE_STARTERS/);
  assert.match(starters, /<HomeChatFrame[\s\S]*?\{children\}/);
  assert.match(
    homeFrame,
    /<div className=\{home \? "kova-empty-composer" : "spec400-composer-dock[^"]*"\}>\s*\{children\}/,
  );
  assert.match(starters, /<ContinueWorking/);
  assert.doesNotMatch(starters, /onSubmit|triggerSubmit|fetch\(/);
  assert.match(modelSelector, /kova-model-static/);

  const lockedBranch = modelSelector.match(/if \(locked\)[\s\S]*?<\/span>\s*\);/)?.[0] ?? "";
  assert.ok(lockedBranch, "locked model branch should remain explicit");
  assert.doesNotMatch(lockedBranch, /ChevronDown|pointer-events-none|aria-hidden/);
  assert.doesNotMatch(sidebar, /navLink\("\/discovery", "Discover", Compass\)/);
  assert.doesNotMatch(sidebar, /"Maps", Map, isOn\("\/maps"\), "New"/);
});

test("shell error and not-found states use safe copy, landmarks, and real recovery", () => {
  assert.match(openingTag(home, "main", /id="main-content"/), /tabIndex=\{-1\}/);
  const boundaryMain = openingTag(states, "main", /data-app-error-boundary/);
  assert.match(boundaryMain, /id="main-content"/);
  assert.match(boundaryMain, /tabIndex=\{-1\}/);
  assert.match(boundaryMain, /className="kova-state-screen"/);
  assert.match(states, /data-app-error-boundary/);
  assert.match(states, /window\.location\.reload\(\)/);
  assert.match(states, /href="\/"/);
  assert.doesNotMatch(states, /incidentId|createIncidentId|app-error-reference/);
  assert.doesNotMatch(states, /description=\{this\.state\.error\.message\}/);
  const notFound = root.slice(
    root.indexOf("function NotFoundComponent()"),
    root.indexOf("function ErrorComponent"),
  );
  const routeError = root.slice(
    root.indexOf("function ErrorComponent"),
    root.indexOf("export const Route"),
  );
  for (const source of [notFound, routeError]) {
    const landmark = openingTag(source, "main", /id="main-content"/);
    assert.match(landmark, /tabIndex=\{-1\}/);
    assert.match(landmark, /className="kova-state-screen"/);
    assert.match(landmark, /data-ui-reference="chatgpt.error-state"/);
  }
  assert.match(notFound, /This page isn’t available/);
  assert.match(notFound, /window\.history\.back\(\)/);
  assert.match(notFound, /<Link to="\/"/);
  assert.match(routeError, /await router\.invalidate\(\)/);
  // Reset the error boundary before refreshing the route; a rejected refresh
  // must still offer a full reload instead of leaving Retry stuck.
  assert.match(routeError, /reset\(\);\s*try \{\s*await router\.invalidate\(\)/);
  assert.match(routeError, /catch \{[\s\S]*?window\.location\.reload\(\)/);
  assert.match(routeError, /href="\/"/);
  assert.doesNotMatch(routeError, /error\.message|incidentId|createIncidentId/);
});

test("chat waiting states share a single indicator and completed replies preserve real timing", () => {
  assert.match(streamingStatus, /data-chat-loading/);
  assert.match(streamingStatus, /role="status"/);
  assert.match(home, /<ChatLoadingIndicator transcript \/>/);
  assert.match(message, /<ChatLoadingIndicator label="Waiting for response" \/>/);
  assert.match(home, /const responseStartedAt = Date\.now\(\)/);
  assert.match(home, /const workedMs = Math\.max\(0, Date\.now\(\) - responseStartedAt\)/);
  assert.match(home, /inFlightTargetRef\.current\?\.conversationId === active\.id/);
  assert.match(home, /inFlightTargetRef\.current\.assistantMessageId === m\.id/);
  assert.match(message, /Worked for \{formatResponseTime\(message\.workedMs \/ 1000\)\}/);
  assert.match(message, /<MessageActivityList activities=\{message\.activities\}/);
});

test("the public visual gate executes the focused Chromium interactions and screenshots", () => {
  const command = packageJson.scripts["test:visual"];
  assert.match(command, /node --test tests\/visual\/\*\.test\.mjs/);
  assert.match(
    command,
    /KOVA_BROWSER_PREVIEW=node playwright test tests\/e2e\/ui-quality\.spec\.ts/,
  );
  assert.match(command, /--project=phone-390x844/);
  assert.match(command, /--project=tablet-1024x768/);
  assert.match(command, /--project=desktop-1440x900/);
  assert.doesNotMatch(command, /--grep/);
});
