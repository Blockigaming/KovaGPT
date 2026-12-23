"""Exercise the built candidate in desktop Safari on a GitHub-hosted Mac."""

from selenium import webdriver
from selenium.common.exceptions import StaleElementReferenceException, TimeoutException
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

ORIGIN = "http://127.0.0.1:4197"
CLEAR = "rgba(0, 0, 0, 0)"

with webdriver.Safari() as browser:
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

    for theme in ("light", "dark"):
        js("localStorage.setItem('kova-theme-mode', arguments[0])", theme)
        for path in ("/contact-support", "/help", "/status", "/privacy", "/terms", "/refund", "/business"):
            print(theme, path, flush=True)
            browser.get(ORIGIN + path)
            wait.until(lambda _: js("""
              return document.documentElement.dataset.kovaHydration === 'ready' &&
                document.documentElement.classList.contains('dark') === arguments[0]
            """, theme == "dark"))
            assert js("return innerWidth >= 1024 && matchMedia('(hover:hover)').matches")
            if path == "/contact-support":
                find(".kova-support-search")
            links = visible_group(".kova-public-desktop-links > a", 7)
            for link in links:
                hover(link)
                wait.until(lambda _: js("""
                  const pill = getComputedStyle(arguments[0], '::before');
                  return pill.backgroundColor !== arguments[1] && pill.top === '6px' &&
                    pill.bottom === '6px' && parseFloat(pill.borderTopLeftRadius) >= 22 &&
                    getComputedStyle(arguments[0]).backgroundColor === arguments[1];
                """, link, CLEAR))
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
                wait.until(lambda b: not b.find_elements(By.CSS_SELECTOR, ".kova-support-answer[open]"))
                title_without_fill()
                find('button[aria-label="Clear search"]').click()
                find(".kova-support-popular button")
