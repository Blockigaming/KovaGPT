import { createSocket } from "node:dgram";
import { randomUUID } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  browserIdentityLink,
  createBrowserIdentityScope,
} from "../../src/lib/chat-browser-identity";
import {
  createChatBrowserNetwork,
  isTurnstileFrame,
  observeChatBrowserPopup,
  privateBrowserInput,
  restrictChatBrowserTransports,
  sealChatBrowserNetwork,
  setChatBrowserScripts,
  transitionChatPage,
  type BrowserNetworkState,
} from "../../src/lib/chat-browser-network";
import { offeredDeviceLogin } from "../../src/lib/chat-browser-passkey";
import { createChatBrowserPopupScope } from "../../src/lib/chat-browser-popup";
import {
  canResumeBrowserPage,
  consumeBrowserLinkGrant,
  consumeBrowserDisclosureGrant,
  issueBrowserLinkGrant,
  openBrowserDisclosure,
  visibleBrowserPageDisclosures,
  visibleBrowserPageLinks,
  visibleBrowserPageText,
} from "../../src/lib/chat-browser-resume";

const origin = "https://application.net";
const provider = "https://identity-provider.net";
type ExchangeRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  bodyBase64: string;
};
type ExchangeResponse = { status: number; headers: Record<string, string>; bodyBase64: string };
const response = (
  body: string,
  headers: Record<string, string> = {},
  status = 200,
): ExchangeResponse => ({
  status,
  headers: { "content-type": "text/html; charset=utf-8", ...headers },
  bodyBase64: Buffer.from(body).toString("base64"),
});

async function fixture(
  browser: Browser,
  exchange: (request: ExchangeRequest) => ExchangeResponse,
  nativePopups = false,
  reviewFrames = false,
) {
  const context = await browser.newContext({
    javaScriptEnabled: true,
    serviceWorkers: "block",
    offline: true,
  });
  await context.addInitScript(restrictChatBrowserTransports);
  const popupScope = nativePopups ? createChatBrowserPopupScope(context) : undefined;
  const page = await (popupScope
    ? popupScope.createTab(() => context.newPage())
    : context.newPage());
  await sealChatBrowserNetwork(page);
  const state: BrowserNetworkState = {
    loading: true,
    origin,
    page,
    identity: createBrowserIdentityScope(origin),
    takeover: false,
    busy: false,
  };
  const reviewedFrames = new Map<string, { frame: import("playwright").Frame; url: URL }>();
  let controller = new AbortController();
  const requests: ExchangeRequest[] = [];
  let allowed = true;
  await context.route(
    "**/*",
    createChatBrowserNetwork({
      state: () => state,
      holdPopup: popupScope?.holdRequest,
      allowPopups: (target) => Boolean(popupScope && target === page),
      reviewIdentityFrame: reviewFrames
        ? (frame, url) => {
            if (!state.identity.canStagePopupLink(origin, url) && !isTurnstileFrame(url)) return;
            const id = "embedded-fixture";
            reviewedFrames.set(id, { frame, url });
            state.identity.stage({ id, sourceOrigin: origin, target: url });
          }
        : undefined,
      signal: () => {
        if (!state.loading && !state.takeover && !state.readNavigation)
          throw new Error("not_in_control");
        return controller.signal;
      },
      authorizeDestination: async () => {
        if (!allowed) throw new Error("site_rule_revoked");
      },
      didSubmit: () => {
        state.privateInputPending = false;
        state.privateInputFrame = undefined;
      },
      exchange: async (request: ExchangeRequest) => {
        requests.push(request);
        return exchange(request);
      },
    }),
  );
  await context.routeWebSocket("**/*", (socket) => socket.close());
  return {
    context,
    page,
    popupScope,
    reviewedFrames,
    state,
    requests,
    abort: () => controller.abort(),
    renew: () => {
      controller = new AbortController();
    },
    revoke: () => {
      allowed = false;
    },
    owner: async () => {
      state.loading = false;
      state.takeover = true;
      state.privateAuth = true;
      state.busy = true;
      state.identity.clear();
      await setChatBrowserScripts(page, true);
      await page.reload({ waitUntil: "domcontentloaded" });
    },
  };
}

