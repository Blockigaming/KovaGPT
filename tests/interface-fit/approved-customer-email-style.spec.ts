import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { styleApprovedHostedEmail } from "../../src/lib/kova-approved-customer-email-style.mjs";
import { renderTeamInvitation } from "../../src/lib/team-invitation-policy.mjs";
import { renderKovaAccountEmail } from "../../src/lib/kova-account-email.server.mjs";

const hosted = JSON.parse(
  await readFile(new URL("../fixtures/approved-hosted-email-input.json", import.meta.url), "utf8"),
) as Array<{ slug: string; html: string }>;
const designs = [
  ...hosted.map(({ slug, html }) => ({ id: slug, html: styleApprovedHostedEmail(slug, html) })),
  ...(["standard", "premium"] as const).map((seat) => ({
    id: seat,
    html: renderTeamInvitation({
      teamName: "Example team",
      email: "member@example.invalid",
      seat,
    }).html,
  })),
  ...(["account_deletion_scheduled", "account_recovered", "account_deleted"] as const).map(
    (event) => ({
      id: event,
      html: renderKovaAccountEmail({
        event,
        publicOrigin: "https://kovagpt.com",
        occurredAt: "2026-10-20T12:34:56.000Z",
        deletionScheduledFor:
          event === "account_deletion_scheduled" ? "2026-11-19T12:34:56.000Z" : undefined,
      }).html,
    }),
  ),
];
for (const theme of ["light", "dark"] as const) {
  test(`approved customer email typography, actions and cards in ${theme}`, async ({
    page,
  }, testInfo) => {
    // Only local renderings, never retrieve a live image or open an action link.
    await page.route("**/*", (route) => route.abort());
    for (const design of designs) {
      await page.setContent(design.html, { waitUntil: "domcontentloaded" });
      for (const contrast of ["no-preference", "more"] as const) {
        await page.emulateMedia({ colorScheme: theme, contrast });
        for (const zoom of [1, 1.25, 1.5]) {
          const result = await page.evaluate((zoom) => {
            document.documentElement.style.zoom = String(zoom);
            const heading = getComputedStyle(document.querySelector("h1")!);
            const brand = [...document.querySelectorAll("td,div,p")].filter(
              (node) =>
                !node.children.length &&
                /^KovaGPT(?:\s*(?:· Account security|© 2026))?$/.test(
                  node.textContent?.trim() ?? "",
                ),
            );
            const buttons = [...document.querySelectorAll("a")].filter(
              (node) => node.style.padding,
            );
            const cards = [
              ...document.querySelectorAll('td[bgcolor="#ededed"],td.kova-detail,a img'),
            ];
            return {
              layout: zoom !== 1 || document.documentElement.scrollWidth <= window.innerWidth + 1,
              heading:
                heading.fontFamily.includes("system-ui") &&
                heading.fontSize === "28px" &&
                heading.fontWeight === "400" &&
                heading.lineHeight === "36px",
              brand:
                brand.length > 0 &&
                brand.every((node) => {
                  const style = getComputedStyle(node);
                  return style.fontFamily.includes("system-ui") && style.fontWeight === "400";
                }),
              buttons: buttons.every(
                (node) => getComputedStyle(node).borderTopLeftRadius === "999px",
              ),
              cards: cards.every((node) => getComputedStyle(node).borderTopLeftRadius === "16px"),
            };
          }, zoom);
          expect(result, `${design.id}, ${theme}, ${contrast}, zoom ${zoom}`).toEqual({
            layout: true,
            heading: true,
            brand: true,
            buttons: true,
            cards: true,
          });
        }
      }
      await page.evaluate(() => {
        document.documentElement.style.zoom = "";
      });
      await page.emulateMedia({ colorScheme: theme, contrast: "no-preference" });
      await testInfo.attach(`email-${design.id}-${theme}-${testInfo.project.name}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
  });
}
