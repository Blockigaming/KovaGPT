import { expect, test, type Locator, type Page } from "@playwright/test";
import { MASTER_CONNECTOR_IDS } from "../../src/lib/connector-master-list.mjs";
import { getConnectionColors } from "../../src/lib/connection-colors";
import { driveStatus } from "../helpers/connection-accounts.mjs";
import { fixture, owner } from "./actual-app-fixture";
import { usesSidebarDrawer } from "./current-ui";
import { waitForKovaHydration } from "./hydration";

const ids = MASTER_CONNECTOR_IDS;
type Theme = "light" | "dark";

async function openConnections(
  page: Page,
  theme: Theme,
  tier: "free" | "plus" | "pro",
  id?: string,
) {
  await fixture(page, theme, true, false, tier, { preserveStorageOnReload: true });
  // Verify both an already-open sidebar and a saved, collapsed desktop preference.
  await page.addInitScript(
    (state) => localStorage.setItem("kova-sidebar-open", state),
    theme === "dark" ? "0" : "1",
  );
  await page.route("**/api/google/status", (route) => route.fulfill({ json: driveStatus }));
  await page.route("**/api/integrations/accounts**", (route) =>
    route.fulfill({
      json: {
        configuredProviders: [{ id: "oura" }],
        accounts: [
          {
            id: "health-account",
            provider_id: "oura",
            account_label: "Health account",
            status: "connected",
            granted_scopes: [],
            token_expires_at: null,
          },
        ],
      },
    }),
  );
  const unexpected: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      /^\/api\/(chat\/?$|google\/(auth|select|disconnect)|github\/auth|integrations\/(authorize|oauth\/(start|disconnect)))/.test(
        path,
      )
    ) {
      unexpected.push(path);
    }
  });
  await page.goto(id ? "/apps?plugin=" + id : "/apps", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
    .toBe(theme === "dark");
  return unexpected;
}

async function checkDetails(page: Page, id: string) {
  const detail = page.locator('article[data-ui-reference="kova.connections.details"]');
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/apps" &&
      url.searchParams.get("plugin") === id &&
      !url.searchParams.has("panel"),
  );
  await expect(detail).toHaveAttribute("data-panel", "details");
  const heading = detail.locator("h1");
  await expect(heading).toBeVisible();
  await expect(detail.locator(".kova-connection-back")).toHaveText("Connections");
  const label = (await heading.innerText()).trim();
  const logo = detail.locator(`.kova-connection-hero [data-logo="${id}"]`);
  await expect(logo).toBeVisible();
  await expect
    .poll(() =>
      logo.evaluate((el) => {
        const image = el.querySelector("img");
        return !!image && image.complete && image.naturalWidth > 0;
      }),
    )
    .toBe(true);
  const cards = detail.locator(".kova-example-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.locator(".kova-example-name")).toHaveText([label, label, label]);
  await expect(detail.getByRole("button", { name: "Try in chat", exact: true })).toBeEnabled();
  await expect(detail.getByRole("button", { name: "Settings", exact: true })).toBeEnabled();
  const prompts = await cards.locator(".kova-connection-prompt").allTextContents();
  expect(new Set(prompts).size).toBe(3);
  for (const text of prompts) expect(text.trim().length).toBeGreaterThan(10);
  await expect
    .poll(() =>
      cards.evaluateAll((nodes) =>
        nodes.every((el) => {
          const box = el.getBoundingClientRect();
          return (
            box.left >= -1 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1
          );
        }),
      ),
    )
    .toBe(true);
  return { detail, label, prompts, cards };
}

