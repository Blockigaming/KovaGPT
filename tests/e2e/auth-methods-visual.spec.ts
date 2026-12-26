import { expect, test } from "@playwright/test";
import { waitForKovaHydration } from "./hydration";

for (const theme of ["light", "dark"] as const) {
  test(`email code rejection and safe return to password (${theme})`, async ({ page }, info) => {
    const requests: { path: string; body: Record<string, unknown> }[] = [];
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((mode) => localStorage.setItem("kova-theme-mode", mode), theme);
    await page.route("**/auth/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/v1/settings")
        return route.fulfill({ json: { external: { email: true }, passkeys_enabled: false } });
      if (route.request().method() !== "POST") return route.abort("blockedbyclient");
      if (path !== "/auth/v1/otp" && path !== "/auth/v1/verify")
        return route.abort("blockedbyclient");
      requests.push({ path, body: route.request().postDataJSON() });
      if (path === "/auth/v1/otp") return route.fulfill({ json: {} });
      return route.fulfill({
        status: 403,
        json: { code: "otp_expired", msg: "Synthetic expired code" },
      });
    });
    await page.goto("/auth?email=review%40example.invalid&mode=sign-in");
    await waitForKovaHydration(page);
    await page.getByRole("button", { name: "Email me a code or link", exact: true }).click();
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
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`phone sign-in rejects invalid and expired OTPs (${theme})`, async ({ page }, info) => {
    const requests: { path: string; body: Record<string, unknown> }[] = [];
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((mode) => localStorage.setItem("kova-theme-mode", mode), theme);
    await page.route("**/auth/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/v1/settings")
        return route.fulfill({
          json: { external: { email: true, phone: true }, passkeys_enabled: false },
        });
      if (
        route.request().method() !== "POST" ||
        !["/auth/v1/otp", "/auth/v1/verify"].includes(path)
      )
        return route.abort("blockedbyclient");
      requests.push({ path, body: route.request().postDataJSON() });
      if (path === "/auth/v1/otp") return route.fulfill({ json: {} });
      return route.fulfill({
        status: 403,
        json: { code: "otp_expired", msg: "Synthetic expired code" },
      });
    });
    await page.goto("/auth");
    await waitForKovaHydration(page);
    const dialog = page.getByRole("dialog", { name: "Log in to Kova", exact: true });
    await dialog.getByRole("button", { name: "Continue with phone", exact: true }).click();
    const phone = page.getByLabel("Phone number", { exact: true });
    const send = page.getByRole("button", { name: "Text me a code", exact: true });
    await expect(send).toBeDisabled();
    await phone.fill("+1 555 010 1234");
    await send.click();
    const code = page.getByLabel("SMS verification code", { exact: true });
    const verify = page.getByRole("button", { name: "Verify and sign in", exact: true });
    await expect(code).toBeVisible();
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expect(verify).toBeDisabled();
    await code.fill("123456");
    await verify.click();
    await expect(page.getByRole("alert")).toContainText("That code could not be verified");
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
    await expect(page.getByLabel("Email address", { exact: true })).toBeVisible();
    await expect(code).toHaveCount(0);
  });
}
