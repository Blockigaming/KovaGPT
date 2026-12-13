import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { deviceLoginDestination, offeredDeviceLogin } from "../../src/lib/chat-browser-passkey";
import {
  createChatBrowserNetwork,
  restrictChatBrowserTransports,
  sealChatBrowserNetwork,
  type BrowserNetworkState,
} from "../../src/lib/chat-browser-network";
import { createBrowserIdentityScope } from "../../src/lib/chat-browser-identity";
import { canResumeBrowserPage, visibleBrowserPageText } from "../../src/lib/chat-browser-resume";

const rpID = "application.net";
const origin = "https://" + rpID;
const destination = origin + "/login/passkey/device";

test("device sign-in never forwards a website-supplied URL, nested frame, or query", async ({
  page,
}) => {
  for (const invalid of [
    undefined,
    "http://application.net",
    "https://user@application.net",
    origin + ":8443",
    origin + "/login",
    origin + "?state=secret",
    "https://localhost",
    "https://127.0.0.1",
  ])
    for (const kind of ["local", "passkey"] as const)
      expect(deviceLoginDestination(invalid, kind)).toBeUndefined();
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<main>Sign in</main>" }),
  );
  await page.goto(origin);
  const link = (url: string) => `<a rel="kova-passkey-device" href="${url}">Device</a>`;
  for (const html of [
    link(destination + "?state=secret"),
    link(destination + "#token"),
    link("https://elsewhere.net/login/passkey/device"),
    link(destination).repeat(2),
    '<a href="/activate">Activate</a>',
    '<a href="https://elsewhere.net/login/device">Sign in on another device</a>',
    '<a href="/login/device?code=secret">Sign in on another device</a>',
    '<a href="/activate#secret">Link this device</a>',
    `<div hidden>${link(destination)}</div>`,
    `<iframe srcdoc='${link(destination)}'></iframe>`,
  ]) {
    await page.setContent(html);
    expect(await offeredDeviceLogin(page, origin)).toBeUndefined();
  }
  for (const [path, kind] of [
    ["/activate", "activate"],
    ["/login/device", "device"],
  ] as const) {
    await page.setContent(`<a href="${path}">Sign in on another device</a>`);
    expect(await offeredDeviceLogin(page, origin)).toBe(kind);
    expect(deviceLoginDestination(origin, kind)).toBe(origin + path);
  }
  await page.setContent(link(destination));
  expect(await offeredDeviceLogin(page, origin)).toBe("passkey");
  expect(await offeredDeviceLogin(page, "https://elsewhere.net")).toBeUndefined();
});

test("the takeover button opens a separate tab with no opener or chat referrer", async ({
  page,
  context,
}) => {
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { CloudBrowserDeviceLogin } from "./src/components/CloudBrowserDeviceLogin";
        createRoot(document.getElementById("root")).render(<>
          <CloudBrowserDeviceLogin kind="passkey" siteOrigin="${origin}" hostname="elsewhere.net" />
          <CloudBrowserDeviceLogin kind="passkey" siteOrigin="${origin}" hostname="${rpID}" onRefresh={() => { document.body.dataset.refreshed = "yes"; }} />
          <CloudBrowserDeviceLogin kind="device" siteOrigin="https://identity-provider.net" hostname="${rpID}" reviewId="active" approvedProvider={{id:"old",origin:"https://identity-provider.net"}} />
          <CloudBrowserDeviceLogin kind="device" siteOrigin="https://elsewhere.net" hostname="${rpID}" reviewId="active" approvedProvider={{id:"active",origin:"https://identity-provider.net"}} />
          <CloudBrowserDeviceLogin kind="device" siteOrigin="https://identity-provider.net" hostname="${rpID}" reviewId="active" approvedProvider={{id:"active",origin:"https://identity-provider.net"}} />
          <CloudBrowserDeviceLogin kind="local" siteOrigin="https://webauthn.io" hostname="webauthn.io" />
        </>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform: "browser",
  });
  const chat = "https://chat.example.net/c/private-chat";
  await context.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: route.request().url() === chat ? '<div id="root"></div>' : "<main>Provider</main>",
    }),
  );
  await page.goto(chat);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect(page.getByRole("link", { name: "Use a passkey" })).toHaveCount(1);
  const reviewed = page.getByRole("link", { name: "Sign in on this device", exact: true });
  await expect(reviewed).toHaveCount(1);
  await expect(reviewed).toHaveAttribute("href", "https://identity-provider.net/login/device");
  await page.getByRole("button", { name: "Check sign-in" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-refreshed", "yes");
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Use a passkey" }).click();
  const provider = await opened;
  await expect(provider).toHaveURL(destination);
  await expect(provider.getByRole("main")).toHaveText("Provider");
  expect(await provider.evaluate(() => [window.opener === null, document.referrer])).toEqual([
    true,
    "",
  ]);
  await expect(page).toHaveURL(chat);
  await provider.close();
  await page.getByText("Use a passkey on this device", { exact: true }).click();
  await expect(page.getByText(/won’t sign in the cloud tab/)).toBeVisible();
  const localTab = context.waitForEvent("page");
  await page.getByRole("link", { name: "Open site on this device" }).click();
  const local = await localTab;
  await expect(local).toHaveURL("https://webauthn.io/");
  await expect(local.getByRole("main")).toHaveText("Provider");
  expect(await local.evaluate(() => [window.opener === null, document.referrer])).toEqual([
    true,
    "",
  ]);
  await expect(page).toHaveURL(chat);
});