test("owner JS sign-in reviews an IdP, keeps its cookies private, and resumes authenticated reads in the same context", async ({
  browser,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Browserbase and the private network backstop use Chromium CDP",
  );
  let submissions = 0;
  const current = await fixture(browser, (request) => {
    const url = new URL(request.url);
    if (url.origin === origin && url.pathname === "/login")
      return response(
        `
      <main><h1>Sign in</h1><button id="start">Use identity provider</button></main>
      <script>window.privateScriptsRan=true;document.querySelector('#start').onclick=()=>location.assign('${provider}/authorize?state=private-oauth-state')</script>
    `,
        { "set-cookie": "login_state=bound; Path=/; Secure; HttpOnly; SameSite=Lax" },
      );
    if (url.origin === provider && url.pathname === "/authorize")
      return response(`
      <main><h1>Identity provider</h1><div id="form"></div></main>
      <script>
        document.querySelector('#form').innerHTML='<label>Account<input id="account" autocomplete="username"></label><label>Password<input id="password" type="password" autocomplete="current-password"></label><label>Verification code<input name="otp" inputmode="numeric"></label><button id="submit">Sign in</button>';
        document.querySelector('#submit').onclick=async()=>{
          const result=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'private-csrf'},body:JSON.stringify({account:document.querySelector('#account').value,password:document.querySelector('#password').value,otp:document.querySelector('input[name=otp]').value})});
          if (!result.ok) {
            const query = new URLSearchParams({ password: document.querySelector('#password').value });
            await fetch('/should-not-dispatch?' + query).catch(() => {});
            document.querySelector('#form').insertAdjacentHTML('beforeend', '<p role="alert">Try again</p>');
            return;
          }
          const body=await result.json();location.assign(body.next);
        };
      </script>
    `);
    if (url.origin === provider && url.pathname === "/api/session") {
      expect(request.method).toBe("POST");
      expect(request.headers.origin).toBe(provider);
      expect(request.headers["x-csrf-token"]).toBe("private-csrf");
      expect(JSON.parse(Buffer.from(request.bodyBase64, "base64").toString())).toEqual({
        account: "owner@application.net",
        password: "owner-secret-password",
        otp: "123456",
      });
      if (++submissions === 1) return response("Invalid sign-in", {}, 401);
      return response(JSON.stringify({ next: origin + "/callback?code=private-code" }), {
        "content-type": "application/json",
        "set-cookie": "identity_auth=private-idp; Path=/; Secure; HttpOnly; SameSite=Lax",
      });
    }
    if (url.origin === origin && url.pathname === "/callback") {
      expect(request.method).toBe("GET");
      expect(request.bodyBase64).toBe("");
      expect(request.headers.cookie).toContain("login_state=bound");
      expect(request.headers.cookie).not.toContain("identity_auth");
      return response(
        "",
        {
          location: "/account",
          "set-cookie": "account_session=authenticated; Path=/; Secure; HttpOnly; SameSite=Lax",
        },
        303,
      );
    }
    if (url.origin === origin && url.pathname === "/account") {
      expect(request.headers.cookie).toContain("account_session=authenticated");
      return response(
        `<main><h1>Account overview</h1><p>Account plan: Professional</p><details><summary>Plan details</summary><p>Read-only billing summary</p><button>Delete account</button></details><a href="/reports">View reports</a><form><input value="private-field"><p>private-form</p></form><p hidden>private-hidden</p></main><script>window.ticks=0;setInterval(()=>window.ticks++,5);document.querySelector('details').ontoggle=()=>fetch('/write',{method:'POST',body:'not-authorized'})</script>`,
      );
    }
    if (url.origin === origin && url.pathname === "/reports") {
      expect(request.headers.cookie).toContain("account_session=authenticated");
      return response(
        '<main><h1>Authenticated reports</h1><p>Completed orders: 42</p></main><script>fetch("/write",{method:"POST",body:"not-authorized"})</script>',
      );
    }
    throw new Error("unexpected fixture destination");
  });
  try {
    const { page, state } = current;
    await page.goto(origin + "/login");
    expect(
      await page.evaluate(
        () => (window as unknown as { privateScriptsRan?: boolean }).privateScriptsRan,
      ),
    ).toBeUndefined();
    expect(await current.context.cookies()).toEqual([]);
    await current.owner();
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    await page.getByRole("button", { name: "Use identity provider" }).click();
    await expect.poll(() => state.identity.summary()?.origin).toBe(provider);
    expect(page.url()).toBe(origin + "/login");
    expect(current.requests.filter((request) => request.url.startsWith(provider))).toHaveLength(0);
    const pending = state.identity.pending!;
    expect(() => state.identity.approve("stale-review")).toThrow();
    state.identity.approve(pending.id);
    await page.goto(pending.target.href);
    await page.getByLabel("Account", { exact: true }).fill("owner@application.net");
    await page.getByLabel("Password", { exact: true }).fill("owner-secret-password");
    const otp = page.getByLabel("Verification code");
    await expect(otp.and(page.locator(privateBrowserInput))).toBeVisible();
    await otp.fill("123456");
    state.privateInputPending = true;
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("Try again");
    expect(state.privateInputPending).toBe(true);
    expect(current.requests.some((request) => request.url.includes("should-not-dispatch"))).toBe(
      false,
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(origin + "/account");
    await expect(page.getByRole("heading", { name: "Account overview" })).toBeVisible();
    expect(state.privateInputPending).toBe(false);
    const sessionId = randomUUID();
    expect(
      canResumeBrowserPage({
        actualChatId: sessionId,
        chatId: sessionId,
        origin,
        pageUrl: page.url(),
        takeover: true,
        busy: false,
        sleeping: false,
        privateInputPending: false,
      }),
    ).toBe(true);
    current.abort();
    await setChatBrowserScripts(page, false);
    state.takeover = false;
    state.busy = false;
    const ticks = await page.evaluate(() => (window as unknown as { ticks: number }).ticks);
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => (window as unknown as { ticks: number }).ticks)).toBe(ticks);
    const text = await page.locator("body").evaluate(visibleBrowserPageText);
    expect(text).toContain("Account plan: Professional");
    expect(text).not.toMatch(/private|password|cookie|csrf|code/);
    expect(text).not.toContain("Read-only billing summary");
    const issued = issueBrowserLinkGrant({
      turnId: sessionId,
      origin,
      source: page.url(),
      expiresAt: Date.now() + 90000,
      remaining: 3,
      visited: new Set(),
      candidates: await page.locator("body").evaluate(visibleBrowserPageLinks),
      disclosures: await page.locator("body").evaluate(visibleBrowserPageDisclosures),
      nextId: randomUUID,
      now: Date.now(),
    });
    expect(issued.links).toHaveLength(1);
    expect(issued.controls).toHaveLength(1);
    const selection = consumeBrowserDisclosureGrant(
      issued.grant,
      sessionId,
      page.url(),
      issued.controls[0].id,
      Date.now(),
    )!;
    const beforeDisclosure = current.requests.length;
    expect(
      await page
        .locator("body details")
        .nth(selection.disclosure.index)
        .evaluate(openBrowserDisclosure, selection.disclosure.label),
    ).toBe(true);
    expect(await page.locator("body").evaluate(visibleBrowserPageText)).toContain(
      "Read-only billing summary",
    );
    expect(current.requests).toHaveLength(beforeDisclosure);
    const fresh = issueBrowserLinkGrant({
      turnId: sessionId,
      origin,
      source: page.url(),
      expiresAt: selection.expiresAt,
      remaining: selection.remaining,
      visited: selection.visited,
      candidates: await page.locator("body").evaluate(visibleBrowserPageLinks),
      disclosures: await page.locator("body").evaluate(visibleBrowserPageDisclosures),
      nextId: randomUUID,
      now: Date.now(),
    });
    expect(fresh.controls).toHaveLength(0);
    expect(
      consumeBrowserLinkGrant(fresh.grant, sessionId, page.url(), issued.links[0].id, Date.now()),
    ).toBe(null);
    const grant = consumeBrowserLinkGrant(
      fresh.grant,
      sessionId,
      page.url(),
      fresh.links[0].id,
      Date.now(),
    )!;
    expect(grant.remaining).toBe(1);
    current.renew();
    state.readNavigation = grant.target;
    state.busy = true;
    await page.goto(grant.target);
    current.abort();
    state.readNavigation = undefined;
    state.busy = false;
    expect(await page.locator("body").evaluate(visibleBrowserPageText)).toContain(
      "Completed orders: 42",
    );
    expect(
      current.requests.filter((request) => new URL(request.url).pathname === "/write"),
    ).toHaveLength(0);
    expect(
      (await current.context.cookies()).some((cookie) => cookie.name === "account_session"),
    ).toBe(true);
  } finally {
    await current.context.close();
  }
});

