import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { profiles, routes, themes } from "./matrix.mjs";
import { fixtureOrigin } from "./native-account-site.mjs";
import { checkRoute, safari, verifiedTap } from "./native-browser.mjs";
import { verifyState } from "./native-parts.mjs";
import { nativeLayoutWidth } from "./native-navigation.mjs";

const origin = "http://127.0.0.1:4189";
const shards = 5;

export function profilePages(profile, part) {
  assert.ok(Object.hasOwn(profiles, profile));
  assert.ok(Number.isInteger(part) && part >= 1 && part <= shards);
  return [...routes.entries()].filter(([i]) => i % shards === part - 1);
}

// Safari window chrome and the runner's screen limit top-level window dimensions.
// A same-origin frame gives a true CSS viewport without zooming the page or
// changing the browser's DPR, touch capability or user agent.
function mount({ url, width, height, theme }) {
  if (new URL(url).origin !== location.origin || window !== window.top)
    throw Error("Expected the loopback shell on the test document's origin");
  localStorage.setItem("kova-theme-mode", theme);
  document.documentElement.style.overflow = "hidden";
  document.body.style.margin = "0";
  const frame = document.createElement("iframe");
  frame.style.cssText = "border:0;display:block";
  frame.width = width;
  frame.height = height;
  frame.src = url;
  frame.onload = () => {
    frame.dataset.ready = "true";
  };
  document.body.replaceChildren(frame);
}

// Each pointer action is sent from the top-level viewport. For large frames,
// scroll only the parent, then check both the outer and inner hit targets.
function reveal({ x, y }) {
  const frame = document.querySelector("iframe");
  const child = frame.contentWindow;
  if (x < 0 || x >= child.innerWidth || y < 0 || y >= child.innerHeight)
    throw Error("Pointer outside requested CSS viewport");
  window.scrollTo({
    left: Math.round(x - innerWidth / 2),
    top: Math.round(y - innerHeight / 2),
    behavior: "instant",
  });
  const box = frame.getBoundingClientRect();
  const point = { x: Math.round(x + box.x), y: Math.round(y + box.y) };
  if (
    document.elementFromPoint(point.x, point.y) !== frame ||
    !child.document.elementFromPoint(x, y)
  )
    throw Error("Pointer blocked by frame boundary");
  return point;
}

export async function captureViewport(driver, width, height) {
  const [vw, vh] = await driver.evaluate(() => [innerWidth, innerHeight]);
  assert.ok(vw > 0 && vh > 0);
  const tiles = [];
  let scale;
  for (let y = 0; y < height; y += vh) {
    for (let x = 0; x < width; x += vw) {
      const offset = await driver.evaluate(
        ({ x, y }) => {
          window.scrollTo({ left: x, top: y, behavior: "instant" });
          const rect = document.querySelector("iframe").getBoundingClientRect();
          return { left: x + rect.x, top: y + rect.y };
        },
        { x, y },
      );
      await sleep(80);
      const tile = sharp(await driver.screenshot());
      const meta = await tile.metadata();
      scale ??= meta.width / vw;
      assert.ok(Number.isInteger(scale) && scale > 0);
      assert.equal(meta.width, vw * scale);
      assert.equal(meta.height, vh * scale);
      const input = await tile
        .extract({
          left: offset.left * scale,
          top: offset.top * scale,
          width: Math.min(vw, width - x) * scale,
          height: Math.min(vh, height - y) * scale,
        })
        .png()
        .toBuffer();
      tiles.push({ input, left: x * scale, top: y * scale });
    }
  }
  await driver.evaluate(() => window.scrollTo({ left: 0, top: 0, behavior: "instant" }));
  return sharp({
    create: { width: width * scale, height: height * scale, channels: 3, background: "white" },
  })
    .composite(tiles)
    .png()
    .toBuffer();
}

export function safariViewportDriver(driver, profile, theme) {
  assert.ok(themes.includes(theme) && Object.hasOwn(profiles, profile));
  const [width, height] = profiles[profile];
  const enterFrame = async () => {
    const deadline = Date.now() + 30000;
    while (
      !(await driver.evaluate(() => {
        const frame = document.querySelector("iframe");
        return (
          frame?.dataset.ready === "true" && frame.contentWindow.location.href !== "about:blank"
        );
      }))
    ) {
      if (Date.now() >= deadline) throw Error("Cannot load Safari CSS viewport");
      await sleep(80);
    }
    await driver.switchFrame(0);
    assert.deepEqual(await driver.evaluate(() => [innerWidth, innerHeight, window !== top]), [
      width,
      height,
      true,
    ]);
  };
  const onParent = async (fn) => {
    await driver.switchFrame(null);
    try {
      return await fn();
    } finally {
      await driver.switchFrame(0);
    }
  };
  const pressPoint = (point) =>
    onParent(async () =>
      driver.pressPoint(await driver.evaluate(reveal, { x: point.x, y: point.y })),
    );
  const click = (selector) => verifiedTap(driver.evaluate, pressPoint, selector, "mouse");
  return {
    ...driver,
    safariFrame: true,
    frameGeometry: () =>
      driver.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        framed: window !== top,
        theme: getComputedStyle(document.documentElement).colorScheme,
      })),
    async go(url) {
      const source = new URL(url).origin;
      assert.ok([origin, fixtureOrigin].includes(source));
      await driver.switchFrame(null);
      await driver.go(source + (source === origin ? "/offline.html" : "/__native_frame.html"));
      await driver.evaluate(mount, { url, width, height, theme });
      await enterFrame();
    },
    async reload() {
      await driver.switchFrame(null);
      await driver.evaluate(() => {
        const f = document.querySelector("iframe");
        delete f.dataset.ready;
        f.contentWindow.location.reload();
      });
      await enterFrame();
    },
    click,
    clickLink: click,
    pressPoint,
    screenshot: () => onParent(() => captureViewport(driver, width, height)),
  };
}

