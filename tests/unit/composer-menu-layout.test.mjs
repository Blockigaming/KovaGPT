import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const composer = readFileSync("src/components/ChatInput.tsx", "utf8");
const styles = readFileSync("src/styles/composer-core.css", "utf8");
const chatStyles = readFileSync("src/styles/spec400-chat.css", "utf8");
const mobileStyles = readFileSync("src/styles/mobile-web-fixes.css", "utf8");

test("Attach spans the composer and switches sides for a tall draft", () => {
  assert.match(
    composer,
    /className="kova-composer-menu spec400-attach-menu kova-composer-full-menu"\s+side=\{longDraft \? "top" : "bottom"\}\s+align=\{isMobileLayout \? "center" : "start"\}\s+sideOffset=\{5\}\s+collisionPadding=\{8\}/,
  );
});

test("the centered phone attachment wrapper allows the full menu width", () => {
  const menu = styles.match(
    /\[data-slot="popover-content"\]\.kova-composer-full-menu\s*\{([^}]+)\}/,
  );
  const wrapper = mobileStyles.match(
    /\[data-radix-popper-content-wrapper\]:has\(> \.spec400-attach-menu\.kova-composer-full-menu\)\s*\{([^}]+)\}/,
  );
  assert.ok(menu);
  assert.ok(wrapper);
  assert.match(menu[1], /max-width: calc\(100vw - 16px\);/);
  assert.match(wrapper[1], /max-width: calc\(100vw - 16px\) !important;/);
});

test("composer menus own scrolling without a nested plugin scroll region", () => {
  const menu = styles.match(/\.kova-composer-menu\s*\{([^}]+)\}/)?.[1];
  assert.ok(menu);
  assert.match(
    menu,
    /max-height: min\(36rem, var\(--radix-popover-content-available-height, 80vh\)\)/,
  );
  assert.match(menu, /overflow-y: auto/);
  assert.match(menu, /overscroll-behavior: contain/);
  assert.doesNotMatch(styles, /\.kova-composer-plugin-list\s*\{[^}]*(?:overflow|max-height)/);
  assert.doesNotMatch(styles, /\.kova-composer-plugins\s*\{[^}]*border-top:/);
});

test("phone Attach uses the same anchored menu with phone upload options", () => {
  assert.match(composer, /renderComposerActions\(isMobileLayout\)/);
  assert.match(composer, /<PopoverAnchor virtualRef=\{composerAnchorRef\}/);
  assert.match(composer, /Upload from your phone/);
});

test("phone composer stays touch-sized and grows for multiline text or attachments", () => {
  const phone = chatStyles.slice(chatStyles.indexOf("@media (width < 1024px)"));
  assert.match(phone, /\.spec400-composer\s*\{[^}]*display: flex;[^}]*min-height: 136px/);
  assert.match(phone, /\.spec400-composer-input\s*\{\s*min-height: 26px;\s*max-height: 144px/);
  assert.match(phone, /\.spec400-send-button\s*\{\s*min-width: 44px;\s*width: 44px/);
  assert.match(phone, /\.spec400-expand-input\s*\{[^}]*min-height: 44px/);
  const surface = chatStyles.match(/\.spec400-composer\s*\{([^}]+)\}/)?.[1];
  assert.ok(surface);
  assert.match(surface, /display: flex/);
  assert.match(surface, /min-height: 148px/);
  assert.doesNotMatch(surface, /(?:^|[;{]\s*)height:|overflow: hidden/);
  assert.match(
    chatStyles,
    /\.spec400-composer-media\s*\{[^}]*flex-wrap: wrap[^}]*overflow: hidden auto/,
  );
  assert.match(chatStyles, /env\(safe-area-inset-bottom\)/);
  assert.match(composer, /const limit = isMobileLayout \? 144 : 240/);
  assert.match(composer, /const minimum = 26/);
  assert.match(composer, /const contentHeight = el\.scrollHeight/);
  assert.match(composer, /Math\.min\(Math\.max\(contentHeight, minimum\), limit\)/);
  assert.match(composer, /el\.style\.overflowY = contentHeight > limit \? "auto" : "hidden"/);
  assert.match(composer, /paddingBottom: `\$\{kbOffset \+ 8\}px`/);
});
