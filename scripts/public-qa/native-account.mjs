import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { tiers, themes, textSizes } from "./matrix.mjs";
import { accountProfile, fixtureOrigin, startAccountSite } from "./native-account-site.mjs";

const path = "/features/reasoning";
const prompt = "Compare two ways to plan this project.";
const answer = "Thinking launch fixture response";
const composer = ".public-thinking .public-try-composer textarea";
const send = '.public-thinking button[aria-label="Send prompt to KovaGPT"]';
const guestKey = "kova-public-thinking-auth:v2:guest";

export function expectedNativeAccount(route, { theme, percent, pointer }) {
  if (route !== path) return null;
  assert.ok(
    themes.includes(theme) && textSizes.includes(percent) && ["mouse", "touch"].includes(pointer),
  );
  return tiers.flatMap((tier) =>
    ["direct", "resume"].map((flow) => ({
      tier,
      flow,
      theme,
      percent,
      emptyDisabled: true,
      blankDisabled: true,
      events: [
        ["pointerdown", true, pointer],
        ["click", true, false],
      ],
      guestLogin: flow === "resume",
      exactReturn: flow === "resume",
      requests: [
        {
          method: "POST",
          authenticated: true,
          mode: "thinking",
          prompt: true,
          modelVerified: true,
        },
      ],
      visible: true,
      reloaded: true,
      afterReload: 1,
      guestCleared: true,
    })),
  );
}

export function verifyNativeAccount(evidence, route, config) {
  assert.deepEqual(
    evidence,
    expectedNativeAccount(route, config),
    "Incomplete native Thinking account handoff",
  );
}

async function observe(driver, fn, arg, accept = Boolean) {
  const deadline = Date.now() + 30000;
  do {
    try {
      const result = await driver.evaluate(fn, arg);
      if (accept(result)) return result;
    } catch (error) {
      // A guest Send and a successful sign-in both replace the active document.
      if (
        !/execution context was destroyed|document unloaded|navigat|frame was detached/i.test(
          error.message,
        )
      )
        throw error;
    }
    await sleep(120);
  } while (Date.now() < deadline);
  throw Error("Native Thinking fixture timed out: " + fn.toString().slice(0, 110));
}

function currentAudit() {
  return JSON.parse(sessionStorage.getItem("native-account-audit"));
}

