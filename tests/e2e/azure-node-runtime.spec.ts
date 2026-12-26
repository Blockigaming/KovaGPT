import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { waitForKovaHydration } from "./hydration";
import { installAuthenticatedFixture } from "./authenticated-fixture";

const origin = "http://127.0.0.1:4189";
const sourceSha = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
  timeout: 5000,
}).trim();
let forbiddenHosts: string[];

test.beforeEach(async ({ context, page }) => {
  forbiddenHosts = [];
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (/(?:^|\.)lovable\.(?:app|dev)$/iu.test(host)) forbiddenHosts.push(host);
  });
  // Page-scoped synthetic Auth fixtures take precedence. All other external
  // traffic, including production Supabase, fonts and analytics, is denied.
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort("blockedbyclient"),
  );
  await context.routeWebSocket("**/*", (socket) => socket.close());
});

test.afterEach(() => expect(forbiddenHosts).toEqual([]));

test("Node liveness and build identity work; missing backend readiness fails closed", async ({
  request,
}) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({
    ok: true,
    service: "kovagpt-web",
    environment: "ci",
  });
  const version = await request.get("/api/version");
  const identity = await version.json();
  expect(identity.sha).toMatch(/^[a-f0-9]{40}$/u);
  expect(identity.sha).toBe(sourceSha);
  expect(version.headers()["x-kova-build"]).toBe(identity.sha);
  const readiness = await request.get("/api/readyz");
  expect(readiness.status()).toBe(503);
  expect(await readiness.json()).toMatchObject({ status: "unavailable", capabilities: {} });
});

test("home hydrates and serves its scripts and styles from the Node origin", async ({
  page,
  request,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.name));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with email", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message KovaGPT", exact: true })).toHaveCount(0);
  const assets = await page
    .locator('script[src], link[rel="stylesheet"]')
    .evaluateAll((nodes) =>
      nodes
        .map((node) => node.getAttribute("src") || node.getAttribute("href") || "")
        .filter(Boolean),
    );
  const localAssets = assets
    .map((asset) => new URL(asset, origin))
    .filter((url) => url.origin === origin);
  expect(localAssets.length).toBeGreaterThan(1);
  for (const asset of localAssets) {
    const response = await request.get(asset.href);
    expect(response.status(), asset.pathname).toBe(200);
    if (/^\/assets\/[^/]+-[\w-]{8,}\.(?:js|css)$/u.test(asset.pathname)) {
      expect(response.headers()["cache-control"], asset.pathname).toMatch(/\bpublic\b/u);
      expect(response.headers()["cache-control"], asset.pathname).toMatch(/\bimmutable\b/u);
      expect(response.headers()["cache-control"], asset.pathname).toMatch(/max-age=31536000/u);
    }
  }
  expect(
    localAssets.some((asset) => /^\/assets\/[^/]+-[\w-]{8,}\.(?:js|css)$/u.test(asset.pathname)),
  ).toBe(true);
  for (const path of ["/", "/api/chat/history", "/api/version", "/assets/missing-deadbeef.js"]) {
    const response = await request.get(path);
    expect(response.headers()["cache-control"], path).toMatch(/\bno-store\b/u);
    expect(response.headers()["cache-control"], path).not.toMatch(/\bpublic\b/u);
  }
  expect(failures).toEqual([]);
});

test("public website navigation leaves the legacy catalog unloaded and missing pages remain unavailable", async ({
  page,
}) => {
  const catalogRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/\/assets\/public-content-[^/]+\.js$/u.test(path)) catalogRequests.push(path);
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  expect(catalogRequests).toEqual([]);

  await page.goto("/privacy", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page
    .getByRole("navigation", { name: "Public navigation", exact: true })
    .getByRole("link", { name: "Features", exact: true })
    .click();
  await expect(page).toHaveURL(/\/features$/u);
  await expect(page).toHaveTitle("Explore KovaGPT | KovaGPT");
  await expect(
    page.getByRole("heading", { level: 1, name: "Features", exact: true }),
  ).toBeVisible();
  expect(catalogRequests).toEqual([]);

  const missing = await page.goto("/azure-missing-public-page", { waitUntil: "domcontentloaded" });
  expect(missing?.status()).toBe(404);
  await waitForKovaHydration(page);
  await expect(page).toHaveURL("/");
  await expect(page.getByText("Sorry, this page doesn’t exist!", { exact: true })).toBeVisible();
});