export function verifyProfileRow(row, profile, sha) {
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(row.sha, sha);
  assert.equal(row.profile, profile);
  assert.ok(Object.hasOwn(profiles, profile));
  assert.ok(themes.includes(row.theme));
  assert.ok(Number.isInteger(row.page) && row.page >= 1 && row.page <= routes.length);
  assert.equal(row.route, routes[row.page - 1]);
  assert.ok(row.state && !("failure" in row));
  const { state, environment, theme, route } = row;
  assert.deepEqual(environment.requested, { browserName: "safari", platformName: "mac" });
  assert.match(environment.browser, /^safari$/i);
  assert.match(environment.platform, /^mac(?:os| os x)?$/i);
  assert.match(environment.version, /^\d/);
  assert.match(state.agent, /Version\/\S+.*Safari\//);
  assert.equal(new URL(state.url).origin, origin);
  assert.equal(new URL(state.url).pathname, route.split("#")[0]);
  const [width, height] = profiles[profile];
  const expected = { width, height, framed: true, theme };
  assert.deepEqual(
    { width: state.width, height: state.height, framed: state.framed, theme: state.theme },
    expected,
  );
  assert.deepEqual(state.afterInteractions, expected);
  const scale = state.image.width / width;
  assert.ok(Number.isInteger(scale) && scale > 0);
  assert.equal(state.image.height, height * scale);
  assert.ok(state.image.max - state.image.min >= 20);
  assert.deepEqual(state.actions, [
    ...(route !== "/" && nativeLayoutWidth(state) < 1024 ? ["open and close navigation"] : []),
    ...(route === "/contact-support" ? ["search, clear and return focus"] : []),
    ...(route === "/" ? ["focus sign-in email"] : []),
    ...(route.includes("#compare-plans") ? ["open and close comparison"] : []),
  ]);
  verifyState(state, route, theme, 100, "mouse");
}

export function verifyProfilePart(rows, profile, part, sha) {
  const expected = new Set(
    profilePages(profile, part).flatMap(([i]) => themes.map((theme) => [i + 1, theme].join("/"))),
  );
  for (const row of rows) {
    assert.ok(
      expected.delete([row.page, row.theme].join("/")),
      "Duplicate or misplaced Safari case",
    );
    verifyProfileRow(row, profile, sha);
  }
  assert.equal(expected.size, 0, "Missing Safari viewport evidence");
  return rows.length;
}

const frameFile = ({ page, theme }) => "viewport-" + page + "-" + theme + ".png";

export async function verifyProfileImage(bytes, proof) {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), proof.sha256);
  const { format, width, height } = await sharp(bytes).metadata();
  assert.deepEqual([format, width, height], ["png", proof.width, proof.height]);
}

async function run(profile, part, sha) {
  const pages = profilePages(profile, part);
  assert.equal(process.env.NATIVE_TARGET, "Mac");
  const driver = await safari("Mac");
  try {
    mkdirSync("native-evidence", { recursive: true });
    const file = "native-evidence/profile.jsonl";
    writeFileSync(file, "");
    const rows = [];
    for (const theme of themes) {
      const viewport = safariViewportDriver(driver, profile, theme);
      for (const [index, route] of pages) {
        const row = { sha, profile, theme, page: index + 1, route, environment: driver.identity };
        try {
          row.state = await checkRoute(
            {
              ...viewport,
              async screenshot() {
                const bytes = await viewport.screenshot();
                writeFileSync("native-evidence/" + frameFile(row), bytes);
                return bytes;
              },
            },
            route,
            theme,
          );
          verifyProfileRow(row, profile, sha);
        } catch (error) {
          row.failure = error.message.slice(0, 1000);
          console.error(profile, theme, route, error);
          const image = await driver.screenshot().catch(() => null);
          if (image) writeFileSync("native-evidence/" + theme + "-" + row.page + ".png", image);
        }
        appendFileSync(file, JSON.stringify(row) + "\n");
        rows.push(row);
      }
    }
    verifyProfilePart(rows, profile, part, sha);
  } finally {
    await driver.close();
  }
}

if (import.meta.main) {
  const { KOVA_BUILD_SHA: sha, KOVA_SAFARI_PROFILE: profile, NATIVE_PART: shard } = process.env;
  assert.match(sha, /^[0-9a-f]{40}$/);
  if (process.argv[2] === "verify") {
    let count = 0;
    for (const name of Object.keys(profiles)) {
      for (let part = 1; part <= shards; part++) {
        const dir = "receipts/safari-profile-" + name + "-" + part + "/native-evidence/";
        const rows = readFileSync(dir + "profile.jsonl", "utf8")
          .trim()
          .split("\n")
          .map(JSON.parse);
        count += verifyProfilePart(rows, name, part, sha);
        for (const row of rows)
          await verifyProfileImage(readFileSync(dir + frameFile(row)), row.state.image);
      }
    }
    assert.equal(count, 1800);
    console.log(
      "Verified 1,800 Safari on Mac iframe cases across 18 CSS viewports and both themes.",
    );
  } else await run(profile, Number(shard), sha);
}