test("an owner can retry a rejected HTML sign-in and keep both authenticated cookies", async ({
  browser,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Browserbase and the private network backstop use Chromium CDP",
  );
  const form =
    '<form method="post" action="/session"><label>Password<input name="password" type="password"></label><button>Sign in</button></form>';
  const current = await fixture(browser, (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/login" && request.method === "GET") return response(form);
    if (pathname === "/session" && request.method === "POST") {
      const fields = new URLSearchParams(Buffer.from(request.bodyBase64, "base64").toString());
      if (fields.get("password") === "incorrect")
        return response(`<p role="alert">Try again</p>${form}`, {}, 401);
      expect(fields.get("password")).toBe("fixture-password");
      return response(
        "",
        {
          location: "/account",
          "set-cookie": [
            "session=verified; Path=/; Secure; HttpOnly; SameSite=Lax",
            "device=bound; Path=/; Secure; HttpOnly; SameSite=Lax",
          ].join("\n"),
        },
        303,
      );
    }
    if (pathname === "/account" && request.method === "GET") {
      expect(request.headers.cookie).toContain("session=verified");
      expect(request.headers.cookie).toContain("device=bound");
      return response("<main><h1>Signed in</h1></main>");
    }
    throw new Error("unexpected fixture destination");
  });
  try {
    const { page, state } = current;
    await page.goto(origin + "/login");
    await current.owner();
    const password = page.getByLabel("Password");
    const submit = page.getByRole("button", { name: "Sign in" });
    await password.fill("incorrect");
    state.privateInputPending = true;
    await submit.click();
    await expect(page.getByRole("alert")).toHaveText("Try again");
    await expect(password).toHaveValue("");
    expect(state.privateInputPending).toBe(true);
    await password.fill("fixture-password");
    await submit.click();
    await expect(page.getByRole("heading", { name: "Signed in" })).toBeVisible();
    expect(state.privateInputPending).toBe(false);
    expect(current.requests.some((request) => request.url.includes("fixture-password"))).toBe(
      false,
    );
  } finally {
    await current.context.close();
  }
});

test("every redirect hop is intercepted; POST replay, unapproved origins and revoked rules never dispatch", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium");
  const current = await fixture(browser, (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/login")
      return response(
        '<form action="/submit" method="POST"><input type="password" name="password"><button>Sign in</button></form>',
      );
    if (pathname === "/submit") return response("", { location: "/replay" }, 307);
    if (pathname === "/first") return response("", { location: "/second" }, 302);
    if (pathname === "/second")
      return response("", { location: provider + "/login?state=private" }, 302);
    throw new Error("unexpected fixture request");
  });
  try {
    await current.page.goto(origin + "/login");
    await current.owner();
    await current.page.locator('input[type="password"]').fill("private-password");
    current.state.privateInputPending = true;
    await current.page.getByRole("button", { name: "Sign in" }).click();
    await expect
      .poll(() => current.requests.filter((request) => request.method === "POST").length)
      .toBe(1);
    expect(current.requests.some((request) => request.url.endsWith("/replay"))).toBe(false);
    current.state.privateInputPending = false;
    await current.page.goto(origin + "/first");
    await expect.poll(() => current.state.identity.summary()?.origin).toBe(provider);
    expect(current.requests.some((request) => request.url.endsWith("/second"))).toBe(true);
    expect(current.requests.some((request) => request.url.startsWith(provider))).toBe(false);
    current.state.identity.clear();
    current.revoke();
    const before = current.requests.length;
    await current.page.goto(origin + "/login").catch(() => undefined);
    expect(current.requests).toHaveLength(before);
    current.abort();
    await current.page.goto(origin + "/first").catch(() => undefined);
    expect(current.requests).toHaveLength(before);
  } finally {
    await current.context.close();
  }
});

