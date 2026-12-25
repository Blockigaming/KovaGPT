import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
  type TestInfo,
} from "@playwright/test";
import { waitForKovaHydration } from "../e2e/hydration";

// Every main page people use in the app, in every theme, contrast mode and
// signed-in state, on every screen and zoom level the config lists. Marketing
// and about pages are out of scope. Fixture runs use only synthetic account
// data; live runs read the deployed site signed out and change nothing.
const target = process.env.KOVA_MAIN_PAGES_TARGET ?? "fixture";
const live = target === "live";
// The synthetic review account, project and chat from tests/e2e fixtures. The
// fixtures read the local build, so live runs never import them; fixture runs
// check below that these ids still match.
const owner = "22222222-2222-4222-8222-222222222222";
const reviewProjectId = "33333333-3333-4333-8333-333333333333";
const chatA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const liveOrigin = new URL(process.env.KOVA_MAIN_PAGES_LIVE_URL ?? "https://kovagpt.com").origin;
// The fixtures and the review server read the local build when they load, so
// live runs, which have no build, never load them. Fixture runs load them
// once here, before any test starts, rather than part way through a test.
const local = live
  ? null
  : {
      core: await import("../e2e/core-app-fixture"),
      app: await import("../e2e/actual-app-fixture"),
      functions: await import("../e2e/server-function-fixture"),
      review: await import("./review-server"),
    };

type Theme = "dark" | "light" | "system-dark" | "system-light";
type Contrast = "standard" | "app-high" | "more" | "forced";
type State = "signed-in" | "signed-out";
type Surface = {
  name: string;
  path: string;
  states: State[];
  // Stands in for the server answers a state needs, before the page loads.
  serve?: (page: Page) => Promise<void>;
  // Opens a state that has no address of its own.
  open?: (page: Page) => Promise<void>;
  // The state rests on stand-in server answers, so only the local build runs it.
  // Live runs never fill in or send a form on the deployed site.
  mocked?: boolean;
  // The state is the page's own loading view, so the check doesn't wait it out.
  loading?: boolean;
  // A console error the page logs on purpose in this state, like a refused sign-in.
  expectedError?: RegExp;
  // A message a control shows on purpose here, like a sign-in the review's
  // made-up account can't pass. It is noted with the control, not reported.
  expectedProblem?: RegExp;
};

const SETTINGS_SECTIONS = [
  "profile",
  "appearance",
  "responses",
  "notifications",
  "connections",
  "cloud-browser",
  "privacy",
  "usage",
  "billing",
  "memory",
  "security",
  "storage",
  "shortcuts",
  "email",
  "parental",
  "report",
  "help",
  "about",
  "location",
  "family",
];

// Signed-out states that need a typed address or an answer from the server use
// these stand-ins. example.com is reserved for examples, so nothing reaches a
// real person.
const reviewerEmail = "reviewer@example.com";
const accountPage = `/auth?email=${encodeURIComponent(reviewerEmail)}`;