async function runCase(driver, state, profile, tier, resume, { theme, percent }) {
  Object.assign(state, { profile, authenticated: !resume, fresh: true });
  await driver.go(fixtureOrigin + path);
  const base = await observe(
    driver,
    ({ composer, theme, resume, tier, origin }) => {
      const root = document.documentElement;
      const row = JSON.parse(sessionStorage.getItem("native-account-audit"));
      if (
        location.origin !== origin ||
        !row ||
        root.dataset.kovaHydration !== "ready" ||
        getComputedStyle(root).colorScheme !== theme ||
        !document.querySelector(composer)?.getClientRects().length ||
        (!resume && !row.tiers.includes(tier))
      )
        return null;
      return parseFloat(getComputedStyle(root).fontSize);
    },
    { composer, theme, resume, tier, origin: fixtureOrigin },
  );
  state.fresh = false;
  if (percent !== 100)
    await driver.evaluate(
      (size) => document.documentElement.style.setProperty("font-size", size + "px", "important"),
      (base * percent) / 100,
    );
  const initial = await observe(
    driver,
    ({ base, percent, send }) => {
      const style = getComputedStyle(document.documentElement);
      const actual = (100 * parseFloat(style.fontSize)) / base;
      if (Math.abs(actual - percent) > 0.4 || document.fonts.status !== "loaded") return null;
      return {
        percent: Math.round(actual),
        theme: style.colorScheme,
        emptyDisabled: document.querySelector(send).disabled,
      };
    },
    { base, percent, send },
  );
  await driver.type(composer, "   ");
  const blankDisabled = await driver.evaluate(
    ({ composer, send }) =>
      document.querySelector(composer).value === "   " && document.querySelector(send).disabled,
    { composer, send },
  );
  assert.ok(blankDisabled, "Whitespace-only prompt must be disabled");
  await driver.type(composer, prompt);
  await observe(
    driver,
    ({ composer, send, prompt }) =>
      document.querySelector(composer).value.trim() === prompt &&
      !document.querySelector(send).disabled,
    { composer, send, prompt },
  );
  await driver.evaluate(
    (selector) =>
      document.querySelector(selector).scrollIntoView({ block: "center", behavior: "instant" }),
    send,
  );
  // The composer can reflow as focus changes or a font finishes loading.
  // Require consecutive hit tests before the only Send press.
  let previous;
  const point = await observe(
    driver,
    (s) => {
      const button = document.querySelector(s);
      const rect = button.getBoundingClientRect();
      const x = Math.floor(rect.x + rect.width / 2);
      const y = Math.floor(rect.y + rect.height / 2);
      return !button.disabled &&
        document.fonts.status === "loaded" &&
        button.contains(document.elementFromPoint(x, y))
        ? { x, y }
        : null;
    },
    send,
    (box) => {
      const stable = box && box.x === previous?.x && box.y === previous?.y;
      previous = box;
      return stable;
    },
  );
  assert.deepEqual((await driver.evaluate(currentAudit)).requests, []);
  await driver.pressPoint(point, send);
  let target = null;
  if (resume) {
    target = await observe(
      driver,
      ({ origin, guestKey }) => {
        if (
          location.origin !== origin ||
          location.pathname !== "/login" ||
          document.documentElement?.dataset.kovaHydration !== "ready" ||
          !document.querySelector("#public-sign-in-email")?.getClientRects().length ||
          !sessionStorage.getItem(guestKey)
        )
          return null;
        return new URL(location.href).searchParams.get("return_to");
      },
      { origin: fixtureOrigin, guestKey },
    );
    assert.match(
      target,
      /^\/features\/reasoning\?public_launch=[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    assert.deepEqual((await driver.evaluate(currentAudit)).requests, []);
    // Only change the disposable fixture on the next document. The application
    // must itself follow return_to and transfer the pending prompt exactly once.
    state.authenticated = true;
    await driver.reload();
  }
  const visible = await observe(
    driver,
    ({ answer, origin }) =>
      location.origin === origin &&
      location.pathname !== "/login" &&
      document.body?.innerText.includes(answer),
    { answer, origin: fixtureOrigin },
  ).catch(async (error) => {
    if (driver.fatalSession) throw error;
    const audit = await driver.evaluate(currentAudit).catch(() => null);
    const phase = resume ? "resume" : "direct";
    const detail = JSON.stringify({
      events: audit?.events,
      requests: audit?.requests.length,
      documents: audit?.documents.length,
    });
    throw new Error(`${tier} ${phase} ${detail}: ${error.message}`, { cause: error });
  });
  const before = await driver.evaluate(currentAudit);
  assert.equal(before.requests.length, 1);
  assert.ok(before.tiers.length && before.tiers.every((t) => t === tier));
  assert.equal(before.documents[0], path);
  if (resume) {
    assert.equal(new URL(before.documents[1], fixtureOrigin).pathname, "/login");
    assert.equal(before.documents.filter((p) => p === target).length, 1);
  } else
    assert.ok(
      !before.documents.some((p) => p.startsWith("/login") || p.includes("public_launch=")),
    );
  await driver.reload();
  await observe(
    driver,
    ({ origin, previous }) => {
      const row = JSON.parse(sessionStorage.getItem("native-account-audit"));
      return (
        location.origin === origin &&
        document.documentElement?.dataset.kovaHydration === "ready" &&
        row?.documents.length === previous + 1 &&
        document.fonts.status === "loaded" &&
        row.tiers.length > 0
      );
    },
    { origin: fixtureOrigin, previous: before.documents.length },
  );
  // Allow effects queued by hydration and plan restoration to run.
  await sleep(500);
  const after = await driver.evaluate(currentAudit);
  assert.deepEqual(after.requests, before.requests, "Thinking prompt repeated after reload");
  const guestCleared = await driver.evaluate(
    (key) => sessionStorage.getItem(key) === null,
    guestKey,
  );
  return {
    ...initial,
    tier: before.tiers[0],
    flow: resume ? "resume" : "direct",
    blankDisabled,
    events: before.events,
    guestLogin: before.documents.some((p) => p.startsWith("/login?")),
    exactReturn: target !== null && before.documents.includes(target),
    requests: before.requests.map(({ model, ...rest }) => ({
      ...rest,
      modelVerified: tier === "free" ? model === "kova-argon-4.6" : !!model,
    })),
    visible,
    reloaded: after.documents.length === before.documents.length + 1,
    afterReload: after.requests.length,
    guestCleared,
  };
}

export async function nativeAccount(driver, route, config) {
  if (route !== path) return null;
  const state = { theme: config.theme, prompt, answer, send, framed: driver.safariFrame === true };
  const close = await startAccountSite(state);
  const evidence = [];
  try {
    for (const tier of tiers) {
      for (const resume of [false, true]) {
        const profile = await accountProfile(tier);
        evidence.push(await runCase(driver, state, profile, tier, resume, config));
      }
    }
    verifyNativeAccount(evidence, route, config);
    return evidence;
  } finally {
    try {
      await driver.go("http://127.0.0.1:4189" + path);
    } finally {
      await close();
    }
  }
}
