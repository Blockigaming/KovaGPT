"""Exercise the built candidate in desktop Safari on a GitHub-hosted Mac."""

import os
from contextlib import contextmanager
from urllib.request import urlopen
from urllib.error import URLError
import subprocess
import time

from selenium import webdriver
from selenium.common.exceptions import SessionNotCreatedException, StaleElementReferenceException, TimeoutException
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.support.ui import WebDriverWait

ORIGIN = "http://127.0.0.1:4197"
CLEAR = "rgba(0, 0, 0, 0)"


@contextmanager
def start_safari():
    # Let the system driver own the automation window, as in native-shards.
    # Never replay the hover suite or retry a failure after session creation.
    for attempt in range(3):
        if attempt and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted":
            subprocess.run(["/usr/bin/killall", "Safari"], check=False, timeout=15)
            time.sleep(2)
        endpoint = "http://127.0.0.1:4445"
        with subprocess.Popen(["/usr/bin/safaridriver", "--diagnose", "-p", "4445"]) as driver:
            try:
                for _ in range(60):
                    if driver.poll() is not None:
                        raise RuntimeError("System SafariDriver exited during startup")
                    try:
                        with urlopen(endpoint + "/status", timeout=2) as response:
                            if response.status == 200:
                                break
                    except (URLError, TimeoutError):
                        pass
                    time.sleep(0.5)
                else:
                    raise TimeoutError("System SafariDriver did not become ready")
                options = webdriver.SafariOptions()
                options.set_capability("platformName", "mac")
                try:
                    browser = webdriver.Remote(command_executor=endpoint, options=options)
                except SessionNotCreatedException as exc:
                    if attempt == 2 or "timed out while connecting to a Safari instance" not in str(exc):
                        raise
                    print(f"Safari session startup failed: {exc}", flush=True)
                    continue
                try:
                    yield browser
                finally:
                    browser.quit()
                return
            finally:
                if driver.poll() is None:
                    driver.terminate()
                    try:
                        driver.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        driver.kill()