test("hosted-auth integration opens and validates the existing password flow without sending credentials", async ({
  page,
}) => {
  const authenticationPosts: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === "POST" &&
      (/^\/auth\/v1\/(?:token|signup|otp|recover)(?:\/|$)/u.test(path) ||
        path.startsWith("/api/auth/"))
    ) {
      authenticationPosts.push(path);
    }
  });
  await page.goto("/auth?email=azure-test%40example.invalid&mode=sign-in", {
    waitUntil: "domcontentloaded",
  });
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Log in to Kova", exact: true }),
  ).toBeVisible();
  const email = page.getByLabel("Email address", { exact: true });
  await expect(email).toHaveValue("azure-test@example.invalid");
  await expect(email).toHaveJSProperty("readOnly", true);
  const password = page.getByLabel("Password", { exact: true });
  const submit = page.getByRole("button", { name: "Log in", exact: true });
  await expect(submit).toBeDisabled();
  await password.fill("short");
  await expect(submit).toBeDisabled();
  await password.fill("synthetic-not-submitted");
  await expect(submit).toBeEnabled();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveJSProperty("readOnly", false);
  await email.fill("invalid");
  await email.blur();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a valid email address.", { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(authenticationPosts).toEqual([]);
});

test("guest Projects and Library routes hydrate without an external service", async ({ page }) => {
  await page.goto("/projects", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("button", { name: "Continue with email", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "New project", exact: true })).toHaveCount(0);
  await page.goto("/library", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("button", { name: "Continue with email", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Search Library", exact: true })).toHaveCount(0);
});

test("authenticated shell streams a synthetic response through the existing chat contract", async ({
  page,
}) => {
  await installAuthenticatedFixture(page);
  let chatRequests = 0;
  await page.route("**/api/chat", (route) => {
    chatRequests += 1;
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON().messages.at(-1)?.content).toBe(
      "Synthetic local transport check",
    );
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Azure local stream verified"}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.route("**/api/title", (route) =>
    route.fulfill({ json: { title: "Azure local test" } }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const account = page
    .getByRole("navigation", { name: "Primary navigation", exact: true })
    .getByRole("button", { name: "Account menu", exact: true });
  await expect(account).toBeVisible();
  await account.click();
  const accountMenu = page.getByRole("menu");
  await expect(
    accountMenu.getByText("shell-parity@example.invalid", { exact: true }),
  ).toBeVisible();
  await expect(accountMenu.getByRole("menuitem", { name: "Log out", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(accountMenu).toBeHidden();
  await expect(account).toBeFocused();
  const composer = page.getByRole("textbox", { name: "Message KovaGPT" });
  await composer.fill("Synthetic local transport check");
  await composer.press("Enter");
  await expect(
    page.getByText("Azure local stream verified", { exact: true }).first(),
  ).toBeVisible();
  expect(chatRequests).toBe(1);
});

test("retired integration routes stay absent and chat rejects malformed ingress", async ({
  request,
}) => {
  for (const route of ["/.lovable/oauth/consent", "/lovable/email/auth/webhook"]) {
    const response = await request.get(route, { maxRedirects: 0 });
    expect(response.status(), route).toBe(404);
  }
  const malformed = await request.post("/api/chat", {
    data: "{",
    headers: { "Content-Type": "application/json" },
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toMatchObject({ code: "invalid_json", retryable: false });
});

test("advertising CSP nonces match the real hydrated scripts and block untrusted inline handlers", async ({
  page,
  request,
}) => {
  const first = await request.get("/");
  const second = await request.get("/", {
    headers: { "x-kova-csp-nonce": "AAAAAAAAAAAAAAAAAAAAAA==" },
  });
  const extract = (value: string) => value.match(/'nonce-([A-Za-z0-9+/]{22}==)'/)?.[1];
  const firstNonce = extract(first.headers()["content-security-policy"]);
  const secondNonce = extract(second.headers()["content-security-policy"]);
  expect(firstNonce).toBeTruthy();
  expect(secondNonce).toBeTruthy();
  expect(firstNonce).not.toBe(secondNonce);
  expect(secondNonce).not.toBe("AAAAAAAAAAAAAAAAAAAAAA==");
  expect(first.headers()["cache-control"]).toBe("private, no-store");
  const response = await page.goto("/");
  await waitForKovaHydration(page);
  const nonce = await page.locator('meta[property="csp-nonce"]').getAttribute("content");
  expect(response?.headers()["content-security-policy"]).toContain(`'nonce-${nonce}'`);
  expect(response?.headers()["content-security-policy"]).not.toContain("unsafe-eval");
  const scripts = await page
    .locator('script:not([type="application/json"])')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).nonce));
  expect(scripts.length).toBeGreaterThan(1);
  expect(scripts.every((value) => value === nonce)).toBe(true);
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.setAttribute("onclick", "window.__kovaUntrustedInline = true");
    document.body.append(button);
    button.click();
  });
  expect(await page.evaluate(() => Reflect.get(window, "__kovaUntrustedInline"))).toBeUndefined();
});
