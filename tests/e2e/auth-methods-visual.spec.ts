import { loopbackPreviewHeaders } from "../helpers/loopback-preview-headers.mjs";
import { openAdditionalCheck } from "./hosted-verification-fixture";
import { expect, test, type Page } from "@playwright/test";
import { waitForKovaHydration } from "./hydration";

const fixtureOrigin = "http://127.0.0.1:8081";
const fixtureToken = "kova-local-challenge-token";
type AuthRequest = { path: string; body: Record<string, unknown> };

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBe(fixtureOrigin);
});

async function navigateToAuth(page: Page, path: string) {
  if (page.context().browser()?.browserType().name() !== "webkit") {
    await page.goto(path);
    return;
  }
  // WebKit cannot fulfill redirects. Resolve only local document hops first,
  // then navigate to the canonical URL so the browser and SSR agree.
  let url = new URL(path, fixtureOrigin);
  for (let hop = 0; hop < 8; hop++) {
    expect(url.origin).toBe(fixtureOrigin);
    expect(["/auth", "/"]).toContain(url.pathname);
    const response = await page.request.get(url.href, { maxRedirects: 0 });
    const location = response.headers().location;
    if (response.status() >= 300 && response.status() < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    expect(response.status()).toBe(200);
    await page.route(
      url.href,
      (route) =>
        route.fulfill({
          response,
          headers: loopbackPreviewHeaders(url.href, response.headers()),
        }),
      { times: 1 },
    );
    await page.goto(url.href);
    return;
  }
  throw new Error("Too many local auth redirects");
}

async function installHostedFixture(page: Page, theme: "light" | "dark", phone: boolean) {
  const requests: AuthRequest[] = [];
  const unexpected: string[] = [];
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(
    ({ origin, mode, token }) => {
      if (window.location.origin !== origin || window.top !== window) return;
      localStorage.setItem("kova-theme-mode", mode);
      // A manual button keeps the challenge pending until the test explicitly completes it.
      let button: HTMLButtonElement | undefined;
      Object.defineProperty(window, "turnstile", {
        value: {
          render(
            element: HTMLElement,
            options: { sitekey: string; callback: (token: string) => void },
          ) {
            if (options.sitekey !== "kova-local-auth-visual-only")
              throw new Error("Unexpected CAPTCHA site key");
            button = document.createElement("button");
            button.type = "button";
            button.textContent = "Complete local verification";
            button.addEventListener("click", () => options.callback(token), { once: true });
            element.replaceChildren(button);
            return "local-widget";
          },
          remove() {
            button?.remove();
          },
        },
      });
    },
    { origin: fixtureOrigin, mode: theme, token: fixtureToken },
  );

  // Only the isolated preview's read-only assets reach the network. No OTP is sent.
  await page.context().routeWebSocket("**/*", (socket) => socket.close());
  await page.context().route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname: path } = new URL(request.url());
    const method = request.method();
    if (origin === fixtureOrigin) {
      if (method === "GET" && path === "/auth/v1/settings")
        return route.fulfill({
          json: { external: { email: true, phone }, passkeys_enabled: false },
        });
      if (method === "POST" && (path === "/auth/v1/otp" || path === "/auth/v1/verify")) {
        requests.push({ path, body: request.postDataJSON() });
        if (path === "/auth/v1/otp") return route.fulfill({ json: {} });
        return route.fulfill({
          status: 403,
          json: { code: "otp_expired", msg: "Synthetic expired code" },
        });
      }
      if (!path.startsWith("/auth/v1/") && ["GET", "HEAD"].includes(method))
        return route.continue();
    }
    if (path.startsWith("/auth/v1/") || !["GET", "HEAD"].includes(method))
      unexpected.push(`${method} ${path}`);
    return route.abort("blockedbyclient");
  });
  return { requests, unexpected };
}

async function completeChallenge(page: Page, requests: AuthRequest[]) {
  const check = page.getByRole("region", { name: "Security check" });
  await expect(check).toBeVisible();
  await expect(check.getByRole("button", { name: "Cancel security check" })).toBeEnabled();
  expect(requests).toHaveLength(0);
  await check.getByRole("button", { name: "Complete local verification" }).click();
  await expect(check).toHaveCount(0);
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].path).toBe("/auth/v1/otp");
  expect(requests[0].body).toMatchObject({ gotrue_meta_security: { captcha_token: fixtureToken } });
}

