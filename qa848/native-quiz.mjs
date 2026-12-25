import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { chromium } from "playwright";

const engine = process.env.ENGINE;
assert(["safari", "msedge", "chrome", "chromium"].includes(engine));
const out = "test-results/native-" + engine;
await mkdir(out, { recursive: true });
const root = path.resolve("src");
const source = path.join(root, "styles.css");
const compiler = await compile(await readFile(source, "utf8"), {
  base: root,
  from: source,
  onDependency() {},
  shouldRewriteUrls: false,
});
const css = compiler.build(new Scanner({ sources: compiler.sources }).scan());
const quiz = {
  version: 1,
  type: "quiz",
  id: "measurement",
  title: "Measurement practice",
  adaptive: true,
  cards: [
    {
      front: "Which unit measures length?",
      options: [
        { label: "Meter", value: "m" },
        { label: "Gram", value: "g" },
      ],
      answer: "m",
      hint: "Think of a ruler.",
      back: "Meters measure length.",
    },
    {
      kind: "multiple",
      front: "Select both units of length.",
      options: [
        { label: "Millimeters", value: "mm" },
        { label: "Grams", value: "g" },
        { label: "Kilometers", value: "km" },
      ],
      answer: ["mm", "km"],
      back: "Both are units of length.",
    },
  ],
};
const message = ["```kova-interactive", JSON.stringify(quiz), "```"].join("\n");
const code = [
  'import {createRoot} from "react-dom/client";',
  'import {StudyCards} from "./src/components/interactive-ui/StudyCards";',
  'import {widgetIntro} from "./src/components/widget-intro";',
  'import {splitInteractiveContent} from "./src/lib/interactive-ui.mjs";',
  'import {splitGenerativeContent} from "./src/lib/generative-ui.mjs";',
  "const message = " + JSON.stringify(message) + ";",
  "const intro = widgetIntro(splitGenerativeContent(message));",
  'const part = splitInteractiveContent(message).find(p=>p.kind !== "text");',
  'if (widgetIntro(splitGenerativeContent("My own introduction.\\n\\n"+message))!==null) throw Error("Duplicate guidance");',
  'createRoot(document.querySelector("main")).render(<><p data-widget-intro>{intro}</p><StudyCards block={part.block}/></>);',
].join("\n");
const bundle = await build({
  stdin: { contents: code, loader: "tsx", resolveDir: process.cwd() },
  bundle: true,
  write: false,
  jsx: "automatic",
  format: "iife",
  platform: "browser",
  alias: { "@": root },
  define: { "process.env.NODE_ENV": '"production"' },
});
const html =
  '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><body><main class="prose-chat"></main><script src="/bundle.js"></script></body></html>';
