import { chromium, firefox, webkit } from "playwright";
import { readFileSync } from "node:fs";
import { rules, preferences } from "../computer-policy.mjs";
import assert from "node:assert/strict";
const source = readFileSync(new URL("../computer/preload.cjs", import.meta.url), "utf8");
const engines = [chromium, firefox, webkit];
const selected = engines.filter((engine) => !process.argv[2] || engine.name() === process.argv[2]);
assert.ok(selected.length);
for (const engine of selected) {
  const browser = await engine.launch();
  try {
    for (const platform of ["win32", "darwin"])
      for (const width of [390, 768, 1440])
        for (const colorScheme of ["light", "dark"])
          for (const contrast of ["no-preference", "more"]) {
            const page = await browser.newPage({
              viewport: { width, height: 800 },
              colorScheme,
              contrast,
              reducedMotion: contrast === "more" ? "reduce" : "no-preference",
            });
            page.setDefaultTimeout(30000);
            await page.route("https://kovagpt.com/", (route) =>
              route.fulfill({
                contentType: "text/html",
                body: '<!doctype html><html><body><main data-kova-computer-task="Open Calculator"></main><div data-kova-computer-settings></div></body></html>',
              }),
            );
            const setup = ({ labels, prefs, host }) => {
              // Only in the test page, expose the shadow trees to the test driver.
              const attach = Element.prototype.attachShadow;
              Element.prototype.attachShadow = function () {
                return attach.call(this, { mode: "open" });
              };
              window.process = { isMainFrame: true, platform: host };
              window.require = () => ({
                contextBridge: {
                  exposeInMainWorld: (_, register) =>
                    register(async () => (window.signedOut ? null : "test-only-session")),
                },
                ipcRenderer: {
                  on: (_, fn) => (window.step = fn),
                  invoke: async (_, op, data) => {
                    if (op === "load") {
                      if (window.settingsUnavailable) throw Error("Unavailable");
                      return { prefs, rules: labels };
                    }
                    if (op === "save") return data;
                    if (op === "list") return ["Example"];
                    if (op === "select") {
                      window.selected = data;
                      return data === 0
                        ? "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
                        : null;
                    }
                    if (op === "run") {
                      window.calls = (window.calls || 0) + 1;
                      if (window.review) {
                        if (!data.resume) return { resume: "next", summary: "Opened." };
                        return data.resume === "next" && window.selected === 0
                          ? "Continued"
                          : "Failed";
                      }
                      return new Promise((resolve) => {
                        window.finish = resolve;
                        window.step(null, {
                          id: "test",
                          canRemember: true,
                          title: "Open Calculator?",
                        });
                      });
                    }
                    if (op === "reply" && data.allow)
                      window.step(null, {
                        busy: true,
                        title: "Opening Calculator…",
                        icon: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
                      });
                    if (op === "reply")
                      window.finish(
                        data.remember && data.allow
                          ? "Remembered"
                          : data.allow
                            ? "Opened"
                            : "Declined",
                      );
                    if (op === "stop") {
                      window.selected = null;
                      window.stopped = true;
                      window.finish?.("Stopped");
                    }
                  },
                },
              });
            };
            const fixture = {
              labels: rules(platform),
              prefs: preferences(null, platform),
              host: process.platform,
            };
            await page.addInitScript({
              content: "(" + setup.toString() + ")(" + JSON.stringify(fixture) + ");\n" + source,
            });
            await page.goto("https://kovagpt.com/");
            const click = (name) => page.getByRole("button", { name, exact: true }).click();
            const settings = page.locator("[data-kova-computer-settings]");
            const mode = settings.locator("select").first();
            const checkPickers = async () => {
              const aligned = await settings.locator("select").evaluateAll((controls) =>
                controls.map((select) => {
                  const wrapper = select.parentElement;
                  const arrow = getComputedStyle(wrapper, "::after");
                  const field = getComputedStyle(select);
                  const bounds = select.getBoundingClientRect();
                  return (
                    wrapper.classList.contains("picker") &&
                    arrow.pointerEvents === "none" &&
                    parseFloat(arrow.right) >= 14 &&
                    Math.abs(parseFloat(arrow.top) - bounds.height / 2) < 1 &&
                    field.textAlign === "center" &&
                    parseFloat(field.paddingRight) >= 36 &&
                    bounds.right <= innerWidth &&
                    bounds.left >= 0
                  );
                }),
              );
              assert.ok(aligned.length && aligned.every(Boolean));
            };
            await checkPickers();
            await mode.focus();
            await mode.evaluate((el) => {
              el.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
            });
            assert.equal(await mode.inputValue(), "ask");
            await mode.press("ArrowDown");
            assert.equal(await mode.inputValue(), "custom");
            await mode.press("ArrowUp");
            assert.equal(await mode.inputValue(), "ask");
            await mode.press("ArrowDown");
            assert.equal(await mode.inputValue(), "custom");
            await settings.locator("select").nth(1).press("End");
            assert.equal(await settings.locator("select").nth(1).inputValue(), "block");
            for (const scale of [1, 1.25, 2]) {
              assert.ok(
                await page.evaluate((s) => {
                  document.documentElement.style.fontSize = 15 * s + "px";
                  return document.documentElement.scrollWidth <= innerWidth;
                }, scale),
              );
              await checkPickers();
            }
            await click("Save changes");
            await mode.press("End");
            assert.equal(await mode.inputValue(), "always");
            await click("Save changes");
            await click("Reset to ask");
            assert.equal(await mode.inputValue(), "ask");
            await page.evaluate(() => {
              document
                .querySelector("main")
                .addEventListener("kova-computer-result", (e) => (window.result = e.detail));
              document.querySelector("main").shadowRoot.querySelector("button").click();
            });
            assert.equal(await page.evaluate(() => window.calls), undefined);
            await click("Share a window");
            await page.locator("main select").press("Home");
            await page.waitForFunction(() => window.selected === 0);
            await page.getByAltText("Snapshot to share with Kova").waitFor();
            await page.locator("main select").press("End");
            await page.waitForFunction(() => window.selected === -1);
            await click("Continue");
            await page.getByText("Open Calculator?", { exact: true }).waitFor();
            assert.equal(await page.getByRole("button", { name: "Stop", exact: true }).count(), 0);
            await page.getByRole("button", { name: "Always Allow", exact: true }).waitFor();
            const approve = page.getByRole("button", { name: "Allow once", exact: true });
            if (width === 390) {
              await click("Don’t allow");
              await page.waitForFunction(() => window.result === "Declined");
            } else if (width === 768) {
              await page.locator("main").evaluate((el) => el.remove());
              await page.waitForFunction(() => window.stopped);
            } else if (contrast === "more") {
              await click("Always Allow");
              await page.waitForFunction(() => window.result === "Remembered");
            } else {
              await click("Allow once");
              await page.waitForFunction(() => window.result === "Opened");
              const activity = page.locator("main section.activity");
              await activity.getByText("Opening Calculator…", { exact: true }).waitFor();
              assert.equal(await activity.locator("button").count(), 0);
              await activity.locator("img").waitFor();
              assert.ok(await activity.evaluate((el) => el.scrollWidth <= el.clientWidth));
            }
            assert.equal(await page.evaluate(() => window.calls), 1);
            for (const choice of ["Declined", "Opened", "Remembered", "Removed"]) {
              // Exercise consecutive chat turns in the same desktop session.
              await page.evaluate(() => {
                window.result = null;
                window.stopped = false;
                document.querySelector("main")?.remove();
                const host = document.createElement("main");
                host.dataset.kovaComputerTask = "Open Calculator";
                document.body.prepend(host);
              });
              await page.evaluate(() =>
                document
                  .querySelector("main")
                  .addEventListener("kova-computer-result", (e) => (window.result = e.detail)),
              );
              await click("Continue");
              await approve.waitFor();
              if (choice === "Removed") {
                await page.locator("main").evaluate((el) => el.remove());
                await page.waitForFunction(() => window.stopped);
              } else {
                await click(
                  { Declined: "Don’t allow", Opened: "Allow once", Remembered: "Always Allow" }[
                    choice
                  ],
                );
                await page.waitForFunction((value) => window.result === value, choice);
              }
            }
            for (const proceed of [true, false]) {
              await page.evaluate(() => {
                window.review = true;
                window.result = null;
                document.querySelector("main")?.remove();
                const host = document.createElement("main");
                host.dataset.kovaComputerTask = "Open Calculator";
                host.addEventListener("kova-computer-result", (e) => (window.result = e.detail));
                document.body.prepend(host);
              });
              await click("Continue");
              await page.getByText("Share the next window?").waitFor();
              assert.equal(
                await page.getByRole("button", { name: "Continue", exact: true }).count(),
                0,
              );
              if (proceed) {
                await click("Share a window");
                await page.locator("main select").press("Home");
                await page.getByAltText("Snapshot to share with Kova").waitFor();
                await click("Continue");
                await page.waitForFunction(() => window.result === "Continued");
              } else {
                await click("Finish here");
                await page.waitForFunction(() => window.result?.includes("Stopped."));
              }
            }
            const previousCalls = await page.evaluate(() => {
              window.signedOut = true;
              window.result = null;
              window.stopped = false;
              document.querySelector("main")?.remove();
              const host = document.createElement("main");
              host.dataset.kovaComputerTask = "Read this window";
              host.addEventListener("kova-computer-result", (e) => (window.result = e.detail));
              document.body.prepend(host);
              return window.calls;
            });
            await click("Share a window");
            await page.locator("main select").press("Home");
            await page.getByAltText("Snapshot to share with Kova").waitFor();
            await click("Continue");
            await page.waitForFunction(
              () =>
                window.result?.includes("Sign in") && window.stopped && window.selected === null,
            );
            assert.equal(await page.evaluate(() => window.calls), previousCalls);
            // A failed load must be visible inside the shadow tree, not hidden on its host.
            await settings.evaluate((host) => {
              window.settingsUnavailable = true;
              host.replaceWith(host.cloneNode(false));
            });
            const unavailable = settings.locator('section[role="status"]');
            await unavailable.waitFor();
            assert.equal(await unavailable.innerText(), "Computer Use settings are unavailable.");
            console.log(engine.name(), platform, width, colorScheme, contrast, "passed");
            await page.close();
          }
  } finally {
    await browser.close();
  }
}