// In WebKit a filled password has come back empty, most likely because the
// site hides the form while it checks the account again on window focus.
// Type the password until the field keeps it.
async function typePassword(page: Page, value: string) {
  const password = page.getByLabel("Password", { exact: true });
  await expect(async () => {
    await password.fill(value);
    await expect(password).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  return password;
}

const sharedChatPath = `/share/${"1234abcd".repeat(8)}`;
// A recovery link carries a session in its address. This one belongs to the
// synthetic review account and expires in 2100, so the page accepts it.
const recoveryToken = [
  { alg: "HS256", typ: "JWT" },
  {
    sub: owner,
    aud: "authenticated",
    role: "authenticated",
    email: reviewerEmail,
    exp: 4102444800,
  },
]
  .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
  .concat("review-signature")
  .join(".");
const recoveryLink = `/reset-password#access_token=${recoveryToken}&refresh_token=review-refresh&type=recovery`;

// The sign-in service checks the link's session by looking up its account.
function serveRecoveryAccount(page: Page) {
  return answer(page, "**/auth/v1/user", 200, {
    id: owner,
    aud: "authenticated",
    role: "authenticated",
    email: reviewerEmail,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: "2026-01-01T00:00:00.000Z",
  });
}

async function answer(page: Page, url: string, status: number, json: unknown) {
  await page.route(url, (route) => route.fulfill({ status, json }));
}

// The sign-in service as a visitor with no account meets it: a sign-in link,
// a reset link and a new account are sent by email, and a password is refused.
// Fixture runs only: the deployed site keeps its own sign-in service.
async function answerAsSignInService(page: Page) {
  if (live) return;
  await answer(page, "**/auth/v1/otp**", 200, {});
  await answer(page, "**/auth/v1/recover**", 200, {});
  await answer(page, "**/auth/v1/token**", 400, {
    error: "invalid_grant",
    error_description: "Invalid login credentials",
  });
  await answer(page, "**/auth/v1/signup**", 200, {
    id: "0f1e2d3c-4b5a-4968-8776-655443322110",
    aud: "authenticated",
    role: "",
    email: reviewerEmail,
    confirmation_sent_at: "2026-10-16T10:00:00Z",
    created_at: "2026-10-16T10:00:00Z",
    updated_at: "2026-10-16T10:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [],
  });
}

export const SURFACES: Surface[] = [
  { name: "chat with history", path: "/", states: ["signed-in"] },
  // Chat needs an account: a signed-out visitor to any app page gets the
  // welcome page (AppAccountGate), which "library" and the rest cover.
  {
    name: "new chat",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      // Phones keep New chat inside the navigation drawer.
      await (await sidebarControl(page, "New chat")).click();
      await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeVisible();
    },
  },
  {
    name: "temporary chat",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      // Phones and tablets offer it only before a chat starts.
      const start = page
        .getByRole("button", { name: "Start temporary chat", exact: true })
        .filter({ visible: true });
      if (!(await start.count())) await (await sidebarControl(page, "New chat")).click();
      await start.first().click();
      // The button asks which context to use before the chat starts. The
      // composer behind that dialog showed only while its code was loading.
      await expect(
        page.getByRole("dialog", { name: "Start a temporary chat", exact: true }),
      ).toBeVisible();
    },
  },
  {
    name: "account menu",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      await (await sidebarControl(page, "Account menu")).click();
      await expect(page.getByRole("menu").filter({ visible: true })).toBeVisible();
    },
  },
  {
    name: "account help menu",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      await (await sidebarControl(page, "Account menu")).click();
      await page.getByRole("menuitem", { name: "Help", exact: true }).click();
      // Wide screens open a second menu; touch screens open the Help Center.
      await expect(
        page
          .getByRole("menu")
          .filter({ visible: true })
          .nth(1)
          .or(page.getByRole("heading", { name: "Help Center", level: 1 }))
          .first(),
      ).toBeVisible();
    },
  },
  {
    name: "sidebar more",
    path: "/",
    states: ["signed-in"],
    open: openSidebarMore,
  },
  {
    name: "chat search",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      await (await sidebarControl(page, "Search chats")).click();
      await expect(page.getByRole("button", { name: "Close chat search" })).toBeVisible();
    },
  },
  {
    name: "chat options",
    path: "/",
    states: ["signed-in"],
    open: openChatOptions,
  },
  {
    name: "rename chat",
    path: "/",
    states: ["signed-in"],
    mocked: true,
    open: async (page) => {
      await openChatOptions(page);
      await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
      await expect(page.getByRole("button", { name: "Close rename chat" })).toBeVisible();
    },
  },
  {
    name: "share chat",
    path: "/",
    states: ["signed-in"],
    mocked: true,
    serve: (page) =>
      answer(page, "**/api/chat-share", 200, {
        id: "share-fixture",
        path: `/share/${"a".repeat(64)}`,
        expiresAt: "2027-01-19T00:00:00.000Z",
      }),
    open: async (page) => {
      await openChatOptions(page);
      await page.getByRole("menuitem", { name: "Share", exact: true }).click();
      // Share copies the link at once and says so. When the browser refuses the
      // copy, the dialog stays open with the link to copy by hand.
      await expect(
        page
          .getByRole("dialog")
          .filter({ visible: true })
          .or(page.getByText("Public link copied", { exact: true }).filter({ visible: true }))
          .first(),
      ).toBeVisible();
    },
  },
  {
    name: "response effort",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      // The composer offers a response effort menu, a model and effort menu, or
      // for some plans a Thinking switch; open whichever this screen shows.
      const menu = page
        .getByRole("button", { name: /^Choose (?:response effort:|model and effort,)/ })
        .filter({ visible: true });
      const thinking = page
        .getByRole("button", { name: "Thinking", exact: true })
        .filter({ visible: true });
      // The menu can take the Thinking switch's place once the plan loads, so
      // act on whichever control still shows.
      await expect(menu.or(thinking).first()).toBeVisible();
      await expect(async () => {
        if (await menu.count()) {
          await menu.first().click({ timeout: 2_000 });
          await expect(page.getByRole("dialog").filter({ visible: true })).toBeVisible({
            timeout: 2_000,
          });
          return;
        }
        if ((await thinking.first().getAttribute("aria-pressed", { timeout: 2_000 })) !== "true")
          await thinking.first().click({ timeout: 2_000 });
        await expect(thinking.first()).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
      }).toPass({ timeout: 15_000 });
    },
  },
  {
    name: "customize sidebar",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      // The collapsed rail has its own button; the open sidebar keeps it under More.
      const rail = page.getByRole("button", { name: "Customize sidebar", exact: true });
      if (await rail.first().isVisible()) await rail.first().click();
      else {
        await openSidebarMore(page);
        await page.locator(".kova-sidebar-more-disclosure").getByText("Customize sidebar").click();
      }
      await expect(page.getByRole("heading", { name: "Customize sidebar" })).toBeVisible();
    },
  },
  {
    name: "composer tools",
    path: "/",
    states: ["signed-in"],
    open: async (page) => {
      await page.getByRole("button", { name: "Attach", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Attach files and tools" })).toBeVisible();
    },
  },
  {
    name: "new project",
    path: "/projects?new=1",
    states: ["signed-in"],
    open: async (page) => {
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  { name: "library", path: "/library", states: ["signed-in", "signed-out"] },
  { name: "projects", path: "/projects", states: ["signed-in", "signed-out"] },
  { name: "project", path: `/projects/${reviewProjectId}`, states: ["signed-in"] },
  {
    name: "project chat",
    path: `/projects/${reviewProjectId}/chat/${chatA}`,
    states: ["signed-in"],
  },
  { name: "scheduled tasks", path: "/scheduled-tasks", states: ["signed-in", "signed-out"] },
  { name: "connections", path: "/apps", states: ["signed-in", "signed-out"] },
  { name: "files", path: "/files", states: ["signed-in", "signed-out"] },
  ...SETTINGS_SECTIONS.map((section): Surface => ({
    name: `settings ${section}`,
    path: `/settings/${section}`,
    states: ["signed-in"],
  })),
  { name: "log in", path: "/login", states: ["signed-out"] },
  { name: "sign up", path: "/signup", states: ["signed-out"] },
  { name: "reset password", path: "/reset-password", states: ["signed-out"] },
  {
    name: "missing shared chat",
    path: "/share/00000000-0000-4000-8000-000000000000",
    states: ["signed-out"],
  },
  // Every state of the signed-out welcome page that "library" and the rest show.
  { name: "home", path: "/", states: ["signed-out"] },
  {
    name: "home email error",
    path: "/",
    states: ["signed-out"],
    open: async (page) => {
      const email = page.locator("#public-sign-in-email");
      await email.fill("reviewer@");
      await email.blur();
      await expect(
        page.getByRole("alert").filter({ hasText: "Enter a valid email" }),
      ).toBeVisible();
    },
  },
  // The account page a visitor reaches after typing an email on the welcome page.
  {
    name: "account log in",
    path: accountPage,
    states: ["signed-out"],
    serve: answerAsSignInService,
    // The review's email has no account, so its password is refused, as it
    // would be for anyone who isn't signed up.
    expectedProblem: /^shows an error: "That email and password could not be verified\."$/,
    expectedError: /\[KovaAuth\] Password authentication was rejected/,
  },
  {
    name: "account sign up",
    path: `${accountPage}&mode=sign-up`,
    states: ["signed-out"],
    serve: answerAsSignInService,
  },
  {
    name: "account password shown",
    path: accountPage,
    states: ["signed-out"],
    open: async (page) => {
      await typePassword(page, "review password 1");
      await page.getByRole("button", { name: "Show password", exact: true }).click();
      await expect(page.getByRole("button", { name: "Hide password", exact: true })).toBeVisible();
    },
  },
  {
    name: "account password too short",
    path: accountPage,
    states: ["signed-out"],
    open: async (page) => {
      const password = await typePassword(page, "short");
      await password.blur();
      await expect(password).toHaveAttribute("aria-invalid", "true");
    },
  },
  {
    name: "account edit email",
    path: accountPage,
    states: ["signed-out"],
    open: async (page) => {
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Email address" })).toBeEditable();
    },
  },
  {
    name: "account forgot password",
    path: accountPage,
    states: ["signed-out"],
    open: async (page) => {
      await page.getByRole("button", { name: "Forgot password?", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Reset your password" })).toBeVisible();
    },
  },
  {
    name: "account reset link sent",
    path: accountPage,
    states: ["signed-out"],
    mocked: true,
    open: async (page) => {
      await answer(page, "**/auth/v1/recover**", 200, {});
      await page.getByRole("button", { name: "Forgot password?", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Reset your password" });
      await dialog.getByRole("button", { name: "Send reset link", exact: true }).click();
      await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    },
  },
  {
    name: "account log in refused",
    path: accountPage,
    states: ["signed-out"],
    mocked: true,
    open: async (page) => {
      // The site signs in through one of two services; both refuse here.
      await answer(page, "**/auth/v1/token**", 400, {
        error: "invalid_grant",
        error_description: "Invalid login credentials",
      });
      await answer(page, "**/api/auth/login", 401, {
        error: "That email and password could not be verified.",
      });
      await typePassword(page, "review password 1");
      await page.getByRole("button", { name: "Log in", exact: true }).click();
      await expect(page.getByText("could not be verified")).toBeVisible();
    },
    expectedError: /\[KovaAuth\] Password authentication was rejected/,
  },
  {
    name: "account email sent",
    path: accountPage,
    states: ["signed-out"],
    mocked: true,
    open: async (page) => {
      // Depending on the sign-in service, the page emails a sign-in link or a
      // new verification email. Both then wait before another can be sent.
      await answer(page, "**/auth/v1/otp**", 200, {});
      await answer(page, "**/api/auth/verify/resend", 200, {});
      const link = page.getByRole("button", { name: "Email me a link instead", exact: true });
      const resend = page.getByRole("button", { name: "Resend verification email", exact: true });
      // Wait for whichever button this sign-in service shows before choosing.
      await expect(link.or(resend).first()).toBeVisible();
      if (await link.isVisible()) await link.click();
      else await resend.click();
      await expect(page.getByRole("button", { name: /^Retry in \d+s/ })).toBeVisible();
    },
  },
  {
    name: "account two-step code",
    path: `${accountPage}&google_mfa=1`,
    states: ["signed-out"],
    open: async (page) => {
      await expect(page.getByRole("textbox", { name: "Authenticator code" })).toBeVisible();
    },
  },
  {
    name: "account recovery code",
    path: `${accountPage}&google_mfa=1`,
    states: ["signed-out"],
    open: async (page) => {
      await page.getByRole("button", { name: "Use a recovery code", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Recovery code" })).toBeVisible();
    },
  },
  {
    name: "reset password form",
    path: recoveryLink,
    states: ["signed-out"],
    mocked: true,
    serve: serveRecoveryAccount,
    open: async (page) => {
      await expect(page.getByLabel("New password")).toBeVisible();
    },
  },
  {
    name: "reset password mismatch",
    path: recoveryLink,
    states: ["signed-out"],
    mocked: true,
    serve: serveRecoveryAccount,
    open: async (page) => {
      await page.getByLabel("New password").fill("review password 1");
      await page.getByLabel("Confirm password").fill("review password 2");
      await page.getByRole("button", { name: "Update password", exact: true }).click();
      await expect(page.getByText("Passwords don't match.")).toBeVisible();
    },
  },
  {
    name: "shared chat",
    path: sharedChatPath,
    states: ["signed-out"],
    mocked: true,
    serve: (page) =>
      answer(page, "**/api/chat-share/**", 200, {
        title: "Planning a science fair project",
        snapshot: {
          messages: [
            { role: "user", content: "Help me plan a science fair project about plant growth." },
            {
              role: "assistant",
              content:
                "Grow three groups of bean plants under different light: full sun, shade, and a desk lamp. Measure each plant every two days and record the heights in a table. Source: https://example.com/a-very-long-reference-address-that-must-wrap-on-small-screens-without-panning",
            },
          ],
        },
      }),
    open: async (page) => {
      await expect(
        page.getByRole("heading", { name: "Planning a science fair project" }),
      ).toBeVisible();
    },
  },
  {
    name: "shared chat loading",
    path: sharedChatPath,
    states: ["signed-out"],
    mocked: true,
    loading: true,
    // The answer never comes, so the page stays on its loading view.
    serve: (page) => page.route("**/api/chat-share/**", () => {}),
    open: async (page) => {
      await expect(
        page.getByRole("status").filter({ hasText: "Loading shared conversation" }),
      ).toBeVisible();
    },
  },
];

// The agreed scope (Dec 21): every browser on a desktop, a phone and a
// tablet, in dark and light, on every main page signed in and out. Contrast
// modes, the device's own color setting, zoom and other sizes are left out.
const THEMES: Theme[] = ["dark", "light"];
const CONTRASTS: Contrast[] = ["standard"];
const LIVE_THEMES: Theme[] = ["dark", "light"];

// Phones keep the sidebar in a drawer, so open it when a sidebar control is
// out of view, then hand back the visible control.
async function sidebarControl(page: Page, name: string) {
  const control = page.getByRole("button", { name, exact: true }).filter({ visible: true });
  await revealInSidebar(page, control);
  return control.first();
}

// Opens the sample chat's options menu. When the menu doesn't show, say what the
// page looked like, so a run shows why.
async function openChatOptions(page: Page) {
  const trigger = await sidebarControl(page, "Options for Composer review chat");
  // Record what the press does, so a menu that doesn't show can be explained.
  await trigger.evaluate((button) => {
    const log: string[] = [];
    const start = performance.now();
    const note = (text: string) => log.push(`${Math.round(performance.now() - start)}ms ${text}`);
    (window as unknown as { kovaMenuLog: string[] }).kovaMenuLog = log;
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "touchstart"])
      document.addEventListener(
        type,
        (event) => {
          const target = event.target instanceof Element ? event.target : null;
          const kind = event instanceof PointerEvent ? ` ${event.pointerType}` : "";
          note(
            `${type}${kind} on ${target?.getAttribute("aria-label") ?? target?.tagName.toLowerCase()}${event.defaultPrevented ? " prevented" : ""}`,
          );
        },
        { capture: true },
      );
    new MutationObserver(() => note(`trigger state=${button.getAttribute("data-state")}`)).observe(
      button,
      { attributes: true, attributeFilter: ["data-state"] },
    );
    new MutationObserver(() =>
      note(`menus ${document.querySelectorAll('[role="menu"]').length}`),
    ).observe(document.body, { childList: true });
  });
  await trigger.click();
  const menu = page.getByRole("menu").filter({ visible: true });
  try {
    await expect(menu).toBeVisible({ timeout: 5_000 });
  } catch (error) {
    const seen = await page
      .evaluate((name) => {
        const button = document.querySelector(`[aria-label="${name}"]`);
        const shown = (element: Element | null) => {
          if (!element) return "missing";
          const box = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return `${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)} ${style.visibility}`;
        };
        const menus = Array.from(document.querySelectorAll('[role="menu"]')).map((element) => {
          const style = getComputedStyle(element);
          return `${element.getAttribute("data-state")} ${style.visibility} ${style.opacity} ${shown(element)}`;
        });
        const active = document.activeElement;
        const sidebar = document.querySelector(".kova-sidebar");
        return [
          `trigger ${shown(button)} expanded=${button?.getAttribute("aria-expanded")} state=${button?.getAttribute("data-state")}`,
          `menus [${menus.join("; ")}]`,
          `focus ${active?.tagName.toLowerCase()} "${active?.getAttribute("aria-label") ?? ""}"`,
          `sidebar ${sidebar?.getAttribute("data-state") ?? "none"} ${shown(sidebar)}`,
          `path ${location.pathname}${location.search}`,
          `events [${((window as unknown as { kovaMenuLog?: string[] }).kovaMenuLog ?? []).slice(0, 30).join("; ")}]`,
        ].join(", ");
      }, "Options for Composer review chat")
      .catch(() => "a page that could not be read");
    throw new Error(`the chat options menu did not show after one press: ${seen}`, {
      cause: error,
    });
  }
}

async function openSidebarMore(page: Page) {
  const more = page.locator(".kova-sidebar-more-disclosure summary").filter({ visible: true });
  await revealInSidebar(page, more);
  await more.first().click();
  await expect(page.locator(".kova-sidebar-more-disclosure")).toHaveAttribute("open", "");
}

// Waits until the control or a way to open the sidebar shows, since the sidebar
// can still be drawing, then opens the sidebar when the control is in it.
async function revealInSidebar(page: Page, control: Locator) {
  const opener = page
    .getByRole("button", { name: /^(?:Open navigation|Open menu|Expand sidebar)$/ })
    .filter({ visible: true });
  await expect(control.or(opener).first()).toBeVisible();
  if (!(await control.count())) await opener.first().click();
  await expect(control.first()).toBeVisible();
}

// Pages show a short loading state after hydration. Wait for it to end, the
// way a person waits, and report a page that never finishes loading.
async function settle(page: Page, loadingOnPurpose = false): Promise<Finding[]> {
  // A loading view under test stays put; only its entrance needs to finish.
  if (loadingOnPurpose) {
    await page.waitForTimeout(400);
    return [];
  }
  const ready = () =>
    page.evaluate(() => {
      const shown = (node: Element) => {
        const box = node.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          !node.closest("[aria-hidden='true'], [inert], [hidden]")
        );
      };
      const loading = [
        ...document.querySelectorAll(
          "[aria-busy='true'], [role=status], [role=dialog], dialog[open]",
        ),
      ]
        .filter(shown)
        // The account check is a dialog named "Checking account".
        .map((node) =>
          (node.getAttribute("aria-label") || node.textContent || "").trim().replace(/\s+/g, " "),
        )
        .find((text) => /^(loading|checking)\b/i.test(text));
      const mains = [...document.querySelectorAll("main")].filter(shown).length;
      // An open dialog hides the page behind it, main included.
      const dialogs = [
        ...document.querySelectorAll("[role=dialog], [role=alertdialog], dialog[open]"),
      ].filter(shown).length;
      return {
        done: (mains === 1 || dialogs > 0) && !loading,
        loading: loading?.slice(0, 60) ?? "",
      };
    });
  // A little past the app's own 15 second limit on a request, so a section
  // that waited on one has shown its answer.
  const deadline = Date.now() + 20000;
  // A page laid out at another width than its window shows the wrong
  // controls. Give it a moment to match, and report it if it never does.
  const width = page.viewportSize()?.width;
  const laidOutAt = () => page.evaluate(() => window.innerWidth);
  let shownWidth = await laidOutAt();
  while (width && shownWidth !== width && Date.now() < deadline - 15000) {
    await page.waitForTimeout(100);
    shownWidth = await laidOutAt();
  }
  let state = await ready();
  while (!state.done && Date.now() < deadline) {
    await page.waitForTimeout(250);
    state = await ready();
  }
  // Count the dialogs the state left open: one gone after the wait closed by itself.
  const openDialogs = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll("[role=dialog], [role=alertdialog], dialog[open]")].filter(
          (node) =>
            node.getAttribute("data-state") !== "closed" &&
            node.getBoundingClientRect().width > 0 &&
            !node.closest("[aria-hidden='true'], [inert], [hidden]"),
        ).length,
    );
  const dialogsBefore = await openDialogs();
  // Let entrance transitions finish before colors are measured. Wait for the
  // animations themselves, since a busy test machine can run them slowly; a
  // spinner that never ends is not waited for.
  await page
    .evaluate(() =>
      Promise.race([
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
            .map((animation) => animation.finished.catch(() => undefined)),
        ),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]),
    )
    .catch(() => undefined);
  await page.waitForTimeout(400);
  const findings: Finding[] = state.loading
    ? [{ check: "loading", detail: `still "${state.loading}" after 20 s` }]
    : [];
  if (width && shownWidth !== width)
    findings.push({
      check: "layout",
      detail: `page is laid out ${shownWidth}px wide in a ${width}px window`,
    });
  if (dialogsBefore > 0 && (await openDialogs()) === 0)
    findings.push({ check: "dialog", detail: "the open dialog closed by itself" });
  return findings;
}

// The shared chat page and the API it reads: /share/<token>, /api/chat-share/<token>.
const sharedChatApi = /\/(?:api\/chat-)?share\//;

function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (error) => {
    // WebKit reports this benign layout notification as a page error.
    if (/^ResizeObserver loop/.test(error.message)) return;
    problems.push(`page error: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Fixture services that are not connected answer 503 on purpose.
    if (!live && /Failed to load resource|status of 503/.test(text)) return;
    // Blocked third-party requests in fixture runs are the test's own doing.
    if (!live && /ERR_BLOCKED_BY_CLIENT|blockedbyclient|NS_ERROR/.test(text)) return;
    // Firefox words a blocked cross-origin call to the auth service as CORS.
    if (!live && /Cross-Origin Request Blocked.*\.supabase\.co\//.test(text)) return;
    // The browser logs the missing shared chat's own 404 (checked below).
    if (/status of 404/.test(text) && sharedChatApi.test(message.location().url)) return;
    // Long enough to keep the source file and line Firefox puts at the end.
    problems.push(`console error: ${text.slice(0, 1000)}`);
  });
  if (live)
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.origin !== liveOrigin) return;
      // A missing shared chat answering 404 is that page's correct state.
      if (
        response.status() >= 400 &&
        !(response.status() === 404 && sharedChatApi.test(url.pathname))
      )
        problems.push(`HTTP ${response.status()} for ${url.pathname}`);
    });
  return problems;
}

function systemScheme(theme: Theme) {
  return theme === "system-light" || theme === "light" ? "light" : "dark";
}

async function prepare(page: Page, state: State, theme: Theme, contrast: Contrast) {
  const mode = theme.startsWith("system") ? "system" : theme;
  await page.emulateMedia({
    colorScheme: systemScheme(theme),
    reducedMotion: "reduce",
    forcedColors: contrast === "forced" ? "active" : "none",
    contrast: contrast === "more" ? "more" : "no-preference",
  });
  if (local) {
    const { core, app } = local;
    expect([app.owner, core.reviewProject.id, app.chatA]).toEqual([owner, reviewProjectId, chatA]);
    const base = mode === "light" ? "light" : "dark";
    if (state === "signed-in") {
      await core.coreFixture(page, base, "plus");
      // The review account has no other devices; signing them out succeeds
      // with nothing to do, as it would for a person with one device.
      await page.route(
        (url) => url.pathname === "/auth/v1/logout" && url.searchParams.get("scope") === "others",
        (route) => route.fulfill({ status: 204, body: "" }),
      );
      // What a quiet account gets back for everything else the pages ask.
      await local.review.answerAsReviewServer(page);
      // A browser that lets the page copy, as one does after a click.
      await page.addInitScript(() => {
        let copied = "";
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              copied = text;
              const counter = window as unknown as { __kovaCopies?: number };
              counter.__kovaCopies = (counter.__kovaCopies ?? 0) + 1;
            },
            readText: async () => copied,
            write: async () => undefined,
          },
        });
      });
      // Setting up an authenticator app shows a code to scan; finishing it
      // needs a real app's code, which the review never sends.
      await page.route(
        (url) => /^\/auth\/v1\/factors(\/[^/]+)?$/.test(url.pathname),
        (route) => {
          const factor = {
            id: "review-authenticator",
            type: "totp",
            friendly_name: "Review authenticator",
            totp: {
              qr_code:
                "data:image/svg+xml;utf-8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><rect width='120' height='120' fill='white'/></svg>",
              secret: "JBSWY3DPEHPK3PXP",
              uri: "otpauth://totp/KovaGPT:review?secret=JBSWY3DPEHPK3PXP&issuer=KovaGPT",
            },
          };
          return route.request().method() === "DELETE"
            ? route.fulfill({ json: { id: factor.id } })
            : route.fulfill({ json: factor });
        },
      );
    } else await app.fixture(page, base, false);
  }
  await page.addInitScript(
    ({ mode, contrast, owner }) => {
      localStorage.setItem("kova-theme-mode", mode);
      // Only signed-in tests use the app's own high contrast (see the matrix below).
      if (contrast === "app-high") {
        const key = `nova-gpt-settings-v1:${owner}`;
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        localStorage.setItem(key, JSON.stringify({ ...saved, contrast: "high", mode }));
      }
    },
    { mode, contrast, owner },
  );
  // Note each time the window size or the wide layout changes, so a control
  // that shows for a moment can be traced to what changed under it.
  await page.addInitScript(() => {
    const log: string[] = [];
    (window as unknown as { __kovaLayoutLog: string[] }).__kovaLayoutLog = log;
    const wide = matchMedia("(width >= 64rem)");
    // When the page grows past the window, name the boxes that reach lowest,
    // since a scroll bar that appears can narrow the page under the layout.
    const lowest = () =>
      [...document.querySelectorAll("body *")]
        .filter((node) => {
          if (/^(fixed|sticky)$/.test(getComputedStyle(node).position)) return false;
          // A box inside a scrolling or clipping parent does not lengthen the page.
          for (let up = node.parentElement; up && up !== document.body; up = up.parentElement)
            if (getComputedStyle(up).overflowY !== "visible") return false;
          return true;
        })
        .map((node) => ({ node, bottom: node.getBoundingClientRect().bottom }))
        .filter(({ bottom }) => bottom > innerHeight + 1)
        .sort((a, b) => b.bottom - a.bottom)
        .slice(0, 3)
        .map(
          ({ node, bottom }) =>
            `${node.tagName.toLowerCase()}.${[...node.classList].slice(0, 3).join(".")}@${Math.round(bottom)}`,
        )
        .join(" ");
    const note = (why: string) => {
      // The page's root element does not exist yet when this first runs.
      const root = document.documentElement;
      const tall = root && root.scrollHeight > innerHeight ? ` reaching ${lowest()}` : "";
      if (log.length < 20)
        log.push(
          `${Math.round(performance.now())}ms ${why} ${innerWidth}x${innerHeight} page ${root?.clientWidth ?? 0}x${root?.scrollHeight ?? 0} wide ${wide.matches ? "on" : "off"}${tall}`,
        );
    };
    note("start");
    wide.addEventListener("change", () => note("layout"));
    addEventListener("resize", () => note("resize"));
  });
}

type Finding = { check: string; detail: string };

// Runs in the page. Everything a person sees or can reach on one screen.
// With a scope, the text contrast check reads only that part of the page.
async function inspect(
  page: Page,
  expectDark: boolean,
  contrast: Contrast,
  touch: boolean,
  scope?: string,
) {
  return page.evaluate(
    ({ expectDark, contrast, touch, scope }) => {
      const findings: { check: string; detail: string }[] = [];
      const add = (check: string, detail: string) => findings.push({ check, detail });
      const viewportWidth = document.documentElement.clientWidth;
      const describe = (node: Element) => {
        const label =
          node.getAttribute("aria-label") ||
          node.getAttribute("title") ||
          (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
        const id = node.id ? `#${node.id}` : "";
        return `${node.tagName.toLowerCase()}${id} "${label}"`;
      };
      const shown = (node: Element) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return (
          box.width > 0 &&
          box.height > 0 &&
          style.visibility === "visible" &&
          Number(style.opacity) > 0.05 &&
          !node.closest("[aria-hidden='true'], [inert], [hidden]")
        );
      };

      // Theme: the page uses the theme the person chose.
      const isDark = document.documentElement.classList.contains("dark");
      if (isDark !== expectDark)
        add(
          "theme",
          `expected ${expectDark ? "dark" : "light"}, page is ${isDark ? "dark" : "light"}`,
        );

      // Landmarks and headings. An open dialog takes the page's place, and
      // needs a name the way the page needs a heading.
      const mains = [...document.querySelectorAll("main")].filter(shown);
      const dialogs = [
        ...document.querySelectorAll("[role=dialog], [role=alertdialog], dialog[open]"),
      ].filter(shown);
      for (const dialog of dialogs) {
        const titled = (dialog.getAttribute("aria-labelledby") ?? "")
          .split(/\s+/)
          .some((id) => (document.getElementById(id)?.textContent ?? "").trim());
        if (!titled && !dialog.getAttribute("aria-label")?.trim())
          add("name", `${describe(dialog).slice(0, 80)} has no accessible name`);
      }
      if (!dialogs.length && mains.length !== 1) {
        const why = [...document.querySelectorAll("main")].map((main) => {
          const box = main.getBoundingClientRect();
          const hider = main.closest("[aria-hidden='true'], [inert], [hidden]");
          return hider
            ? `hidden by ${describe(hider).slice(0, 60)}`
            : `${Math.round(box.width)}x${Math.round(box.height)}`;
        });
        add("landmark", `${mains.length} visible main landmarks (${why.join("; ") || "none"})`);
      }
      // Where a chat hides its h1, a phone's top bar names the page with a
      // level 1 heading role instead.
      const h1s = [...document.querySelectorAll("h1")].filter(shown);
      const headings = h1s.length
        ? h1s
        : [...document.querySelectorAll("[role=heading][aria-level='1']")].filter(shown);
      if (!dialogs.length && headings.length === 0) add("heading", "no visible page heading (h1)");
      if (headings.length > 1)
        add("heading", `${headings.length} visible h1: ${headings.map(describe).join(", ")}`);

      // Nothing pans sideways and no control sits outside the screen.
      if (document.documentElement.scrollWidth > viewportWidth + 1)
        add(
          "overflow",
          `page is ${document.documentElement.scrollWidth}px wide in ${viewportWidth}px`,
        );
      const interactive = [
        ...document.querySelectorAll(
          "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=radio], [tabindex]:not([tabindex='-1'])",
        ),
      ].filter(shown);
      for (const node of interactive) {
        const box = node.getBoundingClientRect();
        let clipped = false;
        for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (
            /^(auto|scroll|hidden|clip)$/.test(style.overflowX) &&
            up.scrollWidth > up.clientWidth + 1
          ) {
            clipped = true;
            break;
          }
        }
        if (!clipped && (box.left < -1 || box.right > viewportWidth + 1))
          add(
            "offscreen",
            `${describe(node)} at ${Math.round(box.left)}..${Math.round(box.right)}`,
          );
      }

      // Every control has a name a screen reader can say.
      for (const node of interactive) {
        if (node.matches("input[type=hidden]")) continue;
        const labelled =
          (node.getAttribute("aria-label") ?? "").trim() ||
          (node.getAttribute("aria-labelledby") ?? "")
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim())
            .join("") ||
          (node.textContent ?? "").trim() ||
          (node.getAttribute("title") ?? "").trim() ||
          (node.getAttribute("placeholder") ?? "").trim() ||
          node.querySelector("img[alt]:not([alt=''])")?.getAttribute("alt") ||
          ((node as HTMLInputElement).labels?.[0]?.textContent ?? "").trim() ||
          (node.matches("input[type=submit], input[type=button]")
            ? (node as HTMLInputElement).value
            : "");
        if (!labelled) add("name", `${describe(node)} has no accessible name`);
      }

      // Images say what they are or are marked decorative.
      for (const image of [...document.querySelectorAll("img")].filter(shown))
        if (!image.hasAttribute("alt"))
          add("alt", `img ${image.getAttribute("src")?.slice(0, 80)} has no alt`);

      // Touch and pointer targets (WCAG 2.5.8: 24px; DESIGN.md: 44px on touch).
      const minimum = touch ? 44 : 24;
      // Visually hidden controls, such as a skip link before it takes focus.
      const clippedAway = (node: Element) => {
        const style = getComputedStyle(node);
        return style.clip === "rect(0px, 0px, 0px, 0px)" || /inset\(50%/.test(style.clipPath);
      };
      // A small control can take clicks and taps over a larger invisible
      // layer it draws around itself (an absolutely placed ::before or ::after),
      // so that layer counts toward its size.
      const hitArea = (node: Element) => {
        const box = node.getBoundingClientRect();
        let { left, top, right, bottom } = box;
        const own = getComputedStyle(node);
        // The layer is placed from inside the control's border.
        const inner = {
          left: box.left + parseFloat(own.borderLeftWidth),
          top: box.top + parseFloat(own.borderTopWidth),
          right: box.right - parseFloat(own.borderRightWidth),
          bottom: box.bottom - parseFloat(own.borderBottomWidth),
        };
        if (own.position !== "static")
          for (const layer of ["::before", "::after"]) {
            const style = getComputedStyle(node, layer);
            const sides = [style.left, style.top, style.right, style.bottom];
            if (
              style.content === "none" ||
              style.position !== "absolute" ||
              style.pointerEvents === "none" ||
              !sides.every((side) => side.endsWith("px"))
            )
              continue;
            const [l, t, r, b] = sides.map(parseFloat);
            left = Math.min(left, inner.left + l);
            top = Math.min(top, inner.top + t);
            right = Math.max(right, inner.right - r);
            bottom = Math.max(bottom, inner.bottom - b);
          }
        return { width: right - left, height: bottom - top };
      };
      for (const node of interactive) {
        if (node.matches("input[type=checkbox], input[type=radio], input[type=range]")) continue;
        // A drag handle is exempt under 2.5.8's "equivalent" rule when arrow
        // keys and a full-size control elsewhere (the sidebar's width slider) do its job.
        if (node.matches("[role=separator]")) continue;
        if (clippedAway(node)) continue;
        // Links inside running text are exempt.
        if (
          node.matches("a") &&
          node.closest("p, li") &&
          (node.closest("p, li")!.textContent ?? "").trim().length >
            (node.textContent ?? "").trim().length + 20
        )
          continue;
        // A notice can show over an open dialog, which turns off pointer events
        // on everything behind it; its own controls must still take a press.
        // The notice itself is only focusable for reading, so it is not one.
        if (
          node.matches('a, button, [role="button"]') &&
          node.closest('[data-sonner-toast]:not([data-visible="false"])') &&
          getComputedStyle(node).pointerEvents === "none"
        )
          add("target", `${describe(node)} cannot be pressed`);
        const box = hitArea(node);
        if (box.width + 0.5 < minimum && box.height + 0.5 < minimum)
          add(
            "target",
            `${describe(node)} is ${Math.round(box.width)}x${Math.round(box.height)} (< ${minimum})`,
          );
        else if (Math.min(box.width, box.height) + 0.5 < 24)
          add(
            "target",
            `${describe(node)} is ${Math.round(box.width)}x${Math.round(box.height)} (< 24)`,
          );
      }

      // Browsers report colors as rgb(), oklab(), color(srgb …) and more, so let
      // a canvas turn any of them into plain red, green, blue and alpha.
      const paint = document.createElement("canvas").getContext("2d", {
        willReadFrequently: true,
      });
      // A color the canvas can't read would quietly drop out of the checks,
      // so each one is reported instead.
      const unreadable = new Set<string>();
      const parse = (value: string) => {
        if (!value) return null;
        if (!paint) {
          unreadable.add(value);
          return null;
        }
        // A value the canvas can't read leaves this marker color in place.
        paint.fillStyle = "#010203";
        const marker = paint.fillStyle;
        paint.fillStyle = value;
        if (paint.fillStyle === marker) {
          unreadable.add(value);
          return null;
        }
        paint.clearRect(0, 0, 1, 1);
        paint.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
        return { r, g, b, a: a / 255 };
      };
      // What a person sees behind a node: its own background and its
      // ancestors', with see-through layers (like a hover tint) laid over
      // the first solid one, or over white if none is solid.
      const backgroundOf = (node: Element | null) => {
        const layers: { r: number; g: number; b: number; a: number }[] = [];
        for (let up = node; up; up = up.parentElement) {
          const color = parse(getComputedStyle(up).backgroundColor);
          if (!color || color.a === 0) continue;
          layers.push(color);
          if (color.a > 0.99) break;
        }
        let back = { r: 255, g: 255, b: 255, a: 1 };
        for (const layer of layers.reverse())
          back = {
            r: layer.r * layer.a + back.r * (1 - layer.a),
            g: layer.g * layer.a + back.g * (1 - layer.a),
            b: layer.b * layer.a + back.b * (1 - layer.a),
            a: 1,
          };
        return { r: Math.round(back.r), g: Math.round(back.g), b: Math.round(back.b), a: 1 };
      };
      // One page background: main and body read as the same canvas.
      if (contrast !== "forced" && mains[0]) {
        const bodyColor = backgroundOf(document.body);
        const mainColor = backgroundOf(mains[0]);
        const gap =
          Math.abs(bodyColor.r - mainColor.r) +
          Math.abs(bodyColor.g - mainColor.g) +
          Math.abs(bodyColor.b - mainColor.b);
        if (gap > 6)
          add(
            "background",
            `main rgb(${mainColor.r},${mainColor.g},${mainColor.b}) vs page rgb(${bodyColor.r},${bodyColor.g},${bodyColor.b})`,
          );
      }

      // Text contrast (WCAG 1.4.3). Forced colors use the system's own palette.
      if (contrast !== "forced") {
        const luminance = (c: { r: number; g: number; b: number }) => {
          const channel = (v: number) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
        };
        const ratio = (
          a: { r: number; g: number; b: number },
          b: { r: number; g: number; b: number },
        ) => {
          const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
          return (hi + 0.05) / (lo + 0.05);
        };
        const seen = new Set<Element>();
        // Text in the middle of a color or fade change, like a button that was
        // just enabled, shows neither its old nor its new color yet.
        const changing = document
          .getAnimations()
          .filter(
            (animation) => animation instanceof CSSTransition && animation.playState === "running",
          )
          .map((animation) => (animation.effect as KeyframeEffect | null)?.target)
          .filter((target): target is Element => target instanceof Element);
        const root = scope ? document.querySelector(scope) : document.body;
        const walker = document.createTreeWalker(root ?? document.body, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const owner = text.parentElement;
          if (!owner || seen.has(owner) || !(text.textContent ?? "").trim()) continue;
          seen.add(owner);
          if (
            !shown(owner) ||
            owner.closest("[disabled], [aria-disabled='true'], svg, canvas, video") ||
            changing.some((target) => target.contains(owner))
          )
            continue;
          // Text above or below the screen is read too, since a person scrolls
          // to it. Text parked off to the side, like a closed drawer, is not.
          const box = owner.getBoundingClientRect();
          if (box.right < 0 || box.left > viewportWidth) continue;
          // Text drawn on a picture or gradient can't be judged by color alone.
          let imaged = false;
          for (let up: Element | null = owner; up; up = up.parentElement)
            if (getComputedStyle(up).backgroundImage !== "none") {
              imaged = true;
              break;
            }
          if (imaged) continue;
          const style = getComputedStyle(owner);
          const color = parse(style.color);
          if (!color || color.a === 0) continue;
          const back = backgroundOf(owner);
          let opacity = color.a;
          for (let up: Element | null = owner; up; up = up.parentElement)
            opacity *= Number(getComputedStyle(up).opacity);
          const mixed = {
            r: color.r * opacity + back.r * (1 - opacity),
            g: color.g * opacity + back.g * (1 - opacity),
            b: color.b * opacity + back.b * (1 - opacity),
          };
          const size = parseFloat(style.fontSize);
          const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
          const needed = large ? 3 : 4.5;
          const value = ratio(mixed, back);
          if (value + 0.01 < needed)
            add("contrast", `${describe(owner)} ${value.toFixed(2)}:1 (needs ${needed}:1)`);
        }
      }
      for (const value of unreadable) add("setup", `the check could not read the color ${value}`);
      return findings;
    },
    { expectDark, contrast, touch, scope },
  ) as Promise<Finding[]>;
}

