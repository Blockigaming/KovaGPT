import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  for (const theme of ["light", "dark"]) {
    test(`offline review navigation ${width}px ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/?surface=public-overview&review=1");
      await page.evaluate(
        (value) => document.documentElement.classList.toggle("dark", value === "dark"),
        theme,
      );
      const hero = page.locator(".overview-hero-heading h1");
      await expect(hero).toHaveCSS("font-weight", "400");
      await expect(page.locator(".overview-hero-heading")).toBeVisible();
      await expect(hero).toHaveCSS("font-family", /Kova DM Sans/);
      await expect(page.locator(".overview-hero-heading .public-action").first()).toHaveCSS(
        "font-family",
        /Kova DM Sans/,
      );
      // Overview is a separate page, not the About navigation destination.
      const aboutHeader = page.locator('.kova-public-desktop-links a[href="/about"]');
      await expect(aboutHeader).toHaveCount(1);
      await expect(aboutHeader).not.toHaveAttribute("aria-current", "page");
      const headingColor = await hero.evaluate((el) => getComputedStyle(el).color);
      await expect(page.locator(".overview-hero-heading .public-action").first()).toHaveCSS(
        "background-color",
        headingColor,
      );
      const projects = page.getByRole("link", { name: "Explore privacy controls" });
      await projects.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("You selected /consumer-privacy");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(projects).toBeFocused();
      if (width < 1024) {
        const menu = page.locator('button[aria-controls="public-mobile-navigation"]');
        const mobileNavigation = page.locator("#public-mobile-navigation");
        await menu.click();
        await mobileNavigation.getByRole("link", { name: "About", exact: true }).click();
        await expect(menu).toHaveAttribute("aria-expanded", "false");
        await expect(page.locator("#main-content")).toBeFocused();
        await expect(
          page.getByRole("heading", { name: "About", exact: true, level: 1 }),
        ).toBeVisible();
        await menu.click();
        await mobileNavigation.getByRole("link", { name: "Pricing", exact: true }).click();
        await expect(menu).toHaveAttribute("aria-expanded", "false");
      } else {
        await page
          .locator(".public-plan-band")
          .getByRole("link", { name: "Explore plans" })
          .click();
      }
      await expect(page.getByRole("region", { name: "Plan comparison" })).toBeVisible();
      await expect(page.locator("#main-content")).toBeFocused();
      await expect(page.locator('a[href="/pricing"]').first()).toHaveAttribute(
        "aria-current",
        "page",
      );
      if (width < 1024) {
        const menu = page.locator('button[aria-controls="public-mobile-navigation"]');
        const mobileNavigation = page.locator("#public-mobile-navigation");
        await menu.click();
        await mobileNavigation.getByRole("link", { name: "Pricing", exact: true }).click();
        await expect(menu).toHaveAttribute("aria-expanded", "false");
        await expect(page.locator("#main-content")).toBeFocused();
        await menu.click();
        const about = mobileNavigation.getByRole("link", { name: "About", exact: true });
        await about.focus();
        await expect(about).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(menu).toHaveAttribute("aria-expanded", "false");
      } else {
        const overview = page
          .getByRole("navigation", { name: "Public navigation", exact: true })
          .getByRole("link", { name: "About", exact: true });
        await overview.focus();
        await expect(overview).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(
        page.getByRole("heading", { name: "About", exact: true, level: 1 }),
      ).toBeVisible();
      await expect(page.locator('.kova-public-header a[href="/about"]').first()).toHaveAttribute(
        "aria-current",
        "page",
      );
      await page.getByRole("link", { name: "Products", exact: true }).click();
      await expect(hero).toBeVisible();
      await expect(aboutHeader).not.toHaveAttribute("aria-current", "page");
      const openKova = page
        .locator(".overview-hero-heading")
        .getByRole("link", { name: "Open KovaGPT" });
      await openKova.focus();
      await expect(openKova).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(dialog).toContainText(
        "This download includes About, the product overview, and the pricing comparison only",
      );
      await dialog.getByRole("button", { name: "Return to preview" }).click();
      await expect(dialog).not.toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
    });
  }
}

for (const width of [320, 390, 768, 1440]) {
  for (const theme of ["light", "dark"]) {
    test(`overview and comparison ${width}px ${theme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/?surface=public-overview");
      await page.evaluate(
        (theme) => document.documentElement.classList.toggle("dark", theme === "dark"),
        theme,
      );
      const hero = page.getByRole("heading", { level: 1 });
      await expect(hero).toHaveText("One AI workspace. Endless possibilities.");
      await expect(hero).toHaveCSS("font-weight", "400");
      await expect(page.locator(".overview-hero-heading")).toBeVisible();
      await expect(hero).toHaveCSS("font-family", /Kova DM Sans/);
      await expect(page.locator(".overview-hero-heading .public-action").first()).toHaveCSS(
        "font-family",
        /Kova DM Sans/,
      );
      await page.locator(".overview-example-disclosure > summary").click();
      const artwork = page.locator(".overview-artwork img");
      await expect(artwork).toHaveCount(8);
      for (const image of await artwork.all()) {
        await expect
          .poll(() =>
            image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0),
          )
          .toBe(true);
      }
      const choices = page.getByRole("group", { name: "Choose an example" });
      const answer = page.locator("#workflow-example-content");
      for (const [label, heading] of [
        ["Learn", "Make an idea click."],
        ["Plan", "Make a plan you can use."],
        ["Write", "Give your idea a voice."],
      ]) {
        await choices.getByRole("button", { name: label, exact: true }).focus();
        await page.keyboard.press("Enter");
        await expect(answer.getByRole("heading", { name: heading })).toBeVisible();
        await expect(choices.locator('[aria-pressed="true"]')).toHaveText(label);
      }
      if (width < 1024) {
        const menu = page.locator('button[aria-controls="public-mobile-navigation"]');
        await menu.click();
        await expect(menu).toHaveAttribute("aria-expanded", "true");
        await expect(menu).toHaveAccessibleName("Close navigation");
        await page.keyboard.press("Escape");
        await expect(menu).toBeFocused();
        await expect(menu).toHaveAttribute("aria-expanded", "false");
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath("overview.png"), fullPage: true });
      await page.goto("/?surface=public-comparison");
      await page.evaluate(
        (theme) => document.documentElement.classList.toggle("dark", theme === "dark"),
        theme,
      );
      const region = page.getByRole("region", { name: "Plan comparison" });
      if (width < 768) {
        await expect(region.getByRole("heading", { level: 3 })).toHaveText([
          "Chat modes",
          "Usage",
          "Basic chat",
          "Advanced chat",
          "Images and files",
          "Cloud storage",
          "Cloud Browser (coming soon)",
        ]);
        const usage = region
          .locator("section")
          .filter({ has: page.getByRole("heading", { name: "Usage", exact: true }) });
        await expect(usage.locator("dt")).toHaveText(["Free", "Plus", "Pro"]);
        await expect(usage.locator("dd")).toHaveText([
          "Very limited",
          "Expanded dynamic usage",
          "Highest dynamic usage",
        ]);
        const basic = region
          .locator("section")
          .filter({ has: page.getByRole("heading", { name: "Basic chat", exact: true }) });
        await expect(basic.locator("dd")).toHaveText(["Limited", "Expanded", "Highest allowance"]);
        await page.screenshot({ path: info.outputPath("comparison.png"), fullPage: true });
      } else {
        await expect(region.getByRole("columnheader")).toHaveText([
          "Included",
          "Free",
          "Plus",
          "Pro",
        ]);
        await expect(region.getByRole("rowheader")).toHaveText([
          "Chat modes",
          "Usage",
          "Basic chat",
          "Advanced chat",
          "Images and files",
          "Cloud storage",
          "Cloud Browser (coming soon)",
        ]);
        await expect(
          region
            .getByRole("row")
            .filter({ has: page.getByRole("rowheader", { name: "Usage", exact: true }) })
            .getByRole("cell"),
        ).toHaveText(["Very limited", "Expanded dynamic usage", "Highest dynamic usage"]);
        await expect(
          region
            .getByRole("row")
            .filter({ has: page.getByRole("rowheader", { name: "Basic chat", exact: true }) })
            .getByRole("cell"),
        ).toHaveText(["Limited", "Expanded", "Highest allowance"]);
        const included = region.getByRole("columnheader", { name: "Included", exact: true });
        await expect
          .poll(async () => {
            const [regionBox, includedBox] = await Promise.all([
              region.boundingBox(),
              included.boundingBox(),
            ]);
            if (!regionBox || !includedBox) return false;
            return (
              includedBox.x >= regionBox.x &&
              includedBox.x + includedBox.width <= regionBox.x + regionBox.width
            );
          })
          .toBe(true);
        expect(await region.evaluate((el) => el.scrollLeft)).toBe(0);
        await page.screenshot({ path: info.outputPath("comparison.png"), fullPage: true });

        await region.focus();
        await expect(region).toBeFocused();
        if (width < 672) {
          await page.keyboard.press("ArrowRight");
          await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
          await page.screenshot({
            path: info.outputPath("comparison-scrolled.png"),
            fullPage: true,
          });
        }
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  }
}