with start_safari() as browser:
    print("Safari", browser.capabilities["browserVersion"], flush=True)
    browser.maximize_window()
    wait = WebDriverWait(browser, 30, ignored_exceptions=(StaleElementReferenceException,))
    js = browser.execute_script
    browser.get(ORIGIN + "/__safari_setup")

    def hover(element):
        js("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", element)
        ActionChains(browser).move_to_element(element).perform()
        wait.until(lambda _: js("return arguments[0].matches(':hover')", element))

    def find(selector):
        return wait.until(lambda _: js("""
          return Array.from(document.querySelectorAll(arguments[0])).find(node =>
            !node.closest('[inert], [aria-hidden="true"]') && node.getClientRects().length);
        """, selector))

    def visible_group(selector, expected):
        # The pending shell also mounts PublicHeader, inside an inert subtree.
        def ready(_):
            return js("""
              const group = [...document.querySelectorAll(arguments[0])].filter(node =>
                !node.closest('[inert], [aria-hidden="true"], [data-kova-support-route-loading]') &&
                node.checkVisibility({visibilityProperty: true, opacityProperty: true}) &&
                node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0);
              return group.length === arguments[1] ? group : null;
            """, selector, expected)

        try:
            return wait.until(ready, f"Expected {expected} visible {selector} on {browser.current_url}")
        except TimeoutException:
            print("Safari route diagnostics", js("""
              return {
                path: location.pathname, width: innerWidth, height: innerHeight,
                heading: document.querySelector('h1')?.textContent,
                desktop: matchMedia('(min-width: 64rem)').matches,
                matches: document.querySelectorAll(arguments[0]).length,
                headers: [...document.querySelectorAll('.kova-public-desktop-links')].map(el => ({
                  inert: !!el.closest('[inert]'), display: getComputedStyle(el).display,
                  children: [...el.children].map(child => child.tagName)
                })),
                loading: !!document.querySelector('[data-kova-support-route-loading]'),
                failedAssets: performance.getEntriesByType('resource')
                  .filter(r => r.responseStatus >= 400).map(r => new URL(r.name).pathname)
              };
            """, selector), flush=True)
            raise

    def title_without_fill():
        title = find(".kova-support-answer summary")
        hover(title)
        assert js("return getComputedStyle(arguments[0]).backgroundColor", title) == CLEAR
        return title

    paths = ("/contact-support", "/help", "/status", "/privacy", "/terms", "/refund", "/business")
    for theme in ("light", "dark"):
        js("localStorage.setItem('kova-theme-mode', arguments[0])", theme)
        for path in paths:
            print(theme, path, flush=True)
            browser.get(ORIGIN + path)
            wait.until(lambda _: js("""
              return document.documentElement.dataset.kovaHydration === 'ready' &&
                document.documentElement.classList.contains('dark') === arguments[0]
            """, theme == "dark"))
            assert js("return innerWidth >= 1024 && matchMedia('(hover:hover)').matches")
            if path == "/contact-support":
                find(".kova-support-search")
            # On the hosted Mac, innerWidth can be 1024 while 64rem does not fit.
            # Exercise the real compact menu whenever that layout is active.
            if not js("return matchMedia('(min-width: 64rem)').matches"):
                find('button[aria-controls="public-mobile-navigation"]').click()
                visible_group("#public-mobile-navigation a:not(.kova-public-launch-menu)", 7)
                find('button[aria-controls="public-mobile-navigation"]').click()
                wait.until(lambda _: js("return !document.getElementById('public-mobile-navigation')"))
            if path != "/contact-support":
                continue
            for index in range(3):
                shortcuts = visible_group(".kova-support-popular button", 3)
                shortcut = shortcuts[index]
                hover(shortcut)
                wait.until(lambda _: js("""
                  const style = getComputedStyle(arguments[0]);
                  return style.textDecorationLine === 'none' && style.backgroundColor !== arguments[1];
                """, shortcut, CLEAR))
                shortcut.click()
                find(".kova-support-answer[open]")
                title_without_fill().click()
                wait.until(lambda _: js("return !document.querySelector('.kova-support-answer[open]')"))
                title_without_fill()
                find('button[aria-label="Clear search"]').click()
                find(".kova-support-popular button")

        # Use a same-origin desktop viewport independent of the Mac screen size.
        # Center the navigation in the physical window for native pointer input.
        browser.get(ORIGIN + "/__safari_setup")
        for path in paths:
            print(theme, "desktop", path, flush=True)
            frame = js("""
              const frame = document.createElement('iframe');
              frame.style.cssText = 'position:fixed;top:0;left:50%;margin-left:-720px;width:1440px;height:100vh;border:0';
              frame.src = arguments[0];
              document.body.replaceChildren(frame);
              return frame;
            """, path)
            browser.switch_to.frame(frame)
            wait.until(lambda _: js("""
              return document.documentElement.dataset.kovaHydration === 'ready' &&
                document.documentElement.classList.contains('dark') === arguments[0] &&
                matchMedia('(min-width: 64rem) and (hover:hover)').matches &&
                document.fonts.status === 'loaded';
            """, theme == "dark"))
            links = visible_group(".kova-public-desktop-links > a", 7)
            for link in links:
                x, y = js("""
                  const box = arguments[0].getBoundingClientRect();
                  const frame = window.frameElement.getBoundingClientRect();
                  return [Math.floor(frame.left + box.left + box.width / 2),
                          Math.floor(frame.top + box.top + box.height / 2)];
                """, link)
                browser.switch_to.default_content()
                pointer = ActionBuilder(browser)
                pointer.pointer_action.move_to_location(x, y)
                pointer.perform()
                browser.switch_to.frame(frame)
                wait.until(lambda _: js("""
                  const pill = getComputedStyle(arguments[0], '::before');
                  return arguments[0].matches(":hover") && pill.backgroundColor !== arguments[1] && pill.top === '6px' &&
                    pill.bottom === '6px' && parseFloat(pill.borderTopLeftRadius) >= 22 &&
                    getComputedStyle(arguments[0]).backgroundColor === arguments[1];
                """, link, CLEAR))
            browser.switch_to.default_content()
