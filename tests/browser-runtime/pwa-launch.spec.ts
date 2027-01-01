import { test, expect, devices } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

test.use({ serviceWorkers: "allow" });
test("mobile launch survives a cold start, repeated outage and manual recovery", async ({
  browser,
  browserName,
}) => {
  const worker = await readFile("public/kova-sw.js"),
    offline = await readFile("public/offline.html");
  let state = "ready",
    hits = 0;
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/kova-sw.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(worker);
      return;
    }
    res.setHeader("Content-Type", "text/html");
    if (req.url === "/offline.html") {
      res.end(offline);
      return;
    }
    if (req.url === "/" || req.url === "/?kova-retry=1") {
      hits++;
      if (state === "down" || state === "disconnect") {
        if (state === "disconnect") state = "ready";
        req.socket.destroy();
        return;
      }
      if (state === "gateway") {
        state = "ready";
        res.writeHead(503);
        res.end("Unavailable");
        return;
      }
      if (state === "slow") {
        setTimeout(() => res.end("Online shell"), 2500);
        return;
      }
    }
    res.end("Online shell");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No fixture port");
  const origin = "http://127.0.0.1:" + address.port;
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    isMobile: browserName !== "firefox",
    serviceWorkers: "allow",
  });
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(async () => {
      localStorage.setItem("fixture-draft", "private draft");
      await navigator.serviceWorker.register("/kova-sw.js");
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const online = page.getByText("Online shell", { exact: true });
    const retry = page.getByRole("link", { name: "Try again" });
    for (const mode of ["slow", "gateway", "disconnect"]) {
      hits = 0;
      state = mode;
      await page.goto(origin);
      await expect(online).toBeVisible();
      if (mode === "slow") expect(hits).toBe(1);
      if (mode === "gateway") expect(hits).toBe(2);
    }
    state = "down";
    await page.goto(origin);
    await expect(retry).toBeVisible();
    for (let i = 0; i < 2; i++) {
      await expect(retry).toHaveAttribute("href", i === 0 ? "/?kova-retry=1" : "/");
      const navigated = page.waitForEvent("framenavigated");
      await retry.click();
      await navigated;
      await expect(retry).toBeVisible();
      expect(await page.content()).not.toContain("private draft");
    }
    // WebKit's protocol offline mode intercepts page.goto before it reaches
    // the service worker. Use the real retry link from the outage page.
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(retry).toBeVisible();
    if (browserName === "chromium") {
      await page.goto(origin);
      await expect(retry).toBeVisible();
    }
    state = "ready";
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
    await retry.click();
    await expect(online).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("fixture-draft"))).toBe("private draft");
    expect(
      await page.evaluate(async () => {
        const urls = [];
        for (const key of await caches.keys())
          for (const req of await (await caches.open(key)).keys())
            urls.push(new URL(req.url).pathname);
        return urls;
      }),
    ).toEqual(["/offline.html"]);
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
  }
});
