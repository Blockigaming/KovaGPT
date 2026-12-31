"""Read-only checks in native macOS Safari. Frames test layout, not iOS."""
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

with webdriver.Safari() as browser:
    print(browser.capabilities["browserVersion"], flush=True)
    wait = WebDriverWait(browser, 25)
    js = browser.execute_script
    browser.get("https://kovagpt.com/contact-support")
    wait.until(lambda _: js("return document.documentElement.dataset.kovaHydration==='ready'"))

    # The app document restricts frame-src to payment providers. Use a
    # static same-origin document as the empty layout host. The app in
    # each frame still receives the live response and all of its policies.
    host = "https://kovagpt.com/robots.txt"
    browser.get(host)
    wait.until(lambda _: js("return location.href===arguments[0] && document.readyState==='complete'", host))

    def mount(path):
        browser.switch_to.default_content()
        # Safari can bind WebDriver to the initial about:blank document.
        # Inspect the final same-origin document before entering the frame.
        js("""
          localStorage.setItem('kova-theme-mode',arguments[0]);
          const frame=document.createElement('iframe');
          frame.id='release-layout';
          for (const [name, value] of Object.entries({
            width:arguments[1]+'px',height:arguments[2]+'px',
            'max-width':'none','max-height':'none',border:'0',padding:'0',
            margin:'0',display:'block','box-sizing':'content-box'
          })) frame.style.setProperty(name,value,'important');
          frame.src=arguments[3];
          document.body.replaceChildren(frame);
        """, theme, width, height, path)

    def visit(path):
        mount(path)
        observed = None
        remounted = False

        def matches(_):
            nonlocal observed, remounted
            observed = js("""
              const frame=document.getElementById('release-layout');
              if (!frame) return ['missing frame', location.href];
              const w=frame.contentWindow;
              const root=w?.document?.documentElement;
              if (!root) return ['loading'];
              return [w.location.pathname, w.innerWidth, root.dataset.kovaHydration,
                      root.classList.contains('dark')];
            """)
            if observed == ["missing frame", host] and not remounted:
                remounted = True
                print("Restoring lost Safari layout frame", path, flush=True)
                mount(path)
                return False
            return observed == expected

        expected = ["/" if path in ("/images", "/imagine") else path,
                    width, "ready", theme == "dark"]
        try:
            wait.until(matches)
        except Exception:
            print("Expected layout", expected, "observed", observed, flush=True)
            raise
        browser.switch_to.frame(browser.find_element(By.ID, "release-layout"))
        assert js("return innerWidth") == width
        assert not browser.find_elements(By.CSS_SELECTOR, 'a[href="/images"]')

    def focus():
        wait.until(lambda _: js("""
          const input=document.querySelector('.kova-support-search');
          const b=input.getBoundingClientRect();
          const style=getComputedStyle(input.parentElement);
          return document.activeElement===input && b.top>=0 && b.bottom<=innerHeight
             && b.left>=0 && b.right<=innerWidth && style.outlineStyle==='solid'
             && style.outlineWidth==='2px' && getComputedStyle(input).opacity==='1'
        """))

    for width, height in [(390,844),(820,1180),(1440,900)]:
        for theme in ["light","dark"]:
            print("Safari layout", width, theme, flush=True)
            visit("/contact-support")
            field = browser.find_element(By.CSS_SELECTOR, ".kova-support-search")
            field.click()
            focus()
            field.send_keys("billing")
            focus()
            wait.until(lambda b: b.find_element(By.CSS_SELECTOR, ".kova-support-answer summary")).click()
            wait.until(lambda b: b.find_elements(By.CSS_SELECTOR, ".kova-support-answer[open]"))
            browser.find_element(By.CSS_SELECTOR, '[aria-label="Clear search"]').click()
            focus()
            assert not field.get_attribute("value")
            for path in ["/images", "/imagine"]:
                visit(path)
                wait.until(lambda _: js("return location.pathname==='/'"))
            print("Passed", width, theme, flush=True)