test("private browser has no direct HTTP or WebRTC egress even with an unmodified transport from another realm", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium");
  const socket = createSocket("udp4");
  let packets = 0;
  socket.on("message", () => packets++);
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  const address = socket.address();
  const context = await browser.newContext({ offline: true });
  const page: Page = await context.newPage();
  try {
    await sealChatBrowserNetwork(page);
    // Deliberately omit the JS transport shims: the browser-level guard must
    // protect against constructor recovery from an additional JS realm.
    await context.route(origin + "/", (route) =>
      route.fulfill({ body: "<main>Routed page</main>", contentType: "text/html" }),
    );
    await page.goto(origin);
    expect(await page.locator("main").innerText()).toBe("Routed page");
    const direct = await page.evaluate(async () => {
      try {
        await fetch("https://unapproved-destination.net/");
        return true;
      } catch {
        return false;
      }
    });
    expect(direct).toBe(false);
    await page.evaluate(async (port) => {
      const connection = new RTCPeerConnection({
        iceServers: [{ urls: `stun:127.0.0.1:${port}` }],
      });
      (window as unknown as { privateTestConnection: RTCPeerConnection }).privateTestConnection =
        connection;
      connection.createDataChannel("guard-fixture");
      await connection.setLocalDescription(await connection.createOffer());
    }, address.port);
    await page.waitForTimeout(300);
    expect(packets).toBe(0);
  } finally {
    await context.close();
    await new Promise<void>((resolve) => socket.close(() => resolve()));
  }
});

test("owner-approved OIDC form_post returns to the original same-session application", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "The private network backstop uses Chromium CDP");
  const callback = origin + "/session/callback";
  const stateToken = (attempt: number) => `opaque-fixture-state-${attempt}000`;
  const sessionState = "opaque-provider-session.fixture-salt";
  const authorization = (attempt: number) => {
    const url = new URL(provider + "/authorize");
    url.search = new URLSearchParams({
      response_type: "code",
      response_mode: "form_post",
      client_id: "fixture-application",
      redirect_uri: callback,
      state: stateToken(attempt),
    }).toString();
    return url.href;
  };
  const repeatLogin = origin + "/login?attempt=2";
  const popupLogin = origin + "/login?attempt=3";
  let callbacks = 0;
  const current = await fixture(browser, (request) => {
    const url = new URL(request.url);
    if (url.origin === origin && url.pathname === "/login") {
      const popup = url.href === popupLogin;
      const attempt = Number(url.searchParams.get("attempt") ?? "1");
      const href = authorization(attempt).replaceAll("&", "&amp;");
      return response(`<a href="${href}"${popup ? ' target="_blank"' : ""}>Sign in</a>`);
    }
    if (url.origin === provider && ["/authorize", "/replay"].includes(url.pathname)) {
      const state = url.searchParams.get("state") ?? stateToken(1);
      const denied = state === stateToken(4);
      return response(`
        <form method="post" action="${callback}">
          ${
            denied
              ? '<input type="hidden" name="error" value="access_denied"><input type="hidden" name="error_description" value="private-provider-detail">'
              : '<input type="hidden" name="code" value="single-use-code">'
          }
          <input type="hidden" name="state" value="${state}">
          ${state === stateToken(1) || denied ? `<input type="hidden" name="session_state" value="${sessionState}">` : ""}
          <button>Continue to application</button>
        </form>`);
    }
    if (url.href === callback) {
      expect(request.method).toBe("POST");
      expect(request.headers.origin).toBe(provider);
      expect(request.headers.authorization).toBeUndefined();
      const fields = Object.fromEntries(
        new URLSearchParams(Buffer.from(request.bodyBase64, "base64").toString()),
      );
      callbacks++;
      if (callbacks === 4) {
        expect(fields).toEqual({ error: "access_denied", state: stateToken(4) });
        return response("<h1>Sign-in cancelled</h1>", {}, 400);
      }
      expect(fields).toEqual({
        code: "single-use-code",
        state: stateToken(callbacks),
        ...(callbacks === 1 ? { session_state: sessionState } : {}),
      });
      return response(
        "",
        {
          location: "/account",
          "set-cookie": "rp_session=bound; Path=/; Secure; HttpOnly; SameSite=Lax",
        },
        303,
      );
    }
    if (url.origin === origin && url.pathname === "/account") {
      expect(request.headers.cookie).toContain("rp_session=bound");
      return response("<h1>Signed in</h1>");
    }
    throw new Error("unexpected fixture route");
  });
  try {
    const { page, state } = current;
    await page.goto(origin + "/login");
    await current.owner();
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect.poll(() => state.identity.summary()?.origin).toBe(provider);
    expect(current.requests.some((request) => request.url.startsWith(provider))).toBe(false);
    const pending = state.identity.pending!;
    state.identity.approve(pending.id, page);
    await page.goto(pending.target.href);
    await page.getByRole("button", { name: "Continue to application" }).click();
    await expect(page).toHaveURL(origin + "/account");
    await expect(page.getByRole("heading", { name: "Signed in" })).toBeVisible();
    expect(callbacks).toBe(1);
    // Replay from the same provider page is blocked before reaching the broker.
    await page.goto(provider + "/replay");
    await page.getByRole("button", { name: "Continue to application" }).click();
    expect(page.url()).toBe(provider + "/replay");
    expect(callbacks).toBe(1);

    await page.goto(repeatLogin);
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect.poll(() => state.identity.summary()?.origin).toBe(provider);
    expect(page.url()).toBe(repeatLogin);
    expect(current.requests.some((request) => request.url === authorization(2))).toBe(false);
    const retry = state.identity.pending!;
    state.identity.approve(retry.id, page);
    await page.goto(retry.target.href);
    await page.getByRole("button", { name: "Continue to application" }).click();
    await expect(page).toHaveURL(origin + "/account");
    expect(callbacks).toBe(2);

    // A link requesting a popup can use the controlled tab, even though this
    // IdP origin was already approved.
    await page.goto(popupLogin);
    const bounds = await page.getByRole("link", { name: "Sign in" }).boundingBox();
    expect(bounds).not.toBeNull();
    const href = await page.evaluate(browserIdentityLink, {
      x: bounds!.x + bounds!.width / 2,
      y: bounds!.y + bounds!.height / 2,
    });
    const target = new URL(href!);
    await page.getByRole("link", { name: "Sign in" }).focus();
    expect(await page.evaluate(browserIdentityLink, null)).toBe(href);
    expect(target.href).toBe(authorization(3));
    expect(state.identity.canStagePopupLink(origin, target)).toBe(true);
    expect(state.identity.requiresFormPostReview(origin, target, page)).toBe(true);
    const redirectId = randomUUID();
    state.identity.stage({ id: redirectId, sourceOrigin: origin, target });
    state.identity.approve(redirectId, page);
    await page.goto(target.href);
    await page.getByRole("button", { name: "Continue to application" }).click();
    await expect(page).toHaveURL(origin + "/account");
    expect(callbacks).toBe(3);
    expect(current.context.pages()).toEqual([page]);

    await page.goto(origin + "/login?attempt=4");
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect.poll(() => state.identity.summary()?.origin).toBe(provider);
    const cancelled = state.identity.pending!;
    state.identity.approve(cancelled.id, page);
    await page.goto(cancelled.target.href);
    await page.getByRole("button", { name: "Continue to application" }).click();
    await expect(page.getByRole("heading", { name: "Sign-in cancelled" })).toBeVisible();
    expect(callbacks).toBe(4);
  } finally {
    await current.context.close();
  }
});