async function checkAccountBubbles(page: Page, hasTouch: boolean) {
  const panel = page.getByRole("region", { name: "Google connection status" });
  const hover = await page.evaluate(() => matchMedia("(hover:hover) and (pointer:fine)").matches);
  if (!hasTouch) expect(hover).toBe(true);
  const forced = await page.evaluate(() => matchMedia("(forced-colors:active)").matches);
  for (const name of [
    "Check read access for second@example.test",
    "Permissions for second@example.test",
    "Use second@example.test for new requests",
    "Reconnect second@example.test",
    "Disconnect second@example.test",
    "Connect another account",
    "Refresh status",
  ]) {
    const button = panel.getByRole("button", { name, exact: true });
    await expect(button).toBeEnabled();
    await expect(button).toBeVisible();
    await button.scrollIntoViewIfNeeded();
    await button.focus();
    await expect(button).toBeFocused();
    const radius = await button.evaluate((el) =>
      parseFloat(getComputedStyle(el).borderTopLeftRadius),
    );
    expect(radius, name).toBeGreaterThanOrEqual(16);
    if (!hover || hasTouch) continue;
    await page.mouse.move(1, 1);
    await button.evaluate((el) => (el as HTMLElement).blur());
    const fill = () =>
      button.evaluate(async (el) => {
        const css = getComputedStyle(el);
        await Promise.allSettled(
          el
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        );
        return css.backgroundColor;
      });
    const idle = await fill();
    await button.hover();
    await expect.poll(() => button.evaluate((el) => el.matches(":hover"))).toBe(true);
    if (!forced) await expect.poll(fill, { message: name }).not.toBe(idle);
  }
}

async function checkDraft(
  page: Page,
  id: string,
  label: string,
  prompt: string,
  trigger: Locator,
  theme: Theme,
  tier: "free" | "plus" | "pro",
) {
  // The fixture grants only Drive read access. Docs shares that grant on paid plans.
  const active = id === "google-drive" || (id === "google-docs" && tier !== "free");
  await expect(page.locator(".kova-example-note")).toHaveCount(active ? 0 : 1);
  await trigger.click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await waitForKovaHydration(page);
  const composer = page
    .locator(".spec400-composer")
    .filter({ has: page.locator(`[data-connection-chip="${id}"]`) });
  const chip = composer.getByRole("button", {
    name: "Remove " + label + " connection",
    exact: true,
  });
  const input = composer.locator("textarea.spec400-composer-input");
  await expect(input).toHaveValue(prompt);
  await expect(input).toBeEditable();
  await expect(chip).toBeVisible();
  await expect(chip).toContainText(label);
  await expect(chip.locator("img")).toBeVisible();
  await expect(composer).toHaveAttribute("data-connection-model", "kova-argon-4.6");
  await expect(composer).toHaveAttribute("data-connection-mode", "instant");
  if (tier === "free") {
    await expect(composer.locator(".kova-connection-draft-note")).toContainText(
      /Argon 4\.6\s+Lite/,
    );
  } else {
    await expect(composer.getByTestId("model-selector-trigger")).toHaveAccessibleName(
      /Argon 4\.6\s+Lite/,
    );
  }
  const send = page.getByTestId("send-button");
  if (active) {
    await expect(send).toBeEnabled();
    await expect(chip).toHaveAttribute("data-preview-only", "false");
  } else {
    await expect(chip).toHaveAttribute("data-preview-only", "true");
    await expect(chip).toContainText("Preview");
    await expect(send).toBeDisabled();
  }
  if (!(await page.evaluate(() => matchMedia("(forced-colors:active)").matches))) {
    const colors = getConnectionColors(id);
    const accent = theme === "light" ? colors.accentLight : colors.accentDark;
    const rgb = accent
      .slice(1)
      .match(/../g)!
      .map((hex) => parseInt(hex, 16));
    await expect(chip).toHaveCSS("color", "rgb(" + rgb.join(", ") + ")");
  }
  await expect
    .poll(() =>
      input.evaluate((field) => {
        const chip = field.parentElement!.querySelector<HTMLElement>("[data-connection-chip]")!;
        const indent = parseFloat(getComputedStyle(field).textIndent);
        if (getComputedStyle(chip.parentElement!).position === "static") {
          return (
            indent === 0 && chip.getBoundingClientRect().bottom <= field.getBoundingClientRect().top
          );
        }
        return indent >= chip.offsetWidth;
      }),
    )
    .toBe(true);
  await input.fill(prompt + " Keep it concise.");
  if (!active && theme === "light") {
    await composer.getByRole("button", { name: "Remove preview", exact: true }).click();
  } else {
    await chip.focus();
    await chip.press("Enter");
  }
  await expect(chip).toHaveCount(0);
  await expect(send).toBeEnabled();
  await expect(page.locator("textarea.spec400-composer-input")).toHaveValue(
    prompt + " Keep it concise.",
  );
}