// Keyboard only: Tab reaches every control in order, each one is on screen with
// a visible focus ring, and focus never gets stuck. In an open dialog, Tab goes
// round the dialog's own controls and never leaves it.
async function tabThrough(page: Page) {
  const findings: Finding[] = [];
  // Start from the top of the page, as a person arriving by keyboard does, or
  // from the top of an open dialog. The probe is not in the tab order, so the
  // pass never comes back to it.
  const start = await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.scrollTo(0, 0);
    // Measure finished focus styles, not a transition part way through. The
    // site scrolls smoothly, and WebKit animates the scroll that brings a newly
    // focused control into view, so measure where that scroll ends, not a
    // frame part way through it.
    const still = document.createElement("style");
    still.id = "kova-main-pages-still";
    still.textContent =
      "*, *::before, *::after { transition: none !important; animation: none !important; }" +
      " html, * { scroll-behavior: auto !important; }";
    document.head.append(still);
    const probe = document.createElement("span");
    probe.id = "kova-main-pages-tab-start";
    probe.tabIndex = -1;
    const dialog = [
      ...document.querySelectorAll("[role=dialog], [role=alertdialog], dialog[open]"),
    ].find(
      (node) => node.getBoundingClientRect().width > 0 && !node.closest("[aria-hidden='true']"),
    );
    (dialog ?? document.body).prepend(probe);
    probe.focus({ preventScroll: true });
    return { hasFocus: document.hasFocus(), inDialog: Boolean(dialog) };
  });
  const visited: string[] = [];
  const labels: string[] = [];
  let firstKey = "";
  // Enough stops for the longest page; a pass that runs out is reported.
  const stops = 250;
  let step = 0;
  for (; step < stops; step += 1) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(
      async ({ watchFocus, inDialog }) => {
        const node = document.activeElement as HTMLElement | null;
        // Firefox keeps the last control as activeElement after Tab moves focus
        // out to the browser, but the document no longer has focus.
        if (!node || node === document.body || (watchFocus && !document.hasFocus())) return null;
        // Radix puts an invisible focus guard at each end of the page while a
        // menu or dialog is open. It is not a control, so it is not a stop.
        if (node.hasAttribute("data-radix-focus-guard")) return "guard" as const;
        const shown = () => {
          const box = node.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.height > 0 &&
            box.bottom > 0 &&
            box.right > 0 &&
            box.top < window.innerHeight &&
            box.left < window.innerWidth
          );
        };
        // WebKit can scroll a newly focused control into view a frame or two
        // after the Tab, and Firefox on a busy test machine has taken longer
        // (the same Cancel button passed on its own). Judge where the page
        // settles, as a person sees it: up to a second, since Firefox at 400%
        // zoom was still short of that Cancel button after half a second.
        for (let frame = 0; frame < 60 && !shown(); frame += 1)
          await new Promise((resolve) => requestAnimationFrame(resolve));
        // Judge before the steps below move focus away and back.
        const inView = shown();
        // Kept for the report: where the control sits and how far the box
        // that scrolls it has moved.
        const where = (() => {
          const box = node.getBoundingClientRect();
          let scroller = node.parentElement;
          while (scroller && scroller.scrollHeight <= scroller.clientHeight)
            scroller = scroller.parentElement;
          const scrolled = scroller
            ? `, its scroll box at ${Math.round(scroller.scrollTop)} of ${scroller.scrollHeight - scroller.clientHeight}`
            : "";
          // A control with no box at all is hidden by its page or one of its
          // parents. Name which, and whether the desktop layout is in force.
          let hiddenBy = "";
          if (!box.width && !box.height) {
            let up: Element | null = node;
            while (up && getComputedStyle(up).display !== "none") up = up.parentElement;
            hiddenBy = `, hidden by ${up ? `${up.tagName.toLowerCase()}.${[...up.classList].slice(0, 3).join(".")}` : "nothing"}, desktop layout ${matchMedia("(width >= 64rem)").matches ? "on" : "off"}, ${document.documentElement.clientWidth}px page, ${document.styleSheets.length} style sheets, layout changes: ${((window as unknown as { __kovaLayoutLog?: string[] }).__kovaLayoutLog ?? []).join("; ")}`;
          }
          return `at ${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)} in ${innerWidth}x${innerHeight}${scrolled}${hiddenBy}`;
        })();
        // Focus is visible when focusing the control changes how it, one of its
        // pseudo-elements or a wrapper around it is drawn: a ring, shadow,
        // border or fill. Compare the focused look with the resting look.
        const look = () => {
          const parts: string[] = [];
          let up: Element | null = node;
          for (let depth = 0; up && up !== document.body && depth < 6; depth += 1) {
            for (const pseudo of [null, "::before", "::after"]) {
              const s = getComputedStyle(up, pseudo);
              // A pseudo-element without content draws nothing.
              if (pseudo && (s.content === "none" || s.content === "normal")) continue;
              // Only parts that are actually drawn count: an outline or border
              // with no width shows no color.
              const outline =
                s.outlineStyle === "none" || parseFloat(s.outlineWidth) === 0
                  ? "none"
                  : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
              const borders = ["top", "right", "bottom", "left"].map((side) =>
                parseFloat(s.getPropertyValue(`border-${side}-width`)) > 0
                  ? s.getPropertyValue(`border-${side}-color`)
                  : "none",
              );
              parts.push(
                [outline, s.boxShadow, ...borders, s.backgroundColor, s.textDecorationLine].join(
                  "|",
                ),
              );
            }
            up = up.parentElement;
          }
          return parts.join(";");
        };
        const focused = look();
        // Kept for the report: a missing ring is either a style that never
        // draws or a browser that did not treat this focus as keyboard focus.
        const focusVisible = node.matches(":focus-visible");
        document.getElementById("kova-main-pages-tab-start")?.focus({ preventScroll: true });
        const resting = look();
        node.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
        const ring = focused !== resting;
        const label =
          node.getAttribute("aria-label") ||
          (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50) ||
          node.tagName.toLowerCase();
        const path: string[] = [];
        for (let up: Element | null = node; up && up !== document.body; up = up.parentElement)
          path.unshift(`${up.tagName}:${[...(up.parentElement?.children ?? [])].indexOf(up)}`);
        return {
          key: path.join("/"),
          label,
          tag: node.tagName.toLowerCase(),
          ring,
          focusVisible,
          inView,
          where,
          hiddenAncestor: Boolean(node.closest("[aria-hidden='true'], [inert]")),
          outsideDialog:
            inDialog && !node.closest("[role=dialog], [role=alertdialog], dialog[open]"),
        };
      },
      { watchFocus: start.hasFocus, inDialog: start.inDialog },
    );
    if (focus === "guard") continue;
    if (!focus) {
      if (step > 0) break; // Focus left the page: one full pass is done.
      continue;
    }
    if (!firstKey) {
      firstKey = focus.key;
      if (!start.inDialog && !/skip to content/i.test(focus.label))
        findings.push({
          check: "keyboard",
          detail: `first Tab lands on "${focus.label}", not Skip to content`,
        });
    } else if (focus.key === firstKey) break;
    // A dialog keeps focus inside itself, and its loop may not pass the first
    // stop again, so any control that comes round again closes the loop.
    else if (start.inDialog && visited.includes(focus.key) && visited.at(-1) !== focus.key) break;
    if (visited.length > 3 && visited.slice(-3).every((key) => key === focus.key)) {
      // Firefox can keep focus on the page's last control when Tab has
      // nowhere left to go. That is the end of the page, not a trap.
      const lastControl = await page.evaluate(() => {
        // In an open dialog, the end is the dialog's last control.
        const scope =
          [
            ...document.querySelectorAll<HTMLElement>(
              "[role=dialog], [role=alertdialog], dialog[open]",
            ),
          ]
            .filter((node) => node.contains(document.activeElement))
            .at(-1) ?? document;
        const controls = [
          ...scope.querySelectorAll<HTMLElement>(
            "a[href], button, input, select, textarea, summary, [tabindex]",
          ),
        ].filter((node) => {
          const box = node.getBoundingClientRect();
          return (
            node.tabIndex >= 0 &&
            !node.matches(":disabled") &&
            box.width > 0 &&
            box.height > 0 &&
            !node.closest("[inert], [hidden]")
          );
        });
        return controls.at(-1) === document.activeElement;
      });
      if (!lastControl)
        findings.push({ check: "keyboard", detail: `focus is stuck on "${focus.label}"` });
      break;
    }
    visited.push(focus.key);
    labels.push(focus.label);
    if (!focus.inView)
      findings.push({
        check: "keyboard",
        detail: `"${focus.label}" takes focus off screen (${focus.where})`,
      });
    if (!focus.ring)
      findings.push({
        check: "keyboard",
        detail: `"${focus.label}" has no visible focus ring${focus.focusVisible ? "" : " (not :focus-visible)"}`,
      });
    if (focus.hiddenAncestor)
      findings.push({
        check: "keyboard",
        detail: `"${focus.label}" takes focus inside hidden content`,
      });
    if (focus.outsideDialog)
      findings.push({
        check: "keyboard",
        detail: `Tab leaves the open dialog for "${focus.label}"`,
      });
  }
  if (step === stops)
    findings.push({
      check: "keyboard",
      detail: `Tab did not get round the page in ${stops} stops (${new Set(visited).size} different stops; first ${labels.slice(0, 3).join(", ")}; last ${labels.slice(-4).join(", ")})`,
    });
  // Every page has at least Skip to content, so a pass that reached nothing
  // means the check itself did not run.
  if (!visited.length) findings.push({ check: "keyboard", detail: "Tab reached no control" });
  await page.evaluate(() => {
    document.getElementById("kova-main-pages-tab-start")?.remove();
    document.getElementById("kova-main-pages-still")?.remove();
  });
  return findings;
}