test("a reviewed SAML POST returns to the same private browser session only once", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "The private network backstop uses Chromium CDP");
  const protocol = "urn:oasis:names:tc:SAML:2.0:protocol";
  const callback = origin + "/saml/acs";
  const id = "_original-fixture-request";
  const authorization = new URL(provider + "/sso");
  const relayState = "private-saml-session-fixture";
  const requestXml = `<samlp:AuthnRequest xmlns:samlp="${protocol}" Version="2.0" ID="${id}" Destination="${authorization.href}" AssertionConsumerServiceURL="${callback}" ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"/>`;
  authorization.searchParams.set("SAMLRequest", deflateRawSync(requestXml).toString("base64"));
  authorization.searchParams.set("RelayState", relayState);
  const samlResponse = (requestId: string) =>
    Buffer.from(
      `<samlp:Response xmlns:samlp="${protocol}" Version="2.0" InResponseTo="${requestId}" Destination="${callback}"/>`,
    ).toString("base64");
  const rightResponse = samlResponse(id);
  let callbacks = 0;
  const current = await fixture(browser, (request) => {
    const url = new URL(request.url);
    if (url.href === origin + "/login")
      return response(`<a href="${authorization.href.replaceAll("&", "&amp;")}">SAML sign-in</a>`);
    if (url.href === authorization.href || url.href === provider + "/retry")
      return response(`
        <form action="${callback}" method="post">
          <input type="hidden" name="SAMLResponse" value="${samlResponse("_wrong-request")}">
          <input type="hidden" name="RelayState" value="${relayState}">
          <button id="invalid">Send invalid response</button>
          <button id="valid" onclick="this.form.elements.namedItem('SAMLResponse').value='${rightResponse}'">Finish sign-in</button>
        </form>`);
    if (url.href === callback) {
      callbacks++;
      expect(request.method).toBe("POST");
      expect(request.headers.origin).toBe(provider);
      expect(request.headers.authorization).toBeUndefined();
      expect(request.headers["x-csrf-token"]).toBeUndefined();
      expect(
        Object.fromEntries(
          new URLSearchParams(Buffer.from(request.bodyBase64, "base64").toString()),
        ),
      ).toEqual({
        SAMLResponse: rightResponse,
        RelayState: relayState,
      });
      return response(
        "",
        {
          location: "/account",
          "set-cookie": "saml_session=bound; Path=/; Secure; HttpOnly; SameSite=Lax",
        },
        303,
      );
    }
    if (url.href === origin + "/account") {
      expect(request.headers.cookie).toContain("saml_session=bound");
      return response("<main><h1>Signed in with SAML</h1></main>");
    }
    throw new Error("unexpected fixture route");
  });
  try {
    const { page, state } = current;
    await page.goto(origin + "/login");
    await current.owner();
    await page.getByRole("link", { name: "SAML sign-in" }).click();
    await expect.poll(() => state.identity.summary()?.origin).toBe(provider);
    expect(current.requests.some((request) => request.url.startsWith(provider))).toBe(false);
    const pending = state.identity.pending!;
    state.identity.approve(pending.id, page);
    await page.goto(pending.target.href);
    await page.getByRole("button", { name: "Send invalid response" }).click();
    expect(callbacks).toBe(0);
    await page.getByRole("button", { name: "Finish sign-in" }).click();
    await expect(page.getByRole("heading", { name: "Signed in with SAML" })).toBeVisible();
    expect(callbacks).toBe(1);
    await page.goto(provider + "/retry");
    await page.getByRole("button", { name: "Finish sign-in" }).click();
    expect(callbacks).toBe(1);
    expect(page.url()).toBe(provider + "/retry");
  } finally {
    await current.context.close();
  }
});