for (const theme of ["light", "dark"] as const) {
  test("Connection controls, settings and active draft in " + theme, async ({ page }, info) => {
    const id = "google-drive";
    const tier = theme === "light" ? "plus" : "pro";
    const unexpected = await openConnections(page, theme, tier, id);
    const { detail, label, cards, prompts } = await checkDetails(page, id);
    const desktop = !(await usesSidebarDrawer(page));
    const shell = page.locator(".kova-app-shell:not(.kova-startup-shell)");
    await expect(shell).toHaveAttribute("data-sidebar-ready", "true");
    const content = shell.locator(".kova-app-content");
    await expect(content).toHaveAttribute(
      "data-sidebar",
      desktop && theme === "light" ? "open" : "closed",
    );
    await detail.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get("panel") === "settings");
    await expect(content).toHaveAttribute("data-sidebar", desktop ? "open" : "closed");
    if (desktop) {
      await expect(page.locator("#kova-primary-navigation")).toBeVisible();
    }
    await checkAccountBubbles(page, Boolean(info.project.use.hasTouch));
    await detail.getByRole("button", { name: "View details", exact: true }).click();
    await expect(cards).toHaveCount(3);
    const trigger = theme === "light" ? detail.locator(".kova-connection-try") : cards.nth(1);
    await checkDraft(page, id, label, prompts[theme === "light" ? 0 : 1], trigger, theme, tier);
    expect(unexpected).toEqual([]);
  });

  test("Connection controls open a paid Docs draft through Drive in " + theme, async ({ page }) => {
    const id = "google-docs";
    const tier = theme === "light" ? "plus" : "pro";
    const unexpected = await openConnections(page, theme, tier, id);
    const { detail, label, prompts } = await checkDetails(page, id);
    await detail.getByRole("button", { name: "Settings", exact: true }).click();
    const panel = detail.getByRole("region", { name: "Google connection status" });
    await expect(panel).toContainText("Google Docs shares Drive permissions");
    await expect(panel.getByRole("button", { name: /Check read access for/ })).toHaveCount(2);
    const trigger = panel.getByRole("button", { name: "Use in chat", exact: true });
    await expect(trigger).toBeEnabled();
    await checkDraft(page, id, label, prompts[0], trigger, theme, tier);
    expect(unexpected).toEqual([]);
  });

  // Distribute every provider's draft among the profiles for each browser.
  test("Connection controls open editable Free drafts in " + theme, async ({ page }, info) => {
    const { connectionIndex, connectionTotal } = info.project.metadata;
    const assigned = ids.filter((_, index) => index % connectionTotal === connectionIndex);
    if (!assigned.length) assigned.push("google-docs");
    const unexpected = await openConnections(page, theme, "free", assigned[0]);
    for (const [index, id] of assigned.entries()) {
      if (index) await page.goto("/apps?plugin=" + id);
      const { detail, label, prompts, cards } = await checkDetails(page, id);
      if (id === "google-drive" || id === "google-docs" || id === "oura")
        await expect(
          detail.locator('.kova-connection-hero [data-state="connected"]'),
        ).toBeVisible();
      if (id === "google-docs" || id === "gmail") {
        await detail.getByRole("button", { name: "Settings", exact: true }).click();
        await expect(detail.getByText(label + " requires Kova Plus or Pro.")).toBeVisible();
        const panel = detail.getByRole("region", { name: "Google connection status" });
        await expect(panel.getByRole("button", { name: "Connect another account" })).toBeDisabled();
        await expect(
          panel.getByRole("button", { name: "Reconnect second@example.test" }),
        ).toBeDisabled();
        await expect(
          panel.getByRole("button", { name: /Check read access for|Use in chat/ }),
        ).toHaveCount(0);
        await detail.getByRole("button", { name: "View details", exact: true }).click();
        await expect(detail).toHaveAttribute("data-panel", "details");
      }
      const trigger = theme === "light" ? cards.nth(2) : detail.locator(".kova-connection-try");
      await checkDraft(page, id, label, prompts[theme === "light" ? 2 : 0], trigger, theme, "free");
    }
    expect(unexpected).toEqual([]);
  });

  test(
    "Connection catalog preserves a previous draft across a Health preview reload in " + theme,
    async ({ page }) => {
      const unexpected = await openConnections(page, theme, "plus", "oura");
      const { detail, prompts } = await checkDetails(page, "oura");
      await expect(detail.locator('.kova-connection-hero [data-state="connected"]')).toBeVisible();
      const key = `kova-draft-v2:user:${owner}:__new__`;
      const previous = "My unfinished draft";
      await page.evaluate(({ key, previous }) => localStorage.setItem(key, previous), {
        key,
        previous,
      });
      await detail.getByRole("button", { name: "Try in chat", exact: true }).click();
      await expect(page).toHaveURL((url) => url.pathname === "/");
      await waitForKovaHydration(page);
      const input = page.locator("textarea.spec400-composer-input");
      await expect(input).toHaveValue(prompts[0]);
      await expect(page.locator('[data-connection-chip="oura"]')).toHaveAttribute(
        "data-preview-only",
        "true",
      );
      await expect(page.getByTestId("send-button")).toBeDisabled();
      await input.fill(prompts[0] + " Keep it concise.");
      await expect(page.getByTestId("send-button")).toBeDisabled();
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      await expect(input).toHaveValue(previous);
      await expect(page.locator("[data-connection-chip]")).toHaveCount(0);
      expect(unexpected).toEqual([]);
    },
  );

  test(
    "Connection catalog shows unique examples and settings for every listing in " + theme,
    async ({ page }) => {
      test.setTimeout(240_000);
      const unexpected = await openConnections(page, theme, "plus");
      expect(ids).toHaveLength(37);
      expect(new Set(ids).size).toBe(37);
      expect(ids).not.toContain("salesforce");
      await expect(page.locator("[data-plugin-id]")).toHaveCount(ids.length);
      await expect(page.locator('[data-plugin-id="salesforce"]')).toHaveCount(0);
      const backgrounds = new Set<string>();
      const examples = new Set<string>();
      for (const id of ids) {
        await test.step(id, async () => {
          const link = page.locator(`[data-plugin-id="${id}"] h3 a`);
          const name = await link.innerText();
          await link.click();
          const { detail, label, prompts } = await checkDetails(page, id);
          expect(label).toBe(name);
          const image = await detail
            .locator(".kova-connection-examples")
            .evaluate((el) => getComputedStyle(el).backgroundImage);
          expect(image).toContain("gradient(");
          backgrounds.add(image);
          prompts.forEach((text) => examples.add(text));
          if (id === "google-docs") {
            await expect(
              detail.locator('.kova-connection-hero [data-state="connected"]'),
            ).toBeVisible();
            await expect(detail.locator(".kova-connection-hero")).not.toContainText("Coming soon");
            await expect(detail.getByRole("button", { name: "Connect", exact: true })).toHaveCount(
              0,
            );
          }
          await detail.getByRole("button", { name: "Settings", exact: true }).click();
          await expect(page).toHaveURL(
            (url) =>
              url.searchParams.get("panel") === "settings" && url.searchParams.get("plugin") === id,
          );
          await expect(detail.locator("h1")).toHaveText(label);
          await expect(detail.getByText("Developer", { exact: true })).toBeVisible();
          await expect(detail.locator(".kova-connection-back")).toHaveText("Connection settings");
          await expect(detail.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
          for (const link of ["View privacy policy", "View terms"])
            await expect(detail.getByRole("link", { name: link, exact: true })).toHaveAttribute(
              "href",
              /^https:\/\//,
            );
          await detail.getByRole("button", { name: "View details", exact: true }).click();
          await detail.getByRole("button", { name: "Back to Connections", exact: true }).click();
          await expect(page).toHaveURL(
            (url) =>
              url.pathname === "/apps" &&
              !url.searchParams.has("plugin") &&
              !url.searchParams.has("panel"),
          );
          await expect(link).toBeFocused();
        });
      }
      expect(backgrounds.size).toBe(ids.length);
      expect(examples.size).toBe(ids.length * 3);
      await page.goto("/apps?plugin=salesforce&panel=settings", { waitUntil: "domcontentloaded" });
      await waitForKovaHydration(page);
      await expect(page.locator('[data-ui-reference="kova.connections.directory"]')).toBeVisible();
      await expect(page.locator("[data-plugin-id]")).toHaveCount(ids.length);
      await expect(page.locator('[data-plugin-id="salesforce"]')).toHaveCount(0);
      await expect(page.locator('[data-ui-reference="kova.connections.details"]')).toHaveCount(0);
      expect(unexpected).toEqual([]);
    },
  );
}