// Pointer only: text on every control stays readable while the pointer rests
// on it, measured the way the text contrast check above measures it.
async function hoverEach(page: Page, expectDark: boolean, contrast: Contrast) {
  const count = await page.evaluate(() => {
    // Judge the finished hover look, not a color change part way through.
    const still = document.createElement("style");
    still.id = "kova-main-pages-hover-still";
    still.textContent =
      "*, *::before, *::after { transition: none !important; animation: none !important; }";
    document.head.append(still);
    const controls = [
      ...document.querySelectorAll(
        "a[href], button, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=option]",
      ),
    ].filter((node) => {
      const box = node.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        !node.matches(":disabled") &&
        !node.closest("[aria-hidden='true'], [inert], [hidden]") &&
        (node.textContent ?? "").trim()
      );
    });
    controls.forEach((node, index) => node.setAttribute("data-kova-main-pages-hover", `${index}`));
    return controls.length;
  });
  const findings: Finding[] = [];
  for (let index = 0; index < count; index += 1) {
    const target = `[data-kova-main-pages-hover="${index}"]`;
    // A control under another layer, or one the page has since removed, can't
    // be hovered, so there is no hover look to judge.
    const hovered = await page
      .locator(target)
      .hover({ timeout: 1000 })
      .then(() => true)
      .catch(() => false);
    if (!hovered) continue;
    for (const finding of await inspect(page, expectDark, contrast, false, target))
      if (finding.check === "contrast") findings.push({ check: "hover", detail: finding.detail });
      else if (finding.check === "setup") findings.push(finding);
  }
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    for (const node of document.querySelectorAll("[data-kova-main-pages-hover]"))
      node.removeAttribute("data-kova-main-pages-hover");
    document.getElementById("kova-main-pages-hover-still")?.remove();
  });
  return findings;
}