test("an owner can review a script-opened sign-in in the same sandboxed tab", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Owner popup review uses Chromium CDP");
  const callback = new URL("/callback", origin);
  const stateToken = "browser-popup-fixture-state";
  const authorization = new URL("/authorize", provider);
  authorization.search = new URLSearchParams({
    response_type: "code",
    redirect_uri: callback.href,
    client_id: "fixture",
    state: stateToken,
  }).toString();
  callback.search = new URLSearchParams({ code: "fixture-code", state: stateToken }).toString();
  const current = await fixture(browser, (request) => {
    const url = new URL(request.url);
    if (url.href === `${origin}/login`)
      return response(
        `
        <button id="sign-in">Sign in</button><button id="other">Other window</button>
        <script>
          document.querySelector('#sign-in').onclick=()=>window.open(${JSON.stringify(authorization.href)}, 'sign-in');
          document.querySelector('#other').onclick=()=>window.open('${provider}/unrelated', '_blank');
        </script>
      `,
        { "set-cookie": "login_state=bound; Path=/; Secure; HttpOnly; SameSite=Lax" },
      );
    if (url.href === authorization.href) return response("", { location: callback.href }, 302);
    if (url.href === callback.href) {
      expect(request.headers.cookie).toContain("login_state=bound");
      return response("<h1>Private account</h1>", {
        "set-cookie": "account=private; Path=/; Secure; HttpOnly; SameSite=Lax",
      });
    }
    throw new Error("unexpected fixture destination");
  });
  try {
    const { page, state, context } = current;
    await page.goto(`${origin}/login`);
    await current.owner();
    const reviewed: string[] = [];
    const review = (url: string) => {
      const candidate = URL.parse(url);
      if (!candidate || !state.identity.canStagePopupLink(origin, candidate)) return;
      reviewed.push(candidate.href);
      state.identity.stage({ id: randomUUID(), sourceOrigin: origin, target: candidate });
    };
    const probe = await context.newCDPSession(page);
    await observeChatBrowserPopup(
      page,
      async () => {
        await probe.send("Runtime.evaluate", {
          expression: `window.open(${JSON.stringify(authorization.href)}, '_blank')`,
        });
      },
      review,
    );
    await probe.detach();
    expect(reviewed).toEqual([]);
    await observeChatBrowserPopup(
      page,
      () => page.getByRole("button", { name: "Other window" }).click(),
      review,
    );
    expect(reviewed).toEqual([]);
    await observeChatBrowserPopup(
      page,
      () => page.getByRole("button", { name: "Sign in" }).press("Enter"),
      review,
    );
    expect(reviewed).toEqual([authorization.href]);
    expect(state.identity.pending?.target.href).toBe(authorization.href);
    state.identity.clear();
    await observeChatBrowserPopup(
      page,
      () => page.getByRole("button", { name: "Sign in" }).click(),
      review,
    );
    expect(reviewed).toEqual([authorization.href, authorization.href]);
    expect(state.identity.pending?.target.href).toBe(authorization.href);
    expect(context.pages()).toEqual([page]);
    expect(current.requests.filter(({ url }) => url.startsWith(provider))).toHaveLength(0);
    expect(state.identity.allows(provider)).toBe(false);

    state.identity.approve(state.identity.pending!.id, page);
    await page.goto(authorization.href, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Private account" })).toBeVisible();
    expect(page.url()).toBe(callback.href);
    expect((await context.cookies(origin)).find(({ name }) => name === "account")?.value).toBe(
      "private",
    );
    expect(context.pages()).toEqual([page]);
  } finally {
    await current.context.close();
  }
});