for (const width of [320, 390, 768, 1440]) {
  for (const theme of ["light", "dark"]) {
    test("About editorial layout " + width + " " + theme, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/?surface=public-about");
      await page.evaluate(
        (value) => document.documentElement.classList.toggle("dark", value === "dark"),
        theme,
      );
      const main = page.locator("main.public-about");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText("About");
      await expect(main.getByRole("heading", { level: 1 })).toHaveCSS(
        "font-family",
        /Kova DM Sans/,
      );
      await expect(main.getByRole("heading", { name: "Safety by design" })).toBeVisible();
      await expect(main.getByRole("heading", { name: "Privacy and user control" })).toBeVisible();
      await expect(main.locator(".about-intro .about-kicker")).toHaveText("Our Company");
      await expect(main.locator(".about-publication")).toHaveCount(3);
      const cards = main.locator(".about-principle-grid article, .about-publication");
      await expect(cards).toHaveCount(5);
      for (const card of await cards.all()) {
        await expect(card).toHaveCSS("border-top-width", "0px");
        await expect(card).toHaveCSS("border-radius", width < 768 ? "18px" : "20px");
        await expect(card).toHaveCSS("box-shadow", "none");
      }
      const colors = await cards.evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).backgroundColor),
      );
      expect(new Set(colors).size).toBe(1);
      expect(colors[0]).not.toBe("rgba(0, 0, 0, 0)");
      const images = main.locator("img");
      await expect(images).toHaveCount(3);
      const sources = await images.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("src")),
      );
      expect(new Set(sources).size).toBe(3);
      for (const image of await images.all()) {
        await image.scrollIntoViewIfNeeded();
        await expect
          .poll(() =>
            image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0),
          )
          .toBe(true);
      }
      if (width >= 768) {
        for (const section of [".about-vision", ".about-structure"]) {
          const art = (await main.locator(section + " img").boundingBox())!;
          const copy = (await main.locator(section + " .about-editorial-copy").boundingBox())!;
          expect(Math.abs(art.width - copy.width)).toBeLessThan(2);
          expect(art.x + art.width <= copy.x + 1 || copy.x + copy.width <= art.x + 1).toBe(true);
        }
      }
      await expect(main.locator("a")).toHaveCount(16);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width + 1,
      );
      await page.screenshot({ path: info.outputPath("about.png"), fullPage: true });
    });
  }
}