function report(info: TestInfo, findings: Finding[]) {
  const unique = [...new Map(findings.map((f) => [`${f.check}|${f.detail}`, f])).values()];
  if (unique.length)
    info.annotations.push({
      type: "main-pages-findings",
      description: JSON.stringify(unique),
    });
  // One line per finding, so CI logs can be searched without artifacts.
  for (const finding of unique)
    console.log(
      `[main-pages] ${info.project.name} | ${info.title} | ${finding.check} | ${finding.detail}`,
    );
  expect(unique, "every main page check passes").toEqual([]);
}

test.describe.configure({ mode: "parallel" });

for (const surface of SURFACES) {
  for (const state of surface.states) {
    if (live && (state === "signed-in" || surface.mocked)) continue;
    for (const theme of live ? LIVE_THEMES : THEMES) {
      for (const contrast of CONTRASTS) {
        // Signed-out settings offer only the theme, so a visitor can't turn on
        // the app's own high contrast. Their browser's contrast modes still run.
        if (state === "signed-out" && contrast === "app-high") continue;
        test(`${surface.name} | ${state} | ${theme} | ${contrast}`, async ({ page }, info) => {
          const problems = watchProblems(page);
          await prepare(page, state, theme, contrast);
          await surface.serve?.(page);
          const response = await page.goto(surface.path, { waitUntil: "domcontentloaded" });
          const status = response?.status() ?? 0;
          const findings: Finding[] = [];
          const allowedMissing = surface.name === "missing shared chat" && status === 404;
          if ((status < 200 || status >= 400) && !allowedMissing)
            findings.push({ check: "status", detail: `HTTP ${status}` });
          await waitForKovaHydration(page);
          try {
            await surface.open?.(page);
          } catch (error) {
            // Say where the page ended up in the log itself, since a CI run's
            // screenshots are not always easy to download.
            const where = await page
              .evaluate(() => {
                const headings = [...document.querySelectorAll("h1")]
                  .map((heading) => (heading.textContent ?? "").trim())
                  .join(" / ");
                // Which layout the page was in: the window, the width the page
                // gets beside a scroll bar, and whether the wide layout applies.
                const root = document.documentElement;
                const layout = `${innerWidth}px window, ${root.clientWidth}px page, desktop layout ${matchMedia("(width >= 64rem)").matches ? "on" : "off"}, page ${root.scrollHeight > root.clientHeight ? "scrolls" : "does not scroll"}`;
                const changes = (
                  (window as unknown as { __kovaLayoutLog?: string[] }).__kovaLayoutLog ?? []
                ).join("; ");
                return `${location.pathname}${location.search} with heading "${headings}" (${layout}; layout changes: ${changes})`;
              })
              .catch(() => "a page that could not be read");
            const reason = String(error instanceof Error ? error.message : error).split("\n")[0];
            throw new Error(`${surface.name} did not open on ${where}: ${reason}`, {
              cause: error,
            });
          }
          findings.push(...(await settle(page, surface.loading)));
          if (contrast === "forced")
            test.skip(
              !(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)),
              "This engine did not apply forced colors.",
            );
          if (contrast === "app-high")
            await expect(page.locator("html"), "the app's own high contrast is on").toHaveAttribute(
              "data-kova-contrast",
              "high",
            );
          const schemeApplied = await page.evaluate(
            (scheme) => matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
            systemScheme(theme),
          );
          // Tells a browser that ignored the emulated setting apart from a page bug.
          if (!schemeApplied)
            findings.push({
              check: "setup",
              detail: `the browser did not apply a ${systemScheme(theme)} system color scheme`,
            });
          await page.evaluate(() => document.fonts.ready);
          const expectDark = theme === "dark" || theme === "system-dark";
          const touch = Boolean((info.project.metadata as { touch?: boolean }).touch);
          // The site sizes its touch targets for a finger only when the
          // browser says its pointer is one, so the emulation has to say so.
          if (touch && !(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)))
            findings.push({
              check: "setup",
              detail: "the browser did not report a touch pointer on a touch screen",
            });
          findings.push(...(await inspect(page, expectDark, contrast, touch)));
          if (contrast === "standard") findings.push(...(await tabThrough(page)));
          // Hover needs a mouse; forced colors use the system's own palette.
          if (!touch && contrast !== "forced")
            findings.push(...(await hoverEach(page, expectDark, contrast)));
          for (const detail of problems)
            if (!surface.expectedError?.test(detail)) findings.push({ check: "errors", detail });
          await info.attach("screen", {
            body: await page.screenshot({ fullPage: false }),
            contentType: "image/png",
          });
          report(info, findings);
        });
      }
    }
  }
}

// Every control on every main page, used once with its result checked: each
// button, link, menu item, toggle, field and list, and the controls inside each
// menu or dialog it opens, however deep they go. Fixture runs only, on the
// synthetic review account; nothing here touches the deployed site.

const MAX_CONTROLS = 1500;

// A control's key is the menu or dialog it sits in ("page" for none), this
// mark, then its role, name and place among controls of the same name.
const SCOPE_MARK = "\u241f";
const scopeOf = (key: string) => {
  const scope = key.slice(0, key.lastIndexOf(SCOPE_MARK));
  return scope === "page" ? null : scope;
};
const nameOf = (key: string) => key.slice(key.lastIndexOf(SCOPE_MARK) + 1).split("|")[1] ?? "";
const labelOf = (key: string) =>
  key
    .slice(key.lastIndexOf(SCOPE_MARK) + 1)
    .split("|")
    .slice(0, 2)
    .join(" ");

type ControlInfo = {
  key: string;
  role: string;
  name: string;
  kind: "link" | "text" | "readonly" | "toggle" | "select" | "range" | "file" | "button";
  href: string;
  external: boolean;
  newTab: boolean;
  inputType: string;
  // The most characters the field takes, or 0 for no limit.
  maxLength: number;
  // Its pressed, checked, selected and open states and its value, so a
  // change anywhere on the page can be told from the page as it started.
  state: string;
  // Already the chosen tab, option, view or page, so using it again may
  // rightly change nothing.
  chosen: boolean;
  // On the page behind an open modal dialog, which a person can't reach
  // until the dialog closes.
  behind: boolean;
};
type PageState = {
  url: string;
  overlays: string[];
  exists: boolean;
  attrs: string;
  value: string;
  text: number;
  fields: string;
  // How many times the page has copied something.
  copies: number;
  scroll: string;
  toasts: string;
  // Error messages shown, each in full.
  errors: string[];
};
type ControlUse = { result: string; problem?: string; opened?: string };