test("native popup waits for approval and returns to its original Chat browser page", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium");
  const destination = new URL(provider + "/authorize");
  destination.search = new URLSearchParams({
    client_id: "chat-fixture",
    response_type: "code",
    redirect_uri: origin + "/callback",
    state: "native-popup-fixture-state",
  }).toString();
  const current = await fixture(
    browser,
    ({ url, method, bodyBase64 }) => {
      if (url === origin + "/exchange") {
        expect(method).toBe("POST");
        expect(JSON.parse(Buffer.from(bodyBase64, "base64").toString())).toEqual({
          code: "fixture-code",
        });
        return response("session created", {
          "set-cookie": "account=verified; Path=/; Secure; HttpOnly",
        });
      }
      if (url === destination.href) {
        return response(
          `<a href="/login/device">Sign in on another device</a>
          <button onclick='window.opener.postMessage("fixture-code", "${origin}")'>Finish</button>
          <script>window.addEventListener("message", event => {
            if (event.origin === "${origin}" && event.data === "session-created") window.close();
          });</script>`,
        );
      }
      return response(`<p id="status">Signed out</p>
      <button onclick='window.open(${JSON.stringify(destination.href)}, "chat-sign-in")'>Sign in</button>
      <script>window.addEventListener("message", async (event) => {
        if (event.origin !== "${provider}" || event.data !== "fixture-code") return;
        const response = await fetch("/exchange", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: event.data })
        });
        if (!response.ok) return;
        document.getElementById("status").textContent = "Signed in";
        event.source.postMessage("session-created", "${provider}");
      });</script>`);
    },
    true,
  );
  try {
    await current.page.goto(origin);
    await current.owner();
    const capture = async (id: string) => {
      const held: Page[] = [];
      await current.popupScope!.capture(
        current.page,
        () => current.page.getByRole("button", { name: "Sign in" }).click(),
        (candidate, target) => {
          expect(target.href).toBe(destination.href);
          expect(current.state.identity.canStagePopupLink(origin, target)).toBe(true);
          current.state.identity.stage({ id, sourceOrigin: origin, target });
          held.push(candidate);
          return true;
        },
      );
      expect(held).toHaveLength(1);
      return held[0]!;
    };

    const denied = await capture("denied");
    await denied.close();
    current.state.identity.clear();
    expect(current.requests.some(({ url }) => url === destination.href)).toBe(false);

    const popup = await capture("approved");
    expect(await popup.opener()).toBe(current.page);
    expect(current.requests.some(({ url }) => url === destination.href)).toBe(false);
    await sealChatBrowserNetwork(popup);
    expect(current.state.identity.deviceReviewId(popup, provider)).toBeUndefined();
    current.state.identity.approve("approved", popup);
    expect(current.state.identity.deviceReviewId(current.page, provider)).toBeUndefined();
    current.state.page = popup;
    current.state.popupCallback = { opener: current.page, popup, expiresAt: Date.now() + 5000 };
    popup.once("close", () => {
      current.state.page = current.page;
    });
    await popup.goto(destination.href);
    expect(current.state.identity.deviceReviewId(popup, new URL(popup.url()).origin)).toBe(
      "approved",
    );
    expect(await offeredDeviceLogin(popup, provider)).toBe("device");
    expect(current.requests.filter(({ url }) => url === destination.href)).toHaveLength(1);
    current.state.busy = false;
    await popup.getByRole("button", { name: "Finish" }).click();
    await expect(current.page.locator("#status")).toHaveText("Signed in");
    await expect.poll(() => current.state.page).toBe(current.page);
    expect(
      (await current.context.cookies(origin)).find(({ name }) => name === "account")?.value,
    ).toBe("verified");
  } finally {
    await current.context.close();
  }
});

test("an approved embedded identity frame authenticates without granting its origin to sibling frames", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium");
  const destination = new URL(provider + "/authorize");
  destination.search = new URLSearchParams({
    client_id: "embedded-fixture",
    response_type: "code",
    redirect_uri: origin + "/callback",
    state: "embedded-fixture-state",
  }).toString();
  const sibling = provider + "/unreviewed";
  const current = await fixture(
    browser,
    (request) => {
      if (request.url === destination.href) {
        return response(`<input type="password" aria-label="Password">
        <button onclick='fetch("/session", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: document.querySelector("input").value })
        }).then(r => { if (r.ok) parent.postMessage("signed-in", "${origin}") })'>Sign in</button>`);
      }
      if (request.url === provider + "/session") {
        expect(JSON.parse(Buffer.from(request.bodyBase64, "base64").toString())).toEqual({
          password: "fixture-only",
        });
        return response("signed in");
      }
      if (request.url === provider + "/check") {
        expect(request.headers.origin).toBe(origin);
        return response("verified", {
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
        });
      }
      return response(`<p id="status">Signed out</p>
      <button onclick='document.body.append(Object.assign(document.createElement("iframe"),{title:"Sign-in frame", src:${JSON.stringify(destination.href)}}))'>Open sign-in</button>
      <script>window.addEventListener("message", async event => {
        if (event.origin !== "${provider}" || event.data !== "signed-in") return;
        const result = await fetch("${provider}/check", { credentials: "include" });
        if (!result.ok) return;
        document.getElementById("status").textContent = "Signed in";
        document.querySelector('iframe[title="Sign-in frame"]').remove();
      });</script>`);
    },
    false,
    true,
  );
  try {
    await current.page.goto(origin);
    await current.owner();
    const unreviewedCors = await current.page.evaluate(
      (url) =>
        fetch(url, { credentials: "include" }).then(
          () => true,
          () => false,
        ),
      provider + "/check",
    );
    expect(unreviewedCors).toBe(false);
    expect(current.requests.some(({ url }) => url === provider + "/check")).toBe(false);
    await current.page.getByRole("button", { name: "Open sign-in" }).click();
    await expect.poll(() => current.state.identity.pending?.id).toBe("embedded-fixture");
    const approved = current.reviewedFrames.get("embedded-fixture")!;
    expect(current.requests.some(({ url }) => url === destination.href)).toBe(false);
    current.state.identity.approve("embedded-fixture", approved.frame);
    current.state.embeddedIdentity = {
      frame: approved.frame,
      ownerUrl: current.page.url(),
      origin: provider,
      entryUrl: approved.url.href,
    };
    await approved.frame.goto(approved.url.href);
    await current.page.evaluate(
      (src) => document.body.append(Object.assign(document.createElement("iframe"), { src })),
      sibling,
    );
    await expect(approved.frame.getByRole("button", { name: "Sign in" })).toBeVisible();
    current.state.privateInputPending = true;
    current.state.privateInputFrame = approved.frame;
    await approved.frame.getByLabel("Password").fill("fixture-only");
    await approved.frame.getByRole("button", { name: "Sign in" }).click();
    await expect(current.page.locator("#status")).toHaveText("Signed in");
    expect(current.requests.some(({ url }) => url === sibling)).toBe(false);
    expect(current.requests.some(({ url }) => url === provider + "/check")).toBe(true);
    expect(approved.frame.isDetached()).toBe(true);
  } finally {
    await current.context.close();
  }
});