test("a provider verifies a device passkey before the original cloud session resumes", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Uses Chromium's test authenticator");
  const local = await browser.newContext();
  const cloud = await browser.newContext({ offline: true, serviceWorkers: "block" });
  try {
    const device = await local.newPage();
    const cdp = await local.newCDPSession(device);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await local.route(origin + "/register", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main>Register</main>" }),
    );
    await device.goto(origin + "/register");
    const registration = await generateRegistrationOptions({
      rpName: "Fixture",
      rpID,
      userName: "fixture",
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const created = await device.evaluate(async (options) => {
      const key = await navigator.credentials.create({
        publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
      });
      return (key as PublicKeyCredential).toJSON();
    }, registration);
    const enrollment = await verifyRegistrationResponse({
      response: created as Parameters<typeof verifyRegistrationResponse>[0]["response"],
      expectedChallenge: registration.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    const credential = enrollment.registrationInfo!.credential;

    // The fixture provider keeps the pending session and performs the pairing.
    // No WebAuthn messages or approval codes enter the Kova control channel.
    const session = randomUUID();
    let pairing = randomUUID().slice(0, 8);
    let expired = false;
    let attempts = 0;
    let approved = false;
    const remote = await cloud.newPage();
    await cloud.addInitScript(restrictChatBrowserTransports);
    await sealChatBrowserNetwork(remote);
    const state: BrowserNetworkState = {
      origin,
      page: remote,
      identity: createBrowserIdentityScope(origin),
      loading: true,
      takeover: false,
      privateAuth: false,
      busy: true,
    };
    const controller = new AbortController();
    const requests: string[] = [];
    await cloud.route(
      "**/*",
      createChatBrowserNetwork({
        state: () => state,
        signal: () => controller.signal,
        authorizeDestination: async () => {},
        didSubmit: () => {},
        exchange: async (request) => {
          requests.push(request.url);
          const signedIn = approved && request.headers.cookie === "pending=" + session;
          const body = signedIn
            ? "<main>Signed in to fixture</main>"
            : `<main>Pair ${pairing}<a rel="kova-passkey-device" href="/login/passkey/device">Use device</a></main>`;
          return {
            status: 200,
            headers: {
              "content-type": "text/html",
              "set-cookie": "pending=" + session + "; Path=/; Secure; HttpOnly; SameSite=Strict",
            },
            bodyBase64: Buffer.from(body).toString("base64"),
          };
        },
      }),
    );
    await remote.goto(origin + "/login");
    Object.assign(state, { loading: false, takeover: true, privateAuth: true });
    expect(await offeredDeviceLogin(remote, origin)).toBe("passkey");
    const canShare = () =>
      canResumeBrowserPage({
        actualChatId: "chat",
        chatId: "chat",
        origin,
        pageUrl: remote.url(),
        takeover: true,
        busy: false,
        sleeping: false,
        privateInputPending: false,
      });
    expect(canShare()).toBe(false);
    const newChallenge = () =>
      generateAuthenticationOptions({
        rpID,
        userVerification: "required",
        allowCredentials: [{ id: credential.id }],
      });
    let challenge = await newChallenge();
    let consumed = false;
    await local.route(destination, async (route) => {
      const request = route.request();
      if (request.method() === "GET")
        return route.fulfill({
          contentType: "text/html",
          body: `
        <label>Session <input></label><button>Approve with passkey</button><button id="cancel">Cancel passkey</button><output></output>
        <script>
          async function confirm(signal) {
            try {
            const publicKey=PublicKeyCredential.parseRequestOptionsFromJSON(${JSON.stringify(challenge)});
            const key=await navigator.credentials.get({publicKey, signal});
            const res=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},
              body:JSON.stringify({session:document.querySelector("input").value,assertion:key.toJSON()})});
            document.querySelector("output").textContent=await res.text();
            } catch (error) {
              document.querySelector("output").textContent=error.name === "AbortError" ? "Cancelled" : "Failed";
            }
          }
          document.querySelector("button").onclick=()=>confirm();
          document.querySelector("#cancel").onclick=()=>confirm(AbortSignal.abort());
        </script>`,
        });
      const body = request.postDataJSON();
      attempts++;
      if (consumed || expired || body.session !== pairing)
        return route.fulfill({ status: 403, body: "Not approved" });
      consumed = true;
      const result = await verifyAuthenticationResponse({
        response: body.assertion,
        expectedOrigin: origin,
        expectedRPID: rpID,
        expectedChallenge: challenge.challenge,
        credential,
        requireUserVerification: true,
      });
      // The same signed assertion must fail verification for another origin.
      await expect(
        verifyAuthenticationResponse({
          response: body.assertion,
          expectedOrigin: "https://elsewhere.net",
          expectedRPID: rpID,
          expectedChallenge: challenge.challenge,
          credential,
          requireUserVerification: true,
        }),
      ).rejects.toThrow(/origin/i);
      approved = result.verified && result.authenticationInfo.userVerified;
      return route.fulfill({ body: approved ? "Approved" : "Not approved" });
    });
    await device.goto(deviceLoginDestination(origin, "passkey")!);
    expect(await local.cookies()).toEqual([]);
    const approve = device.getByRole("button", { name: "Approve with passkey" });
    await device.getByLabel("Session").fill(pairing);
    await device.getByRole("button", { name: "Cancel passkey" }).click();
    await expect(device.locator("output")).toHaveText("Cancelled");
    expect(attempts).toBe(0);
    expect(approved).toBe(false);
    await device.getByLabel("Session").fill("wrong-session");
    await approve.click();
    await expect(device.locator("output")).toHaveText("Not approved");
    await remote.reload();
    expect(await offeredDeviceLogin(remote, origin)).toBe("passkey");
    expired = true;
    await device.getByLabel("Session").fill(pairing);
    await approve.click();
    await expect.poll(() => attempts).toBe(2);
    await expect(device.locator("output")).toHaveText("Not approved");
    expect(approved).toBe(false);
    expect(canShare()).toBe(false);
    // A fresh provider request supplies a new pairing code and WebAuthn challenge.
    const oldPairing = pairing;
    pairing = randomUUID().slice(0, 8);
    challenge = await newChallenge();
    expired = false;
    await device.reload();
    await device.getByLabel("Session").fill(oldPairing);
    await approve.click();
    await expect(device.locator("output")).toHaveText("Not approved");
    await remote.reload();
    const shown = await remote.locator("main").innerText();
    await device.getByLabel("Session").fill(shown.slice(5, 13));
    await approve.click();
    await expect(device.locator("output")).toHaveText("Approved");
    await approve.click();
    await expect(device.locator("output")).toHaveText("Not approved");
    await remote.goto(origin + "/account");
    expect(await offeredDeviceLogin(remote, origin)).toBeUndefined();
    expect(canShare()).toBe(true);
    expect(await remote.locator("body").evaluate(visibleBrowserPageText)).toBe(
      "Signed in to fixture",
    );
    expect(requests).toEqual([
      origin + "/login",
      origin + "/login",
      origin + "/login",
      origin + "/account",
    ]);
  } finally {
    await local.close();
    await cloud.close();
  }
});
