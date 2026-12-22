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

    def visit(path):
        browser.switch_to.default_content()
        frame = js("""
          localStorage.setItem('kova-theme-mode',arguments[0]);
          const frame=document.createElement('iframe');
          frame.width=arguments[1]; frame.height=arguments[2];
          frame.src=arguments[3];
          document.body.replaceChildren(frame);
          return frame;
        """, theme, width, height, path)
        browser.switch_to.frame(frame)
        wait.until(lambda _: js("""
          return document.documentElement.dataset.kovaHydration==='ready'
            && innerWidth===arguments[0]
            && document.documentElement.classList.contains('dark')===arguments[1]
        """, width, theme == "dark"))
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