for (const theme of ["light", "dark"] as const) {
  test(`email code rejection and safe return to password (${theme})`, async ({ page }, info) => {
    const { requests, unexpected } = await installHostedFixture(page, theme, false);
    await navigateToAuth(page, "/auth?email=review%40example.invalid&mode=sign-in");
    await waitForKovaHydration(page);
    await page.getByRole("button", { name: "Email me a code or link", exact: true }).click();
    await completeChallenge(page, requests);
    await expect(
      page.getByRole("heading", { name: "Check your email", exact: true }),
    ).toBeVisible();
    const code = page.getByLabel("Email verification code", { exact: true });
    const verify = page.getByRole("button", { name: "Verify email code", exact: true });
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expect(verify).toBeDisabled();
    await code.fill("12a345");
    await expect(verify).toBeDisabled();
    await code.fill("123456");
    await verify.click();
    await expect(
      page.getByText("That code could not be verified. Check the email or request a new one.", {
        exact: true,
      }),
    ).toBeVisible();
    expect(requests.map(({ path }) => path)).toEqual(["/auth/v1/otp", "/auth/v1/verify"]);
    expect(requests[0].body).toMatchObject({ email: "review@example.invalid", create_user: false });
    expect(requests[1].body).toMatchObject({
      email: "review@example.invalid",
      token: "123456",
      type: "email",
    });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await info.attach(`email-code-${theme}`, {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await page.emulateMedia({ forcedColors: "active" });
    await expect(code).toBeVisible();
    await expect(verify).toBeVisible();
    await page.getByRole("button", { name: "Use a different email", exact: true }).click();
    await expect(page.getByLabel("Email address", { exact: true })).toBeFocused();
    await expect(code).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[1].body)).not.toContain(fixtureToken);
    expect(unexpected).toEqual([]);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`phone sign-in rejects invalid and expired OTPs (${theme})`, async ({ page }, info) => {
    const { requests, unexpected } = await installHostedFixture(page, theme, true);
    await navigateToAuth(page, "/auth");
    await waitForKovaHydration(page);
    const dialog = page.getByRole("dialog", { name: "Log in to Kova", exact: true });
    await dialog.getByRole("button", { name: "Continue with phone", exact: true }).click();
    const phone = page.getByLabel("Phone number", { exact: true });
    const send = page.getByRole("button", { name: "Text me a code", exact: true });
    await expect(send).toBeDisabled();
    await phone.fill("+1 555 010 1234");
    await send.click();
    await completeChallenge(page, requests);
    const code = page.getByLabel("SMS verification code", { exact: true });
    const verify = page.getByRole("button", { name: "Verify and sign in", exact: true });
    await expect(code).toBeVisible();
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expect(verify).toBeDisabled();
    await code.fill("123456");
    await verify.click();
    const phoneDialog = page.getByRole("dialog", { name: "Sign in with phone", exact: true });
    await expect(phoneDialog.getByRole("alert")).toContainText("That code could not be verified");
    expect(requests.map(({ path }) => path)).toEqual(["/auth/v1/otp", "/auth/v1/verify"]);
    expect(requests[0].body).toMatchObject({
      phone: "+15550101234",
      create_user: false,
      channel: "sms",
    });
    expect(requests[1].body).toMatchObject({ phone: "+15550101234", token: "123456", type: "sms" });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await info.attach(`phone-code-${theme}`, {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await page.emulateMedia({ forcedColors: "active" });
    await expect(code).toBeVisible();
    await page.getByRole("button", { name: "Other sign-in methods", exact: true }).click();
    await expect(dialog.getByLabel("Email address", { exact: true })).toBeVisible();
    await expect(code).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[1].body)).not.toContain(fixtureToken);
    expect(unexpected).toEqual([]);
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const method of ["check", "verify", "recover"] as const) {
    const name = { check: "Trusted device", verify: "SMS challenge", recover: "Recovery code" }[
      method
    ];
    test(`${name} with a hosted session (${theme})`, async ({ page }) => {
      const { requests, unexpected } = await installHostedFixture(page, theme, false);
      await navigateToAuth(page, "/auth?email=review%40example.invalid&mode=sign-in");
      await waitForKovaHydration(page);
      const { calls, blocked } = await openAdditionalCheck(page, theme, method);
      const choose = {
        check: /Use a trusted device/u,
        verify: /Text me a code/u,
        recover: /Use a recovery code/u,
      }[method];
      await page.getByRole("button", { name: choose }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect
        .poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        .toBe(true);
      await page.emulateMedia({ forcedColors: "active" });
      if (method === "check") {
        await expect(dialog.getByText("436981", { exact: true })).toBeVisible();
        await dialog.getByRole("button", { name: "Check approval" }).click();
      } else {
        const input = dialog.getByLabel(
          method === "recover" ? /Single-use recovery code/u : /6-digit SMS code for ••••0123/u,
        );
        if (method === "verify") {
          await expect(dialog.getByRole("button", { name: "Resend text" })).toBeDisabled();
          await expect(dialog.getByText(/It expires after 2 minutes/u)).toBeVisible();
        }
        const submit = dialog.getByRole("button", { name: "Verify and sign in" });
        await expect(submit).toBeDisabled();
        await input.fill(method === "recover" ? "a".repeat(32) : "111111");
        await submit.click();
        await expect(dialog.getByRole("alert")).toBeVisible();
        await expect(page.locator("html")).not.toHaveAttribute("data-verified", "true");
        await input.fill(method === "recover" ? "b".repeat(32) : "234567");
        await submit.click();
      }
      await expect(page.locator("html")).toHaveAttribute("data-verified", "true");
      expect(calls.at(-1)).toEqual("status");
      expect(calls.filter((call) => call === "send")).toHaveLength(method === "verify" ? 1 : 0);
      expect(requests).toEqual([]);
      expect(unexpected).toEqual([]);
      expect(blocked).toEqual([]);
    });
  }
}