// Marks and lists the usable controls on the page, or inside one opened
// menu or dialog. The shared navigation is listed only on the home page.
// Controls inside a menu or dialog that another control opened are listed
// with that menu or dialog, not with the page.
async function listControls(
  page: Page,
  within: string | null,
  skipShell: boolean,
): Promise<ControlInfo[]> {
  return page.evaluate(
    ({ within, skipShell, mark }) => {
      const root = within
        ? document.querySelector(`[data-kova-scope="${CSS.escape(within)}"]`)
        : document.body;
      if (!root) return [];
      const visible = (node: Element) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return (
          box.width > 0 &&
          box.height > 0 &&
          style.visibility !== "hidden" &&
          style.clip !== "rect(0px, 0px, 0px, 0px)" &&
          !/inset\(50%/.test(style.clipPath) &&
          // Shown only to the keyboard or once something else happens, like
          // Expand input once a draft runs to a second line.
          !(style.pointerEvents === "none" && Number(style.opacity) === 0) &&
          !node.closest("[aria-hidden='true'], [inert], [hidden]") &&
          // Content the browser lays out but doesn't show, like a closed
          // disclosure's menu, which can still report a size.
          (typeof node.checkVisibility !== "function" ||
            node.checkVisibility({ visibilityProperty: true }))
        );
      };
      const nameOf = (node: Element) => {
        const labelledBy = (node.getAttribute("aria-labelledby") ?? "")
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
          .join(" ")
          .trim();
        const label = (node as HTMLInputElement).labels?.[0]?.textContent?.trim() ?? "";
        return (
          node.getAttribute("aria-label")?.trim() ||
          labelledBy ||
          // A label names a button too, like a dropdown's, as a screen
          // reader reads it, rather than the choice it shows.
          (node.matches("input, textarea, select, button") ? label : "") ||
          (node.textContent ?? "").trim() ||
          node.getAttribute("title")?.trim() ||
          node.getAttribute("placeholder")?.trim() ||
          node.querySelector("img[alt]")?.getAttribute("alt")?.trim() ||
          label ||
          ""
        )
          .replace(/\s+/g, " ")
          .slice(0, 80);
      };
      const controls = [
        ...root.querySelectorAll<HTMLElement>(
          "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=switch], [role=checkbox], [role=radio], [role=option], [role=combobox], [role=slider], [contenteditable='true']",
        ),
      ].filter(
        (node) =>
          visible(node) &&
          !node.matches(":disabled, [aria-disabled='true'], [data-radix-focus-guard]") &&
          // A control inside another listed control is reached through it.
          !node.parentElement?.closest(
            "a[href], button, [role=button], [role=menuitem], [role=option], summary",
          ) &&
          !(within === null && node.closest("[data-kova-scope]")) &&
          // A message that closes itself after a few seconds; its close
          // button is often gone before it can be reached.
          !node.closest("[data-sonner-toast]") &&
          !(
            skipShell &&
            node.closest(
              "#kova-primary-navigation, .kova-sidebar, .kova-sidebar-rail, [data-kova-core-rail], [data-kova-core-sidebar], .kova-topbar",
            )
          ),
      );
      // A modal dialog blocks the page behind it: Radix turns off pointer
      // events on the body while one is open, and marks the rest hidden.
      const modal = [
        ...document.querySelectorAll(
          "[aria-modal='true'], [role=dialog][data-state=open], [role=alertdialog][data-state=open]",
        ),
      ].some(
        (node) =>
          visible(node) &&
          (node.getAttribute("aria-modal") === "true" ||
            getComputedStyle(document.body).pointerEvents === "none"),
      );
      const overlay =
        "[aria-modal='true'], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-radix-popper-content-wrapper]";
      const seen = new Map<string, number>();
      return controls.map((node) => {
        const tag = node.tagName.toLowerCase();
        const type = (node.getAttribute("type") ?? "").toLowerCase();
        const role =
          node.getAttribute("role") ||
          (tag === "a"
            ? "link"
            : tag === "select"
              ? "combobox"
              : tag === "textarea"
                ? "textbox"
                : tag === "input"
                  ? ["checkbox", "radio", "range"].includes(type)
                    ? type === "range"
                      ? "slider"
                      : type
                    : ["submit", "button", "reset"].includes(type)
                      ? "button"
                      : type === "file"
                        ? "file"
                        : "textbox"
                  : tag === "summary"
                    ? "summary"
                    : node.isContentEditable
                      ? "textbox"
                      : "button");
        const name = nameOf(node);
        // A dropdown with no label of its own is named by the choice it
        // shows, which changes once another is picked; it keeps one key, so
        // picking a choice doesn't make it a new control to follow again.
        const unlabelledChoice =
          role === "combobox" &&
          !node.getAttribute("aria-label")?.trim() &&
          !node.getAttribute("aria-labelledby")?.trim() &&
          !(node as HTMLInputElement).labels?.length;
        const base = `${role}|${unlabelledChoice ? "(choice)" : name}`;
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        const key = `${within ?? "page"}${mark}${base}|${count}`;
        node.setAttribute("data-kova-control", key);
        const href = tag === "a" ? ((node as HTMLAnchorElement).href ?? "") : "";
        const external = (() => {
          try {
            return Boolean(href) && new URL(href).origin !== location.origin;
          } catch {
            return true;
          }
        })();
        const kind =
          tag === "a" && role === "link"
            ? "link"
            : role === "file"
              ? "file"
              : role === "slider"
                ? "range"
                : tag === "select"
                  ? "select"
                  : (node as HTMLInputElement).readOnly === true ||
                      node.getAttribute("aria-readonly") === "true"
                    ? "readonly"
                    : role === "textbox" || (role === "combobox" && tag === "input")
                      ? "text"
                      : [
                            "checkbox",
                            "radio",
                            "switch",
                            "menuitemcheckbox",
                            "menuitemradio",
                          ].includes(role)
                        ? "toggle"
                        : "button";
        const attr = (name: string) => node.getAttribute(name) ?? "";
        const checked = (node as HTMLInputElement).checked === true;
        const value =
          "value" in node
            ? String((node as HTMLInputElement).value)
            : node.isContentEditable
              ? (node.textContent ?? "")
              : "";
        const current = attr("aria-current");
        return {
          key,
          role,
          name,
          kind: kind as
            "link" | "text" | "readonly" | "toggle" | "select" | "range" | "file" | "button",
          href,
          external,
          newTab: tag === "a" && (node as HTMLAnchorElement).target === "_blank",
          // A text field that asks for digits takes a number like a number
          // field does.
          inputType:
            node.getAttribute("inputmode") === "numeric" && !["number", "tel"].includes(type)
              ? "number"
              : type,
          maxLength:
            (node as HTMLInputElement).maxLength > 0 ? (node as HTMLInputElement).maxLength : 0,
          state: [
            attr("aria-expanded"),
            attr("aria-pressed"),
            attr("aria-checked"),
            attr("aria-selected"),
            attr("aria-valuenow"),
            current,
            attr("data-state"),
            checked,
            value,
          ].join(","),
          chosen:
            attr("aria-pressed") === "true" ||
            attr("aria-selected") === "true" ||
            attr("aria-checked") === "true" ||
            (current !== "" && current !== "false") ||
            ["on", "active", "checked"].includes(attr("data-state")) ||
            checked,
          behind: modal && !node.closest(overlay),
        };
      });
    },
    { within, skipShell, mark: SCOPE_MARK },
  );
}

// What a person could see change: the address, opened menus and dialogs, the
// control's own state, its value, the page's text and any message shown.
async function pageState(page: Page, key: string): Promise<PageState> {
  // A navigation can commit between an action and this snapshot. Resolve
  // the new document's body before reading any of its controls or text.
  return page.locator("body").evaluate((body, key) => {
    const visible = (node: Element) => {
      const box = node.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        getComputedStyle(node).visibility !== "hidden" &&
        !node.closest("[aria-hidden='true'], [hidden]")
      );
    };
    const control = document.querySelector<HTMLElement>(`[data-kova-control="${CSS.escape(key)}"]`);
    const overlays = [
      ...document.querySelectorAll(
        "[role=dialog], [role=alertdialog], dialog[open], [role=menu], [role=listbox], [data-radix-popper-content-wrapper]",
      ),
    ]
      .filter(visible)
      .filter((node) => !node.parentElement?.closest("[data-radix-popper-content-wrapper]"))
      .map((node) => {
        const name =
          node.getAttribute("aria-label") ||
          (node.getAttribute("aria-labelledby") ?? "")
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
            .join(" ")
            .trim() ||
          node.querySelector("h1, h2, h3, [role=heading]")?.textContent?.trim() ||
          "";
        const role =
          node.getAttribute("role") ||
          node.querySelector("[role=menu], [role=listbox], [role=dialog]")?.getAttribute("role") ||
          "popover";
        return `${role} "${name.replace(/\s+/g, " ").slice(0, 60)}"`;
      });
    const attrs = control
      ? [
          "aria-expanded",
          "aria-pressed",
          "aria-checked",
          "aria-selected",
          "aria-current",
          "aria-valuenow",
          "aria-valuetext",
          "aria-label",
          "data-state",
          "open",
        ]
          .map((name) => `${name}=${control.getAttribute(name)}`)
          .concat(`checked=${(control as HTMLInputElement).checked ?? ""}`)
          .join(" ")
      : "";
    return {
      url: location.pathname + location.search + location.hash,
      overlays,
      exists: Boolean(control),
      attrs,
      value:
        control && "value" in control
          ? String((control as HTMLInputElement).value)
          : (control?.textContent ?? ""),
      // A short fingerprint of the page's words, so a change of the same
      // length, like 240px becoming 242px, still counts.
      text: [...(body as HTMLElement).innerText].reduce(
        (hash, letter) => (hash * 31 + letter.charCodeAt(0)) | 0,
        0,
      ),
      // What the page's fields hold and which text in them is selected, so
      // a button that fills or selects a field counts.
      fields: [
        ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
      ]
        .map((field) =>
          ["checkbox", "radio"].includes(field.type)
            ? String((field as HTMLInputElement).checked)
            : `${field.value}@${field.selectionStart ?? ""}-${field.selectionEnd ?? ""}`,
        )
        .concat(`selected ${document.getSelection()?.toString().length ?? 0}`)
        .join("\n"),
      copies: (window as unknown as { __kovaCopies?: number }).__kovaCopies ?? 0,
      // Where the page and each scrolling list sit, so a button that scrolls,
      // like Next in a row of templates, counts.
      scroll: [...document.querySelectorAll("*")]
        .filter((node) => node.scrollLeft || node.scrollTop)
        .map((node) => `${Math.round(node.scrollLeft)},${Math.round(node.scrollTop)}`)
        .concat(`${Math.round(scrollX)},${Math.round(scrollY)}`)
        .join(";"),
      toasts: [...document.querySelectorAll("[data-sonner-toast]")]
        .map((toast) => (toast.textContent ?? "").trim())
        .join(" | ")
        .slice(0, 160),
      errors: [...document.querySelectorAll("[data-sonner-toast][data-type='error']")].map(
        (toast) => (toast.textContent ?? "").trim().slice(0, 120),
      ),
    };
  }, key);
}

async function waitForQuiet(page: Page) {
  await page.waitForTimeout(250);
  await page
    .evaluate(() =>
      Promise.race([
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
            .map((animation) => animation.finished.catch(() => undefined)),
        ),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]),
    )
    .catch(() => undefined);
}

// A value each kind of field takes, so typing into it can be checked.
// Within the field's own length limit, as a person typing would be stopped.
const sampleFor = (control: ControlInfo) =>
  sampleForType(control.inputType).slice(0, control.maxLength || undefined);
function sampleForType(inputType: string) {
  switch (inputType) {
    case "email":
      return reviewerEmail;
    case "number":
      return "3";
    case "url":
      return "https://example.com/review";
    case "tel":
      return "5555550123";
    case "date":
      return "2026-12-31";
    case "time":
      return "09:30";
    case "datetime-local":
      return "2026-12-31T09:30";
    case "month":
      return "2026-12";
    case "week":
      return "2026-W52";
    case "color":
      return "#336699";
    default:
      return "Review text";
  }
}

// The first line of a failed action, and the line of its log that says what
// stood in the way, such as another element taking the click.
function whyNotUsable(error: unknown) {
  const lines = String(error instanceof Error ? error.message : error).split("\n");
  const blocker = lines.find((line) =>
    /intercepts pointer events|not visible|not stable|outside of the viewport|not enabled|detached/.test(
      line,
    ),
  );
  // The page drew the control again after it was listed, like a list that
  // measures itself once it opens; the copy on screen has no mark to find.
  const redrawn =
    /Timeout/.test(lines[0]) && !lines.some((line) => /locator resolved to/.test(line));
  return [lines[0], blocker?.trim(), redrawn ? REDRAWN : ""]
    .filter(Boolean)
    .join(" ")
    .slice(0, 240);
}
const REDRAWN = "(the page drew it again before it could be used)";

// Does what a person does with a control, without judging the result: types
// into a field, picks another choice in a list, moves a slider, or clicks.
// Says "rescrolled" when it had to scroll the control further to click it.
async function perform(page: Page, control: ControlInfo): Promise<"rescrolled" | void> {
  const target = page.locator(`[data-kova-control=${JSON.stringify(control.key)}]`).first();
  switch (control.kind) {
    case "text":
      await target.fill(sampleFor(control), { timeout: 5_000 });
      return;
    case "select": {
      const current = await target.inputValue();
      const next = await target.evaluate(
        (node, current) =>
          [...(node as HTMLSelectElement).options].find(
            (option) => !option.disabled && option.value !== current,
          )?.value,
        current,
      );
      if (next !== undefined) await target.selectOption(next, { timeout: 5_000 });
      return;
    }
    case "range": {
      // A slider already at its top moves down instead.
      const atTop = await target.evaluate((node) => {
        const now = Number(node.getAttribute("aria-valuenow") ?? (node as HTMLInputElement).value);
        const top = Number(
          node.getAttribute("aria-valuemax") ?? ((node as HTMLInputElement).max || "100"),
        );
        return Number.isFinite(now) && Number.isFinite(top) && now >= top;
      });
      await target.focus();
      await page.keyboard.press(atTop ? "ArrowLeft" : "ArrowRight");
      await page.keyboard.press(atTop ? "ArrowLeft" : "ArrowRight");
      return;
    }
    case "file":
      return;
    default:
      // Point at it first, as a person does, so a control that shows on
      // hover, like Copy beside a message, can take the click.
      await target.hover({ force: true, timeout: 5_000 }).catch(() => undefined);
      try {
        // A theme change repaints the entire document on a shared runner.
        // Use the configured action deadline and verify the resulting theme.
        if (
          control.role === "option" &&
          /^(Dark|Light)$/.test(control.name) &&
          nameOf(scopeOf(control.key) ?? "") === "Theme"
        ) {
          await target.click();
          await expect(page.locator("html")).toHaveClass(
            control.name === "Dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
          );
        } else if (control.name === "Reset appearance") {
          await target.click();
        } else {
          await target.click({ timeout: 5_000 });
        }
      } catch (error) {
        // Something fixed in place, like the message box, can cover a control
        // scrolled only just into view; a person scrolls it further, so the
        // check tries it at the middle and the top of its list too.
        if (!/intercepts pointer events/.test(String(error))) throw error;
        // A short message over it, like "Public link copied", goes away on
        // its own, but not while the pointer rests on it; a person moves the
        // pointer and waits for it to go.
        if (/data-sonner-toast|group-\[\.toast\]/.test(String(error))) {
          await page.mouse.move(0, 0);
          await page
            .waitForFunction(() => !document.querySelector("[data-sonner-toast]"), null, {
              timeout: 15_000,
            })
            .catch(() => undefined);
          await target.hover({ force: true, timeout: 2_000 }).catch(() => undefined);
          const clicked = await target
            .click({ timeout: 5_000 })
            .then(() => true)
            .catch(() => false);
          if (clicked) return;
        }
        for (const block of ["center", "start"] as const) {
          await target.evaluate((node, block) => node.scrollIntoView({ block }), block);
          await target.hover({ force: true, timeout: 2_000 }).catch(() => undefined);
          const clicked = await target
            .click({ timeout: 2_000 })
            .then(() => true)
            .catch(() => false);
          if (clicked) return "rescrolled";
        }
        throw error;
      }
  }
}

