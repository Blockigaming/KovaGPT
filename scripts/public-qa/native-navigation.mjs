import assert from "node:assert/strict";
import { PUBLIC_WEBSITE_FOOTER } from "../../src/lib/public-website-footer.mjs";

const origin = "http://127.0.0.1:4189";
const header = [
  "/",
  "/about",
  "/features",
  "/use-cases",
  "/business",
  "/pricing",
  "/download",
  "/review",
  "/",
];
const footer = [
  "/",
  ...PUBLIC_WEBSITE_FOOTER.flatMap((group) => group.links.map((link) => link.to)),
];

// Safari can exclude the scrollbar from media queries at a 1024px window.
// Keep the viewport and screenshots at their requested size. Select the layout
// from independent media queries, never from the controls that happened to render.
export function nativeLayoutWidth({ width, layout }) {
  const { clientWidth, desktopHeader, tabletCards } = layout;
  assert.ok(Number.isInteger(width) && Number.isInteger(clientWidth));
  assert.ok(clientWidth > 0 && clientWidth <= width);
  const measured = [width, clientWidth].find((w) => {
    const desktop = w >= 1024;
    const tablet = w >= 768 && w < 1024;
    return desktopHeader === desktop && tabletCards === tablet;
  });
  assert.ok(measured, "Native breakpoints disagree with viewport and client widths");
  return measured;
}

function headerLinks(route, width) {
  // The account-entry discovery link uses an inclusive 1024px breakpoint.
  if (route === "/") return width <= 1024 ? ["/"] : ["/", "/overview"];
  const mobile = width < 1024;
  // The compact header has a persistent launcher and another link in the menu.
  return mobile ? ["/", ...header] : header;
}

export function verifyNavigationLinks(navigation, route, width) {
  assert.ok(width > 0);
  for (const [key, expected] of [
    ["header", headerLinks(route, width)],
    ["footer", footer],
  ]) {
    assert.deepEqual(
      navigation[key].map((item) => item.href),
      expected.map((path) => origin + path),
      route + " " + key,
    );
    for (const item of navigation[key]) {
      assert.equal(item.trusted, true);
      assert.equal(item.intercepted, true);
      assert.equal(item.onTarget, true);
    }
  }
  assert.equal(typeof navigation.compact, "boolean");
  assert.deepEqual(
    navigation.toggles,
    navigation.compact
      ? PUBLIC_WEBSITE_FOOTER.flatMap((group) => [
          [group.label, true],
          [group.label, false],
        ])
      : [],
  );
}

// Observe an actual trusted activation while keeping this local preview on
// its original route. Destination and history are exercised independently.
export async function interceptLink(driver, selector, href) {
  const before = await driver.evaluate((s) => {
    const anchor = document.querySelector(s);
    window.__qaLink = null;
    document.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        window.__qaLink = {
          trusted: event.isTrusted,
          intercepted: event.defaultPrevented,
          onTarget: event.composedPath().includes(anchor),
          href: anchor.href,
        };
      },
      { capture: true, once: true },
    );
    return location.href;
  }, selector);
  await driver.clickLink(selector);
  const result = await driver.evaluate(() => ({ url: location.href, link: window.__qaLink }));
  assert.equal(result.url, before);
  assert.deepEqual(result.link, { trusted: true, intercepted: true, onTarget: true, href });
  return result.link;
}

async function inspectLinks(driver, scope, expected) {
  const paths = await driver.evaluate(
    (query) =>
      Array.from(document.querySelectorAll(query))
        .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility === "visible")
        .map((el, i) => {
          el.dataset.qaNavigation = String(i);
          return el.getAttribute("href");
        }),
    scope,
  );
  assert.deepEqual(paths, expected, scope);
  const items = [];
  try {
    for (const [i, path] of paths.entries()) {
      items.push(await interceptLink(driver, '[data-qa-navigation="' + i + '"]', origin + path));
    }
  } finally {
    await driver.evaluate(() =>
      document
        .querySelectorAll("[data-qa-navigation]")
        .forEach((el) => el.removeAttribute("data-qa-navigation")),
    );
  }
  return items;
}

export async function nativeHeader(driver, route, layoutWidth) {
  assert.ok(layoutWidth > 0);
  const home = route === "/";
  if (home) {
    const discovery = await driver.evaluate(() => {
      const links = document.querySelectorAll(".public-website-header .public-phone-discover");
      return Array.from(links, (link) => ({
        path: link.getAttribute("href"),
        hidden: getComputedStyle(link).display === "none",
      }));
    });
    assert.deepEqual(discovery, [{ path: "/overview", hidden: layoutWidth <= 1024 }]);
  }
  return inspectLinks(
    driver,
    home ? ".public-website-header a:not(.public-home-launch)" : ".kova-public-header a[href]",
    headerLinks(route, layoutWidth),
  );
}

export async function nativeFooter(driver) {
  const result = await inspectLinks(driver, ".kova-public-footer .kova-footer-brand a", ["/"]);
  const compact = await driver.evaluate(
    () =>
      matchMedia(
        "(max-width: 767px), (max-width: 1023px) and (max-height: 500px) and (pointer: coarse)",
      ).matches,
  );
  const toggles = [];
  for (const [index, group] of PUBLIC_WEBSITE_FOOTER.entries()) {
    const root = ".kova-public-footer .kova-footer-nav > div:nth-child(" + (index + 1) + ")";
    const toggle = root + " button.kova-footer-group-toggle";
    const check = async (expanded) => {
      const state = await driver.evaluate((s) => {
        const b = document.querySelector(s);
        const links = document.getElementById(b.getAttribute("aria-controls"));
        return [
          b.textContent.trim(),
          !!b.getClientRects().length,
          b.getAttribute("aria-expanded"),
          !!links.getClientRects().length,
        ];
      }, toggle);
      assert.deepEqual(state, [group.label, compact, String(expanded), !compact || expanded]);
    };
    await check(false);
    if (compact) {
      await driver.clickLink(toggle);
      await check(true);
      toggles.push([group.label, true]);
    }
    result.push(
      ...(await inspectLinks(
        driver,
        root + " ul a",
        group.links.map((link) => link.to),
      )),
    );
    if (compact) {
      await driver.clickLink(toggle);
      await check(false);
      toggles.push([group.label, false]);
    }
  }
  return { footer: result, compact, toggles };
}