const server = createServer(async (req, res) => {
  const url = req.url;
  if (url === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(html);
    return;
  }
  if (url === "/styles.css") {
    res.setHeader("Content-Type", "text/css");
    res.end(css);
    return;
  }
  if (url === "/bundle.js") {
    res.setHeader("Content-Type", "application/javascript");
    res.end(bundle.outputFiles[0].contents);
    return;
  }
  if (/^\/fonts\/[a-zA-Z0-9_.-]+\.woff2$/.test(url)) {
    try {
      const font = await readFile(path.join("public", url));
      res.setHeader("Content-Type", "font/woff2");
      res.end(font);
      return;
    } catch {}
  }
  res.writeHead(404);
  res.end();
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = "http://127.0.0.1:" + server.address().port + "/";
let browser, page, session, run, painted, capture, click;
const observations = [];
const driver = async (path, method = "POST", body = {}) => {
  const res = await fetch("http://127.0.0.1:4444" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(35000),
  });
  const data = await res.json();
  if (!res.ok || data.value?.error)
    throw Error(JSON.stringify(data).slice(0, 500));
  return data.value;
};
async function until(fn) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await fn();
    if (result) return result;
    await pause(100);
  }
  throw Error("Timed out waiting for " + fn.toString().slice(0, 220));
}
function byName(text) {
  return [...document.querySelectorAll("button,label")].find(
    (el) => el.textContent.trim() === text,
  );
}
try {
  if (engine === "safari") {
    const result = await driver("/session", "POST", {
      capabilities: { alwaysMatch: { browserName: "safari" } },
    });
    session = "/session/" + result.sessionId;
    console.log(result.capabilities);
    assert.equal(result.capabilities.browserName.toLowerCase(), "safari");
    await driver(session + "/url", "POST", { url: address });
    run = async (fn, arg = null) =>
      driver(session + "/execute/sync", "POST", {
        script: "return (" + fn.toString() + ")(arguments[0])",
        args: [arg],
      });
    painted = async (fn, arg) => {
      const result = await driver(session + "/execute/async", "POST", {
        script:
          "const done=arguments[arguments.length-1]; (" +
          fn.toString() +
          ")(arguments[0]).then(value=>done({value}),e=>done({failure:String(e)}))",
        args: [arg],
      });
      if (result?.failure) throw Error(result.failure);
      return result.value;
    };
    capture = async () =>
      Buffer.from(await driver(session + "/screenshot", "GET"), "base64");
    click = async (name) => {
      await until(() =>
        run((text) => {
          const target = [...document.querySelectorAll("button,label")].find(
            (el) => el.textContent.trim() === text,
          );
          if (
            !target ||
            target.disabled ||
            !target.getBoundingClientRect().height
          )
            return false;
          target.scrollIntoView({ block: "center", behavior: "instant" });
          return true;
        }, name),
      );
      const item = await until(() => run(byName, name));
      const ref = item["element-6066-11e4-a52e-4f735466cecf"];
      assert(ref);
      await driver(session + "/element/" + ref + "/click");
    };
  } else {
    browser = await chromium.launch(
      engine === "chromium" ? {} : { channel: engine },
    );
    page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    page.on("pageerror", (err) => console.error(err.message));
    await page.goto(address);
    run = async (fn, arg = null) => page.evaluate(fn, arg);
    painted = run;
    capture = async () => page.screenshot();
    click = async (name) => {
      await page.getByText(name, { exact: true }).click({ timeout: 10000 });
    };
  }
  const feedbackFrame = async (text) => {
    // A WebDriver viewport capture may lag the live DOM on macOS.
    const confirmed = await painted(async (expected) => {
      await document.fonts.ready;
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const status = [...document.querySelectorAll('[role="status"]')].find(
        (el) => el.textContent.includes(expected),
      );
      if (!status) return false;
      status.scrollIntoView({ block: "center", behavior: "instant" });
      await frame();
      await frame();
      await frame();
      const box = status.getBoundingClientRect();
      return (
        box.height > 0 &&
        box.bottom <= innerHeight + 1 &&
        box.top >= -1 &&
        status.innerText.includes(expected)
      );
    }, text);
    assert(confirmed, "Answer feedback must be visible before capture");
    await pause(180);
    return capture();
  };
  const ua = await run(() => navigator.userAgent);
  console.log(ua);
  if (engine === "safari") assert.match(ua, /Version\/.*Safari\//);
  if (engine === "msedge") assert.match(ua, /Edg\//);
  if (engine === "chrome") {
    assert.match(ua, /Chrome\//);
    assert.doesNotMatch(ua, /Edg\//);
  }
  const waitText = async (text) =>
    until(() => run((t) => document.body.innerText.includes(t), text));
  await waitText("Try these 2 questions");
  await until(() => run(() => document.fonts.status === "loaded"));
  assert.equal(
    await run(() => document.querySelectorAll("[data-widget-intro]").length),
    1,
  );
  for (const theme of ["light", "dark"]) {
    await run((t) => {
      document.documentElement.className = t;
    }, theme);
    for (const [label, n] of [
      ["Meter", 2],
      ["Millimeters", 3],
    ]) {
      await waitText(label);
      for (const width of [
        320, 360, 375, 390, 412, 430, 568, 667, 768, 820, 844, 1024, 1180, 1280,
        1366, 1440, 1728, 1920,
      ]) {
        // Safari can return the last painted width while style mutations are pending.
        // Keep the requested width in place through every zoom level and sample
        // only after the browser has painted and any layout transitions end.
        const results = await painted(async (width) => {
          const main = document.querySelector("main");
          const card = main.querySelector(
            "section[data-interactive-type=quiz]",
          );
          const paint = () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
          main.style.maxWidth = "none";
          main.style.width = width + "px";
          const measurements = [];
          for (const zoom of [1, 1.25, 1.5, 2]) {
            card.style.zoom = String(zoom);
            await paint();
            const deadline = performance.now() + 2000;
            let measured, applied;
            do {
              measured = main.getBoundingClientRect().width;
              const z = getComputedStyle(card).zoom;
              applied = z.endsWith("%") ? parseFloat(z) / 100 : Number(z);
              if (
                Math.abs(measured - width) <= 1 &&
                Math.abs(applied - zoom) < 0.001 &&
                ![...main.getAnimations(), ...card.getAnimations()].some(
                  (t) => t.playState === "running",
                )
              )
                break;
              await paint();
            } while (performance.now() < deadline);
            const legend = card.querySelector("legend").getBoundingClientRect();
            measurements.push({
              requestedWidth: width,
              width: measured,
              zoom,
              applied,
              delta: Array.from(card.querySelectorAll("input"), (x) =>
                Math.abs(x.getBoundingClientRect().left - legend.left),
              ),
              top:
                card.querySelector("h3").getBoundingClientRect().top -
                card.getBoundingClientRect().top,
              border: getComputedStyle(card).borderTopWidth,
              overflow: card.scrollWidth - card.clientWidth,
            });
          }
          return measurements;
        }, width);
        for (const r of results) {
          observations.push({ engine, theme, label, ...r });
          assert(Math.abs(r.width - width) <= 1, JSON.stringify(r));
          assert(Math.abs(r.applied - r.zoom) < 0.001, JSON.stringify(r));
          assert.equal(r.border, "0px");
          assert.equal(r.delta.length, n);
          assert(Math.max(...r.delta) <= 1);
          assert(r.overflow <= 1);
          assert(r.top <= 21 * r.zoom);
        }
      }
      await painted(async () => {
        document
          .querySelector("section[data-interactive-type=quiz]")
          .style.removeProperty("zoom");
        document.querySelector("main").style.width = "min(640px, 100%)";
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        return true;
      }, null);
      if (n === 2) {
        assert(
          await run(
            () =>
              [...document.querySelectorAll("button")].find(
                (x) => x.textContent === "Check answer",
              ).disabled,
          ),
        );
        await click("Show hint");
        await waitText("Think of a ruler.");
        await click("Gram");
        await click("Check answer");
        await waitText("Incorrect");
        await writeFile(
          out + "/" + theme + "-incorrect.png",
          await feedbackFrame("Incorrect"),
        );
        await click("Next question");
      } else {
        await click("Millimeters");
        await click("Kilometers");
        await click("Check answer");
        await waitText("Both are units of length.");
        await writeFile(
          out + "/" + theme + "-multiple.png",
          await feedbackFrame("Both are units of length."),
        );
        await click("See score");
        await waitText("1 of 2 correct");
        await click("Review missed questions");
        await waitText("Question 1 of 1");
        await click("Meter");
        await click("Check answer");
        await waitText("Correct");
        await click("See score");
        await waitText("1 of 1 correct");
        await click("Start over");
        await waitText("Question 1 of 2");
        assert.equal(
          await run(() => document.querySelectorAll("input:checked").length),
          0,
        );
      }
    }
  }
  assert.equal(observations.length, 288);
  console.log(
    engine,
    observations.length,
    "layout checks plus both practice flows passed",
  );
} catch (error) {
  if (capture)
    await capture()
      .then((png) => writeFile(out + "/failure.png", png))
      .catch(() => {});
  throw error;
} finally {
  await writeFile(
    out + "/observations.json",
    JSON.stringify(observations, null, 2),
  );
  if (session) await driver(session, "DELETE");
  if (browser) await browser.close();
  server.close();
}
