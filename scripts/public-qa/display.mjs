// A Firefox navigation may replace the initial browsing context. Playwright
// retains the CSS viewport but the new context can lose its DPR and theme.
// Reset browser emulation on the new document, never the DOM's reported values.
export async function restoreDisplay(page, browserName, viewport, colorScheme, reducedMotion) {
  if (browserName !== "firefox") return;
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme, reducedMotion });
}