// Uses one control the way a person would and says what happened. A field
// gets its first value back afterwards, so the next control sees the page as
// it was.
async function exerciseControl(
  page: Page,
  control: ControlInfo,
  // Runs while a field still holds the typed text, to find what typing shows.
  whileTyped?: () => Promise<void>,
): Promise<ControlUse> {
  const target = page.locator(`[data-kova-control=${JSON.stringify(control.key)}]`).first();
  if (control.kind === "link") {
    if (/^(mailto|tel|sms):/.test(control.href))
      return { result: `opens ${control.href.split(":")[0]} to ${control.href.slice(0, 80)}` };
    if (control.external) {
      if (!/^https:\/\//.test(control.href))
        return { result: "link", problem: `links to ${control.href.slice(0, 100)}, not https` };
      return { result: `links to ${new URL(control.href).host}${new URL(control.href).pathname}` };
    }
    const url = new URL(control.href);
    if (control.newTab) {
      const response = await page.request.get(control.href).catch(() => null);
      const status = response?.status() ?? 0;
      return status >= 200 && status < 400
        ? { result: `opens ${url.pathname} in a new tab` }
        : { result: "link", problem: `new tab link to ${url.pathname} answers HTTP ${status}` };
    }
  }
  if (control.kind === "file") return { result: "file field (opened through its button)" };
  if (control.kind === "readonly") return { result: "read-only text" };
  // Brought into view first, so the scrolling that every click starts with
  // isn't counted as what the control did.
  await target.scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => undefined);
  const before = await pageState(page, control.key);
  // A form's send button with a required field left empty, where the
  // browser itself asks for the field.
  const unfilledForm = await target
    .evaluate(
      (node) =>
        node instanceof HTMLButtonElement &&
        node.type === "submit" &&
        Boolean(node.form) &&
        !node.form!.checkValidity(),
    )
    .catch(() => false);
  const extra: string[] = [];
  const chooser = page.waitForEvent("filechooser", { timeout: 1000 }).then(
    () => extra.push("opens a file chooser"),
    () => undefined,
  );
  const popup = page.waitForEvent("popup", { timeout: 1000 }).then(
    async (opened) => {
      // A new tab may still show a blank address while it starts loading.
      await opened.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => undefined);
      const address = opened.url();
      extra.push(
        `opens a new tab at ${URL.canParse(address) ? new URL(address).pathname : address || "a blank page"}`,
      );
      await opened.close().catch(() => undefined);
    },
    () => undefined,
  );
  const download = page.waitForEvent("download", { timeout: 1000 }).then(
    (file) => extra.push(`downloads ${file.suggestedFilename()}`),
    () => undefined,
  );
  // Data the control asked the app for, like a list it reloads.
  let requests = 0;
  const onRequest = (request: Request) => {
    if (["fetch", "xhr", "document"].includes(request.resourceType())) requests += 1;
  };
  page.on("request", onRequest);
  // Scrolling the check did itself to reach the control isn't its result.
  let rescrolled: boolean;
  try {
    if (control.kind === "text") {
      const value = sampleFor(control);
      await target.fill(value, { timeout: 5_000 });
      const typed = await target
        .evaluate((node) =>
          "value" in node ? String((node as HTMLInputElement).value) : (node.textContent ?? ""),
        )
        .catch(() => "");
      await waitForQuiet(page);
      await whileTyped?.();
      await target.fill(before.value, { timeout: 5_000 }).catch(() => undefined);
      await waitForQuiet(page);
      return typed.includes(value) || (control.inputType === "number" && typed === value)
        ? { result: "accepts typing" }
        : { result: "field", problem: `typed "${value}" but the field shows "${typed}"` };
    }
    if (control.kind === "select") {
      const current = await target.inputValue();
      const choices = await target.evaluate(
        (node) =>
          [...(node as HTMLSelectElement).options].filter((option) => !option.disabled).length,
      );
      if (choices < 2) return { result: "list with one choice" };
      await perform(page, control);
      const chosen = await target.inputValue();
      return chosen === current
        ? { result: "list", problem: `picking another choice left it on "${current}"` }
        : { result: `changes to "${chosen}"` };
    }
    try {
      rescrolled = (await perform(page, control)) === "rescrolled";
    } catch (error) {
      // A message that closes itself can sit over a control for a few
      // seconds; a person waits for it, and so does the check, once.
      if (!/sonner|toast/i.test(String(error))) throw error;
      await page
        .locator("[data-sonner-toast]")
        .first()
        .waitFor({ state: "detached", timeout: 15_000 })
        .catch(() => undefined);
      rescrolled = (await perform(page, control)) === "rescrolled";
    }
    // The listener stays on until the page is quiet, since what a control
    // asks for often starts after the click itself.
    await waitForQuiet(page);
    await Promise.all([chooser, popup, download]);
  } catch (error) {
    return { result: "not usable", problem: `could not be used: ${whyNotUsable(error)}` };
  } finally {
    page.off("request", onRequest);
  }
  const after = await pageState(page, control.key);
  const opened = after.overlays.filter((overlay) => !before.overlays.includes(overlay));
  const closed = before.overlays.filter((overlay) => !after.overlays.includes(overlay));
  const changes = [...extra];
  if (after.url !== before.url) {
    const heading = await page
      .locator("h1")
      .first()
      .textContent({ timeout: 3_000 })
      .catch(() => "");
    if (/couldn.t load|doesn.t exist|not found|404/i.test(heading ?? ""))
      return {
        result: `goes to ${after.url}`,
        problem: `goes to ${after.url}, which shows "${heading}"`,
      };
    changes.push(`goes to ${after.url}`);
  }
  if (opened.length) changes.push(`opens ${opened.join(", ")}`);
  if (closed.length) changes.push(`closes ${closed.join(", ")}`);
  if (after.attrs !== before.attrs && after.exists) changes.push("changes its own state");
  if (after.value !== before.value && after.exists && control.kind !== "button")
    changes.push("changes its value");
  if (after.toasts && after.toasts !== before.toasts)
    changes.push(`shows "${after.toasts.slice(0, 80)}"`);
  // An error message is a finding even though something visibly happened.
  // Where it says the review has no service for the step, the review
  // account's fake server is what needs work, so it is named apart.
  const error = after.errors.find((message) => !before.errors.includes(message));
  // A message that tells the person what to do first, like "Select some text
  // in the response first", is the control working as meant without it.
  if (error && /^(Select|Choose|Enter|Type|Add|Pick) .* first\b/.test(error))
    return { result: `asks the person to act first: "${error}"`, opened: opened[0] };
  if (error)
    return /not connected in the local review/.test(error)
      ? {
          result: changes.join("; "),
          problem: `needs the review server: shows "${error}"`,
          opened: opened[0],
        }
      : { result: changes.join("; "), problem: `shows an error: "${error}"`, opened: opened[0] };
  if (!after.exists && !changes.length) changes.push("removes itself from the page");
  if (!changes.length && after.text !== before.text) changes.push("changes the page");
  if (after.copies > before.copies) changes.push("copies to the clipboard");
  if (!changes.length && after.fields !== before.fields) changes.push("changes a field");
  if (!changes.length && after.scroll !== before.scroll && !rescrolled) changes.push("scrolls");
  if (!changes.length && requests) changes.push(`reloads its data (${requests} requests)`);
  if (!changes.length && control.kind === "link") {
    const here = new URL(page.url());
    const there = new URL(control.href);
    if (here.pathname === there.pathname && here.search === there.search)
      return { result: "links to the page already shown" };
  }
  if (!changes.length && control.chosen) return { result: "already chosen" };
  if (
    !changes.length &&
    /^select\b/i.test(control.name) &&
    (await page.evaluate(() => {
      const field = document.activeElement;
      return field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
        ? field.value.length > 0 &&
            field.selectionStart === 0 &&
            field.selectionEnd === field.value.length
        : (document.getSelection()?.toString().length ?? 0) > 0;
    }))
  )
    return { result: "selects the text" };
  if (!changes.length && unfilledForm)
    return { result: "the browser asks for the form's required fields" };
  if (!changes.length && /\breset\b|\bdefaults?\b|\buse theme color\b/i.test(control.name))
    return { result: "already at the default" };
  if (!changes.length)
    return { result: "nothing happened", problem: "using it changed nothing a person could see" };
  return { result: changes.join("; "), opened: opened[0] };
}

// Marks the menu or dialog that a control just opened, so the controls in it
// can be listed with it.
async function markScope(page: Page, opened: string, key: string) {
  return page
    .evaluate(
      ({ opened, key }) => {
        const name = (node: Element) =>
          (
            node.getAttribute("aria-label") ||
            (node.getAttribute("aria-labelledby") ?? "")
              .split(/\s+/)
              .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
              .join(" ")
              .trim() ||
            node.querySelector("h1, h2, h3, [role=heading]")?.textContent?.trim() ||
            ""
          )
            .replace(/\s+/g, " ")
            .slice(0, 60);
        const match = [
          ...document.querySelectorAll(
            "[role=dialog], [role=alertdialog], dialog[open], [role=menu], [role=listbox], [data-radix-popper-content-wrapper]",
          ),
        ]
          .reverse()
          .find((node) => {
            const box = node.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.height > 0 &&
              !node.closest("[aria-hidden='true'], [hidden]") &&
              !node.hasAttribute("data-kova-scope") &&
              opened.includes(`"${name(node)}"`)
            );
          });
        match?.setAttribute("data-kova-scope", key);
        return Boolean(match);
      },
      { opened, key },
    )
    .catch(() => false);
}

// The page's address, its open menus and dialogs and the state of every
// control on it, to tell whether it is still as it first settled.
async function signature(page: Page, skipShell: boolean) {
  const controls = await listControls(page, null, skipShell);
  const state = await pageState(page, "");
  return [
    state.url,
    ...state.overlays,
    ...controls.map((item) => `${item.key}=${item.state}`),
  ].join("\n");
}

// Opens the page as it first loads for this account: what earlier controls
// saved in the browser, like a theme, a filter, a pinned chat or a deleted
// item, is cleared and the review account's data is set up again. Saved
// databases are emptied rather than deleted: in WebKit a deletion waits on
// the page just left and can hold up the next page's start, while emptying
// one waits on nothing.
async function freshPage(page: Page, path: string) {
  await page
    .evaluate(async () => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        /* The page may not allow storage. */
      }
      const databases = (await indexedDB.databases?.().catch(() => [])) ?? [];
      const empty = (name: string) =>
        new Promise<void>((resolve) => {
          const opening = indexedDB.open(name);
          opening.onerror = opening.onblocked = () => resolve();
          opening.onsuccess = () => {
            const database = opening.result;
            const stores = [...database.objectStoreNames];
            if (!stores.length) {
              database.close();
              return resolve();
            }
            const clearing = database.transaction(stores, "readwrite");
            for (const store of stores) clearing.objectStore(store).clear();
            clearing.oncomplete =
              clearing.onerror =
              clearing.onabort =
                () => {
                  database.close();
                  resolve();
                };
          };
        });
      // Each database gets two seconds, so a busy one can't hold up the check.
      await Promise.all(
        databases
          .filter((database) => database.name)
          .map((database) =>
            Promise.race([empty(database.name!), new Promise((done) => setTimeout(done, 2_000))]),
          ),
      );
    })
    .catch(() => undefined);
  local?.review.resetReviewServer(page);
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  if (path === "/reset-password")
    await expect(page.getByRole("button", { name: "Back to KovaGPT", exact: true })).toBeVisible({
      timeout: 20_000,
    });
  await settle(page);
}

// Finds a control by its key, waiting up to three seconds for one that
// appears a moment after the step before it, like a list of templates that
// loads after its button is pressed.
async function findControl(page: Page, key: string, skipShell: boolean) {
  for (let tries = 0; ; tries += 1) {
    const control = (await listControls(page, scopeOf(key), skipShell)).find(
      (item) => item.key === key,
    );
    if (control || tries >= 12) return control;
    await page.waitForTimeout(250);
  }
}

// Opens the page fresh and repeats the steps that lead to a control: the
// menus and dialogs it sits in, and anything used first to make it appear,
// like typing that enables Send.
async function replay(page: Page, path: string, steps: string[], skipShell: boolean) {
  await freshPage(page, path);
  // The field typed into last, with what it held before. Using a field the
  // first time puts its value back afterwards, so a step found after that,
  // like a tab under a search box's "No settings found", may need it back.
  let typed: { key: string; value: string } | null = null;
  for (const step of steps) {
    const attempt = async () => {
      const control = await findControl(page, step, skipShell);
      if (!control) return null;
      const value =
        control.kind === "text"
          ? await page
              .locator(`[data-kova-control=${JSON.stringify(control.key)}]`)
              .first()
              .inputValue()
              .catch(() => null)
          : null;
      await perform(page, control);
      return { control, value };
    };
    const before = await pageState(page, step);
    let used = await attempt().catch(() => null);
    if (!used && typed) {
      // Put the field back, as the first time did, and try once more.
      await page
        .locator(`[data-kova-control=${JSON.stringify(typed.key)}]`)
        .first()
        .fill(typed.value, { timeout: 5_000 })
        .catch(() => undefined);
      typed = null;
      await waitForQuiet(page);
      used = await attempt().catch(() => null);
    }
    if (!used) return false;
    typed =
      used.control.kind === "text" && used.value !== null
        ? { key: used.control.key, value: used.value }
        : typed;
    await waitForQuiet(page);
    // As long as a control's own use waits for a file chooser, a new tab or
    // a download, so the next step meets the page as it did the first time.
    await page.waitForTimeout(1_000);
    const after = await pageState(page, step);
    const opened = after.overlays.find((overlay) => !before.overlays.includes(overlay));
    if (opened) await markScope(page, opened, step);
  }
  return true;
}

