// A Firefox navigation may replace the initial browsing context. Playwright
// retains the CSS viewport but the new context can lose its DPR and theme.
// Reset browser emulation on the new document, never the DOM's reported values.
export async function restoreDisplay(page, browserName, viewport, colorScheme, reducedMotion) {
  if (browserName !== "firefox") return;
  const state = await page.evaluate(() => document.readyState);
  if (state === "loading") throw Error("Firefox document is still loading");
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme, reducedMotion });
}

// On Firefox, ask the active document to reload itself. The automation
// command can lose its event stream when the browsing context changes.
// Require both an HTTP response and a browser-recorded reload, never a
// replacement goto, a same-document change or a retried test.
export async function reloadDocument(page, browserName, timeout = 30000) {
  const options = { waitUntil: "domcontentloaded", timeout };
  if (browserName !== "firefox") return page.reload(options);
  await page.waitForLoadState("load", { timeout });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const [response] = await Promise.all([
    page.waitForNavigation(options),
    page.evaluate(() => window.location.reload()),
  ]);
  if (!response?.ok()) throw Error("Firefox reload response " + response?.status());
  const type = await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.type);
  if (type !== "reload") throw Error("Expected a Firefox reload, saw " + type);
  return response;
}