test("a Turnstile-style challenge waits for owner approval and allows a safe handback after completion", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium");
  const challengeOrigin = "https://challenges.cloudflare.com";
  const loader = challengeOrigin + "/turnstile/v0/api.js";
  const widget = challengeOrigin + "/cdn-cgi/challenge-platform/fixture/frame";
  const current = await fixture(
    browser,
    (request) => {
      if (request.url === loader) {
        expect(request.headers.cookie).toBeUndefined();
        return response(
          `document.querySelector("button").onclick = () =>
          document.body.append(Object.assign(document.createElement("iframe"), { src: "${widget}" }));`,
          { "content-type": "application/javascript" },
        );
      }
      if (request.url === widget)
        return response(
          `<button onclick='parent.postMessage("fixture-token", "${origin}")'>Verify</button>`,
        );
      if (request.url === origin + "/account")
        return response(`<main><h1>Account overview</h1><p>Verified account content</p>
          <input type="hidden" value="fixture-token"><p hidden>private fixture state</p></main>`);
      return response(`<p id="status">Waiting</p><button>Open verification</button>
      <a href="/account" hidden>Continue to account</a>
      <script>
        window.addEventListener("message", event => {
          if (event.origin === "${challengeOrigin}" && event.data === "fixture-token") {
            document.getElementById("status").textContent = "Verified";
            document.querySelector("a").hidden = false;
          }
        });
      </script><script src="${loader}"></script>`);
    },
    false,
    true,
  );
  try {
    await current.page.goto(origin);
    await current.owner();
    await current.page.getByRole("button", { name: "Open verification" }).click();
    await expect.poll(() => current.state.identity.pending?.id).toBe("embedded-fixture");
    const { frame, url } = current.reviewedFrames.get("embedded-fixture")!;
    expect(current.requests.some((request) => request.url === widget)).toBe(false);
    current.state.identity.approve("embedded-fixture", frame);
    current.state.embeddedIdentity = {
      frame,
      ownerUrl: current.page.url(),
      origin: challengeOrigin,
      entryUrl: url.href,
      interactiveChallenge: true,
    };
    await frame.goto(widget);
    await expect(current.page.locator("#status")).toHaveText("Waiting");
    await frame.getByRole("button", { name: "Verify" }).click();
    await expect(current.page.locator("#status")).toHaveText("Verified");
    // A challenge document is never shared, even after the owner completes it.
    expect(current.page.frames()).toHaveLength(2);
    await current.page.getByRole("link", { name: "Continue to account" }).click();
    await expect(current.page).toHaveURL(origin + "/account");
    expect(current.page.frames()).toHaveLength(1);
    expect(current.state.identity.pending).toBeUndefined();
    const chatId = randomUUID();
    current.state.busy = false;
    expect(
      canResumeBrowserPage({
        actualChatId: chatId,
        chatId,
        origin,
        pageUrl: current.page.url(),
        takeover: current.state.takeover,
        busy: current.state.busy,
        sleeping: false,
        privateInputPending: Boolean(current.state.privateInputPending),
      }),
    ).toBe(true);
    expect(await current.page.locator(privateBrowserInput).filter({ visible: true }).count()).toBe(
      0,
    );
    current.abort();
    await setChatBrowserScripts(current.page, false);
    current.state.takeover = false;
    const evidence = await current.page.locator("body").evaluate(visibleBrowserPageText);
    expect(evidence).toContain("Verified account content");
    expect(evidence).not.toMatch(/fixture-token|private fixture state/);
  } finally {
    await current.context.close();
  }
});

test("pause suspends foreground timers and wake preserves read-only tabs", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Uses the Chromium lifecycle protocol");
  await page.setContent(`<input value="keep"><script>
    let ticks = 0;
    setInterval(() => { document.title = String(++ticks); }, 20);
  </script>`);
  const title = () => page.title();
  await expect.poll(title).toMatch(/^\d+$/);
  await transitionChatPage(page, "frozen");
  const stopped = await title();
  await new Promise((resolve) => setTimeout(resolve, 250));
  await transitionChatPage(page, "active");
  expect(Number(await title()) - Number(stopped)).toBeLessThan(8);
  await expect.poll(title).not.toBe(stopped);
  await expect(page.locator("input")).toHaveValue("keep");
  await setChatBrowserScripts(page, false);
  await transitionChatPage(page, "frozen");
  await transitionChatPage(page, "active");
  const locked = await title();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(await title()).toBe(locked);
});