const INTERACTION_SURFACES = SURFACES.filter((surface) => !surface.open && !surface.loading);

// Controls that delete, sign out or reset change what the others are found
// on, so they are used after all the others, and signing out comes last.
const changesWhatFollows = (control: ControlInfo) =>
  /\b(delete|remove|archive|clear|reset|log ?out|sign ?out|disconnect|revoke|leave)\b/i.test(
    control.name,
  );
const endsTheSession = (key: string) => /\b(log ?out|sign ?out)\b/i.test(nameOf(key));

for (const surface of INTERACTION_SURFACES) {
  for (const state of surface.states) {
    if (live) continue;
    // Every control in each theme, on every screen.
    for (const theme of THEMES) {
      test(`every control | ${surface.name} | ${state} | ${theme} | standard`, async ({
        page,
      }, info) => {
        // Up to MAX_CONTROLS controls at several seconds each; the busiest
        // page, chat with its history, uses about 800 once every control is
        // followed as deep as it goes.
        test.setTimeout(210 * 60_000);
        const problems = watchProblems(page);
        // Requests the review account's fake server has no answer for, named by
        // their address or server function, so the fake server can learn them.
        const { resolveFixtureFunctionName } = local!.functions;
        const unserved: string[] = [];
        page.on("response", (response) => {
          const url = new URL(response.url());
          if (response.status() !== 503 || !/^\/(api|_serverFn)\//.test(url.pathname)) return;
          const name = url.pathname.startsWith("/_serverFn/")
            ? (resolveFixtureFunctionName(url.pathname.split("/").at(-1)!) ??
              "an unknown server function")
            : url.pathname;
          unserved.push(`${response.request().method()} ${name}`);
        });
        await prepare(page, state, theme, "standard");
        await surface.serve?.(page);
        // The shared navigation is used on the home page; elsewhere only the
        // page's own controls are.
        const skipShell = surface.path !== "/";
        const findings: Finding[] = [];
        const lines: string[] = [];
        // Each entry is the list of steps that leads to a control, with that
        // control last: the menus and dialogs it sits in, and any control used
        // first to make it appear.
        const queue: string[][] = [];
        // Deleting, resetting and signing out go after everything else.
        const finale: string[][] = [];
        const known = new Set<string>();
        // Said once: a page left reachable behind a dialog stays that way for
        // every step after.
        let exposedOnce = false;
        const done = new Set<string>();
        // The controls already found in each menu or dialog, by its name.
        const overlaysSeen = new Map<string, Set<string>>();
        const enqueue = (steps: string[], items: ControlInfo[], first: boolean) => {
          const fresh = items.filter((item) => !known.has(item.key));
          for (const item of fresh) known.add(item.key);
          // Removing the bookmark restores the starting state. Use its inverse
          // on this very reply before leaving the chat or clearing storage.
          if (nameOf(steps.at(-1) ?? "") === "Save to Library") {
            const undo = fresh.findIndex((item) => item.name === "Remove from Library");
            if (undo !== -1) queue.unshift([...steps, fresh.splice(undo, 1)[0].key]);
          }
          const later = fresh.filter((item) => !changesWhatFollows(item));
          if (first) queue.unshift(...later.map((item) => [...steps, item.key]));
          else queue.push(...later.map((item) => [...steps, item.key]));
          finale.push(...fresh.filter(changesWhatFollows).map((item) => [...steps, item.key]));
        };
        // The steps taken since the page was last opened fresh.
        let trail: string[] = [];
        let used = 0;
        await freshPage(page, surface.path);
        // A page still loading, like reset password checking its link, shows
        // its controls only once it settles; a person waits for that, so the
        // check waits until the page's text stays the same for a moment.
        const text = () =>
          page
            .locator("body")
            .innerText()
            .catch(() => "");
        for (let waited = 0, last = await text(), same = 0; waited < 20_000 && same < 3;) {
          await page.waitForTimeout(500);
          waited += 500;
          const now = await text();
          same = now === last ? same + 1 : 0;
          last = now;
        }
        const start = await signature(page, skipShell);
        const first = await pageState(page, "");
        // Still on this page: the same address, with any menu or dialog it
        // opened with still open. Controls found after leaving it belong to the
        // page it went to, which has its own check if it is a main page.
        const onThisPage = async () => {
          const now = await pageState(page, "");
          return (
            now.url.split(/[?#]/)[0] === first.url.split(/[?#]/)[0] &&
            first.overlays.every((overlay) => now.overlays.includes(overlay))
          );
        };
        enqueue([], await listControls(page, null, skipShell), false);
        while ((queue.length || finale.length) && used < MAX_CONTROLS) {
          let chain = queue.shift();
          if (!chain) {
            const next = finale.findIndex((steps) => !endsTheSession(steps.at(-1)!));
            chain = finale.splice(next === -1 ? 0 : next, 1)[0];
          }
          const key = chain.at(-1)!;
          if (done.has(key)) continue;
          done.add(key);
          const steps = chain.slice(0, -1);
          const where = steps.map(nameOf).join(" > ");
          const label = `${where ? `${where} > ` : ""}${labelOf(key).replace(" ", ' "')}"`;
          // Reach the control from the page as it first settled, or from the
          // menu or dialog it sits in if that is still open from the steps
          // that lead to it.
          const scope = scopeOf(key);
          // A control on the page itself is used straight after its steps only
          // if nothing else was used since; one in a menu or dialog may follow
          // others used in the same menu or dialog while it stays open.
          const stillOpen =
            steps.length > 0 &&
            steps.every((step, index) => trail[index] === step) &&
            (scope === null
              ? trail.length === steps.length
              : await page
                  .evaluate((scope) => {
                    const node = document.querySelector(`[data-kova-scope="${CSS.escape(scope)}"]`);
                    if (!node || node.closest("[aria-hidden='true'], [inert]")) return false;
                    const box = node.getBoundingClientRect();
                    if (box.width <= 0 || box.height <= 0) return false;
                    // Nothing else, like a list another control opened, may sit
                    // on top of it.
                    const top = [
                      ...document.querySelectorAll(
                        "[role=dialog], [role=alertdialog], dialog[open], [role=menu], [role=listbox], [data-radix-popper-content-wrapper]",
                      ),
                    ]
                      .filter((overlay) => {
                        const area = overlay.getBoundingClientRect();
                        return area.width > 0 && area.height > 0;
                      })
                      .at(-1);
                    return !top || top === node || node.contains(top) || top.contains(node);
                  }, scope)
                  .catch(() => false));
          const reused = steps.length > 0 && stillOpen;
          if (!steps.length) {
            if ((await signature(page, skipShell)) !== start) {
              // Most menus and dialogs close with Escape; a fresh page covers
              // the rest.
              await page.keyboard.press("Escape").catch(() => undefined);
              await waitForQuiet(page);
              if ((await signature(page, skipShell)) !== start) await freshPage(page, surface.path);
            }
            trail = [];
          } else if (!stillOpen) {
            if (!(await replay(page, surface.path, steps, skipShell))) {
              findings.push({
                check: "coverage",
                detail: `${label} could not be reached again: a step before it was gone`,
              });
              trail = [];
              continue;
            }
            trail = [...steps];
          }
          let control = await findControl(page, key, skipShell);
          // In a menu or dialog left open, a control used before may have
          // changed what this one sits beside, like moving a sidebar item;
          // starting again finds it as a person would.
          if (!control && reused && (await replay(page, surface.path, steps, skipShell))) {
            trail = [...steps];
            control = await findControl(page, key, skipShell);
          }
          if (!control) {
            // Say what was there instead, so the cause can be found.
            const there = await listControls(page, scope, skipShell);
            const now = await pageState(page, "");
            findings.push({
              check: "coverage",
              detail: `${label} was gone when its turn came: ${there.length} controls in its place${
                there.length
                  ? `, like ${there
                      .slice(0, 3)
                      .map((item) => `"${item.name}"`)
                      .join(", ")}`
                  : ""
              }, at ${now.url}${now.overlays.length ? ` with ${now.overlays.join(", ")}` : ""}`,
            });
            continue;
          }
          const errorsBefore = problems.length;
          const unservedBefore = unserved.length;
          // However deep they go: the controls inside what this one opened, and
          // any that using it made appear, like Send once a message is typed.
          // Each is used once, so a path ends where it only meets controls
          // already used.
          // A control found after this one is reached again by repeating
          // everything done since the page was opened fresh, other controls
          // used in the same menu included, since what it needs may come from
          // them, like Unpin after Pin.
          let reached = [...trail, key];
          const appear = async () => {
            if (!(await onThisPage())) return;
            // Behind a menu or dialog that a step opened, the page's own
            // controls wait until it closes, as they do for a person.
            const covered = (await pageState(page, "")).overlays.some(
              (overlay) => !first.overlays.includes(overlay),
            );
            const look = async () => [
              ...(scope ? await listControls(page, scope, skipShell) : []),
              ...(covered ? [] : await listControls(page, null, skipShell)),
            ];
            // Only controls still there a moment later, not ones that show for
            // a moment while the page redraws.
            const seen = await look();
            await page.waitForTimeout(500);
            const later = await look();
            const again = new Set(later.map((item) => item.key));
            enqueue(
              reached,
              seen.filter((item) => again.has(item.key) && !item.behind),
              false,
            );
            // The page behind an open dialog is hidden from screen readers
            // too; if it stays reachable after this step, that's a problem.
            const exposed = later.filter((item) => item.behind && !known.has(item.key));
            if (exposed.length && !exposedOnce) {
              await page.waitForTimeout(2000);
              const still = new Set(
                (await look()).filter((item) => item.behind).map((item) => item.key),
              );
              const left = exposed.filter((item) => still.has(item.key));
              exposedOnce = left.length > 0;
              if (left.length)
                findings.push({
                  check: "interaction",
                  detail: `${label}: the page behind the open dialog stays reachable by screen readers afterwards, like ${left
                    .slice(0, 3)
                    .map((item) => `${item.role} "${item.name}"`)
                    .join(", ")}`,
                });
            }
          };
          let outcome = await exerciseControl(page, control, appear);
          // Inside a menu or dialog left open by the control before it, another
          // control may still be in the way; a person would start again, so
          // the check does too, once. The same goes for a control the page
          // drew again before it could be used, which a person simply uses.
          if (outcome.result === "not usable" && (reused || outcome.problem?.includes(REDRAWN))) {
            const again =
              (await replay(page, surface.path, steps, skipShell)) &&
              (await findControl(page, key, skipShell));
            trail = [...steps];
            reached = [...trail, key];
            if (again) outcome = await exerciseControl(page, again, appear);
          }
          used += 1;
          trail.push(key);
          lines.push(`${label} | ${outcome.result}`);
          if (outcome.problem && !surface.expectedProblem?.test(outcome.problem))
            findings.push({ check: "interaction", detail: `${label}: ${outcome.problem}` });
          for (const detail of problems.slice(errorsBefore))
            if (!surface.expectedError?.test(detail))
              findings.push({ check: "errors", detail: `${label}: ${detail}` });
          const asked = [...new Set(unserved.slice(unservedBefore))];
          if (asked.length)
            findings.push({
              check: "review server",
              detail: `${label}: the review server has no answer for ${asked.join(", ")}`,
            });
          // Settings opened from another page, like the account menu on chat,
          // is the same dialog the Settings tests open, and they use every
          // control in each of its sections; here it only has to open.
          const settingsElsewhere =
            outcome.opened === 'dialog "Settings"' && !surface.name.startsWith("settings ");
          if (settingsElsewhere)
            lines.push(`${label} | its controls are used by the Settings tests`);
          if (
            outcome.opened &&
            !settingsElsewhere &&
            (await onThisPage()) &&
            (await markScope(page, outcome.opened, key))
          )
            enqueue(
              reached,
              (await listControls(page, key, skipShell)).filter((item) => {
                // The same menu or dialog reached another way, like Settings
                // from both Profile and Settings in the account menu, is
                // only gone through once.
                const seen = overlaysSeen.get(outcome.opened!) ?? new Set<string>();
                overlaysSeen.set(outcome.opened!, seen);
                const id = `${item.role}|${item.name}`;
                if (seen.has(id)) return false;
                seen.add(id);
                return true;
              }),
              true,
            );
          if (control.kind !== "text") await appear();
        }
        // A page whose every-control check found nothing to use proves
        // nothing, so it says so.
        if (!lines.length)
          findings.push({ check: "coverage", detail: "no control was found to use on the page" });
        const left = queue.length + finale.length;
        if (left)
          findings.push({
            check: "coverage",
            detail: `${left} more controls past the limit of ${MAX_CONTROLS} were not used`,
          });
        for (const line of lines)
          console.log(`[controls] ${info.project.name} | ${surface.name} | ${state} | ${line}`);
        console.log(
          `[controls-summary] ${info.project.name} | ${surface.name} | ${state} | ${lines.length} controls used, ${findings.length} problems`,
        );
        report(info, findings);
      });
    }
  }
}
