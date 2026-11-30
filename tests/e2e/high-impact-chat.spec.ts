import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { installAuthenticatedFixture } from "./authenticated-fixture";
import { waitForKovaHydration } from "./hydration";
import {
  closeCurrentSettings,
  dismissMobileSidebar,
  openCurrentSettings,
  chooseSettingsSection,
  revealSidebar,
  usesSidebarDrawer,
} from "./current-ui";

const projects = new Set(["phone-390x844", "desktop-1440x900"]);

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!projects.has(testInfo.project.name));
  if (!testInfo.title.startsWith("signed-out"))
    await fixture(page, "light", true, false, "free", {
      preserveStorageOnReload: testInfo.title.startsWith("archived chats"),
    });
});

test("web answers expose their real sources instead of a placeholder action", async ({ page }) => {
  const sourcesEvent = {
    choices: [
      {
        delta: {
          kind: "web_sources",
          sources: [
            {
              id: "src-1",
              title: "Launch report",
              url: "https://reader:secret@example.com/report#details",
              domain: "spoofed.invalid",
              snippet: "Verified launch details.",
            },
            {
              id: "src-2",
              title: "Pricing page",
              url: "https://docs.example.org/pricing",
              domain: "docs.example.org",
            },
            {
              id: "unsafe",
              title: "Unsafe result",
              url: "javascript:alert(1)",
              domain: "unsafe.invalid",
            },
            {
              id: "expanded",
              title: "Expanded URL",
              url: `https://example.net/${"é".repeat(400)}`,
              domain: "example.net",
            },
          ],
        },
      },
    ],
  };
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body:
        `data: ${JSON.stringify(sourcesEvent)}\n\n` +
        'data: {"choices":[{"delta":{"content":"The launch report confirms the update."}}]}\n\ndata: [DONE]\n\n',
    });
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Find the launch details");
  await page.getByRole("button", { name: "Send message" }).click();

  await page.getByRole("button", { name: "Activity", exact: true }).click();
  const sources = page.locator(".kova-conversation-outputs");
  await sources.getByText("Web search", { exact: true }).click();
  await expect(sources.getByRole("link", { name: /Launch report/ })).toHaveAttribute(
    "href",
    "https://example.com/report",
  );
  await expect(sources.getByText("example.com", { exact: true })).toBeVisible();
  await expect(sources).not.toContainText("reader:secret");
  await expect(sources).not.toContainText("spoofed.invalid");
  await expect(sources).not.toContainText("Unsafe result");
  await expect(sources).not.toContainText("Expanded URL");
  await expect(sources.getByText("docs.example.org", { exact: true })).toBeVisible();
});

test("stopping before the first token preserves an honest response with immediate retry", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    let chatRequests = 0;
    const requestTools: unknown[] = [];
    Reflect.defineProperty(window, "__kovaRequestTools", { value: requestTools });
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.endsWith("/api/chat")) return originalFetch(input, init);
      if (typeof init?.body === "string") requestTools.push(JSON.parse(init.body).clientTool);
      chatRequests += 1;
      if (chatRequests > 1) {
        return new Response(
          'data: {"choices":[{"delta":{"content":"Recovered response"}}]}\n\ndata: [DONE]\n\n',
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        );
      }

      const signal = init?.signal;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"choices":[{"delta":{"kind":"activity","tool":"search_web","label":"Searching the web","status":"running"}}]}\n\ndata: {"choices":[{"delta":{"kind":"image_pending"}}]}\n\ndata: {"choices":[{"delta":{"content":"Partial response"}}]}\n\n',
              ),
            );
            const abort = () =>
              controller.error(signal?.reason ?? new DOMException("Aborted", "AbortError"));
            if (signal?.aborted) abort();
            else signal?.addEventListener("abort", abort, { once: true });
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    };
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await openCurrentSettings(page);
  await chooseSettingsSection(page, "Responses");
  const search = page.getByRole("switch", { name: "Live web search", exact: true });
  await search.check();
  await closeCurrentSettings(page);
  if (await page.getByRole("dialog", { name: "Primary navigation", exact: true }).isVisible())
    await dismissMobileSidebar(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Find a mountain sunset");
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
  await page.evaluate(() => {
    // Hold buffered text until Stop flushes it, independent of runner speed.
    const requestFrame = window.requestAnimationFrame.bind(window);
    const cancelFrame = window.cancelAnimationFrame.bind(window);
    const held = new Map<number, FrameRequestCallback>();
    let nextId = -1;
    window.requestAnimationFrame = (callback) => {
      const id = nextId--;
      held.set(id, callback);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      if (id < 0) held.delete(id);
      else cancelFrame(id);
    };
    Reflect.defineProperty(window, "__kovaRestoreAnimationFrames", {
      value: () => {
        window.requestAnimationFrame = requestFrame;
        window.cancelAnimationFrame = cancelFrame;
        for (const callback of held.values()) requestFrame(callback);
        held.clear();
      },
    });
  });
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.locator("[data-chat-loading]").filter({ hasText: "Generating image" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stop generating" }).click();
  await page.evaluate(() =>
    (
      window as unknown as { __kovaRestoreAnimationFrames: () => void }
    ).__kovaRestoreAnimationFrames(),
  );

  await expect(page.getByText("Response stopped", { exact: true })).toBeVisible();
  await expect(page.locator(".kova-assistant-message").last()).toContainText("Partial response");
  await expect(
    page.locator("[data-chat-loading]").filter({ hasText: "Generating image" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Search the web" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry stopped response" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop generating" })).toHaveCount(0);

  await page.getByRole("button", { name: "Retry stopped response" }).click();
  await expect(page.locator(".kova-assistant-message").last()).toContainText("Recovered response");
  await expect(page.getByText("Response stopped", { exact: true })).toHaveCount(0);
  await expect(page.locator(".kova-user-message")).toHaveCount(1);
  await expect(page.locator(".kova-assistant-message")).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { __kovaRequestTools: unknown[] }).__kovaRequestTools.slice(),
      ),
    )
    .toEqual([null, null]);
});

test("a late stopped request cannot clear the streaming state of its retry", async ({ page }) => {
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    let chatRequests = 0;
    const requestState = {
      count: 0,
      firstSettled: false,
      releaseFirst: () => {},
      completeRetry: () => {},
    };
    Reflect.defineProperty(window, "__kovaChatRequestState", { value: requestState });
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.endsWith("/api/chat")) return originalFetch(input, init);
      chatRequests += 1;
      requestState.count = chatRequests;
      if (chatRequests === 1) {
        // Model an abort-insensitive auth/preflight wait that settles after Retry starts.
        await new Promise<void>((resolve) => {
          requestState.releaseFirst = resolve;
        });
        requestState.firstSettled = true;
        return new Response("data: [DONE]\n\n", {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }
      return new Response(
        new ReadableStream({
          start(controller) {
            requestState.completeRetry = () => {
              controller.enqueue(
                new TextEncoder().encode(
                  'data: {"choices":[{"delta":{"content":"Replacement complete"}}]}\n\ndata: [DONE]\n\n',
                ),
              );
              controller.close();
            };
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    };
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Explain this safely");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __kovaChatRequestState: { count: number } })
            .__kovaChatRequestState.count,
      ),
    )
    .toBe(1);
  await page.getByRole("button", { name: "Stop generating" }).click();
  await expect(page.getByText("Response stopped", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry stopped response" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __kovaChatRequestState: { count: number } })
            .__kovaChatRequestState.count,
      ),
    )
    .toBe(2);

  await page.evaluate(async () => {
    const state = (
      window as unknown as {
        __kovaChatRequestState: { releaseFirst: () => void };
      }
    ).__kovaChatRequestState;
    state.releaseFirst();
    // Flush the resolved fetch and React work before checking replacement ownership.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect(page.getByRole("button", { name: "Stop generating" })).toBeVisible();
  await page.evaluate(() => {
    (
      window as unknown as { __kovaChatRequestState: { completeRetry: () => void } }
    ).__kovaChatRequestState.completeRetry();
  });
  await expect(page.locator(".kova-assistant-message").last()).toContainText(
    "Replacement complete",
  );
});

test("a longer first-token wait shows one chat loader and remains stoppable", async ({
  page,
}, testInfo) => {
  await installAuthenticatedFixture(page);
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.endsWith("/api/chat")) return originalFetch(input, init);
      const signal = init?.signal;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"choices":[{"delta":{"kind":"activity","tool":"search_web","label":"Search complete","status":"done"}}]}\n\n',
              ),
            );
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"choices":[{"delta":{"kind":"activity","tool":"search_web","label":"Read example.org","status":"done"}}]}\n\n',
              ),
            );
            const abort = () =>
              controller.error(signal?.reason ?? new DOMException("Aborted", "AbortError"));
            if (signal?.aborted) abort();
            else signal?.addEventListener("abort", abort, { once: true });
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    };
  });

  await page.clock.install();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Work through this carefully");
  await page.getByRole("button", { name: "Send message" }).click();

  const status = page.locator("[data-chat-loading]");
  await expect(status).toHaveCount(1);
  await expect(status).toBeVisible();
  await expect(status).toHaveText("Waiting for response");
  await expect(page.getByText(/^Working for/)).toHaveCount(0);
  await page.clock.runFor(30_000);
  await expect(status).toHaveCount(1);

  if (testInfo.project.name === "desktop-1440x900") {
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await page
      .getByRole("button", { name: /^Open chat / })
      .first()
      .click();
    await expect(status).toHaveCount(1);
  }
  await expect(page.getByRole("button", { name: "Stop generating" })).toBeVisible();
  await page.getByRole("button", { name: "Stop generating" }).click();
  await expect(page.getByText("Response stopped", { exact: true })).toBeVisible();
  await expect(status).toHaveCount(0);
});

async function startAttachedConversation(
  page: import("@playwright/test").Page,
  expectedResponse: string,
) {
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles({
    name: "brief.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("topic,status\nlaunch,ready"),
  });
  await page.keyboard.press("Escape");
  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("Original prompt");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".kova-assistant-message")).toContainText(expectedResponse);
}

test("editing a prompt replaces its turn and keeps attachments", async ({ page }) => {
  let requestBody: Record<string, unknown> | undefined;
  await fixture(page, "light", true, false);
  await page.route("**/api/chat", async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Updated response"}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await startAttachedConversation(page, "Updated response");
  await page.locator(".kova-user-message").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit message", exact: true }).click();
  const editingBanner = page.getByText("Editing a previous prompt", { exact: true });
  await expect(editingBanner).toBeVisible();

  const composer = page.getByRole("textbox", { name: "Message KovaGPT" });
  await expect(composer).toHaveValue("Original prompt");
  await composer.fill("Updated prompt");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.locator(".kova-user-message")).toHaveCount(1);
  await expect(page.locator(".kova-user-message")).toContainText("Updated prompt");
  await expect(page.locator(".kova-assistant-message")).toContainText("Updated response");
  await expect(editingBanner).toHaveCount(0);

  const messages = requestBody?.messages as Array<Record<string, unknown>>;
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("Updated prompt");
  expect(messages[0].attachments).toEqual([
    expect.objectContaining({ kind: "text_file", name: "brief.csv" }),
  ]);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("regenerate resends the prompt with its attachment without duplicating the turn", async ({
  page,
}) => {
  let requestBody: Record<string, unknown> | undefined;
  await fixture(page, "light", true, false);
  await page.route("**/api/chat", async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Regenerated response"}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await startAttachedConversation(page, "Regenerated response");
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  if (await usesSidebarDrawer(page))
    await page.getByRole("button", { name: "Regenerate response", exact: true }).click();
  else await page.getByRole("menuitem", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop generating", exact: true })).toHaveCount(0);

  await expect(page.locator(".kova-user-message")).toHaveCount(1);
  await expect(page.locator(".kova-assistant-message")).toContainText("Regenerated response");
  const messages = requestBody?.messages as Array<Record<string, unknown>>;
  expect(messages).toHaveLength(1);
  expect(messages[0].attachments).toEqual([
    expect.objectContaining({ kind: "text_file", name: "brief.csv" }),
  ]);
});

test("archived chats return to history and can be permanently deleted", async ({ page }) => {
  // Three hydrated navigations and the real Undo expiry share this test budget.
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    if (localStorage.getItem("archive-cleanup-fixture-seeded")) return;
    localStorage.setItem("archive-cleanup-fixture-seeded", "true");
    const now = Date.now();
    localStorage.setItem(
      "kovagpt:archived:v2:user:22222222-2222-4222-8222-222222222222",
      JSON.stringify([
        {
          id: "archived-1",
          title: "Archived chat",
          mode: "instant",
          createdAt: now,
          updatedAt: now,
          messages: [{ id: "archived-message", role: "user", content: "Old chat" }],
        },
      ]),
    );
  });
  await test.step("Recover and permanently delete the archived chat", async () => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await revealSidebar(page);
    await expect(
      page.getByRole("button", { name: "Open chat Archived chat", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Options for Archived chat", exact: true }).click();
    const mobile = await usesSidebarDrawer(page);
    const archive = page.getByRole("menuitem", { name: "Archive", exact: true });
    await expect(archive).toHaveCount(mobile ? 1 : 0);
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    if (mobile) {
      const confirmation = page.getByRole("dialog", { name: "Delete chat?", exact: true });
      await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Open chat Archived chat", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Options for Archived chat", exact: true }).click();
      await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
      await confirmation.getByRole("button", { name: "Delete chat", exact: true }).click();
    }
    await expect(page.getByText("Chat deleted", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0, {
      timeout: 10000,
    });
    await expect(
      page.getByRole("button", { name: "Open chat Archived chat", exact: true }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("archive-cleanup-fixture-seeded"))).toBe(
      "true",
    );
  });
  await test.step("Verify deletion persists after reload", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await revealSidebar(page);
    await expect(
      page.getByRole("button", { name: "Open chat Archived chat", exact: true }),
    ).toHaveCount(0);
  });
  await test.step("Verify obsolete archive and Trash regions remain absent", async () => {
    await page.goto("/settings/privacy", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await expect(page.getByRole("region", { name: "Archived chats", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Trash", exact: true })).toHaveCount(0);
  });
});
test("signed-out chat cannot start a generation or create history", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/chat", async (route) => {
    requests++;
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"Session response"}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(
    page.getByRole("button", { name: "Continue with email", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toHaveCount(0);
  await expect(page.getByTestId("send-button")).toHaveCount(0);
  expect(requests).toBe(0);
  await expect(page.locator(".kova-chat-row")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Chat options" })).toHaveCount(0);
});

test("text files are attached as real request context and remain visible in history", async ({
  page,
}) => {
  let requestBody: Record<string, unknown> | undefined;
  await fixture(page, "light", true, false);
  await page.route("**/api/chat", async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"The total is 42."}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toBeVisible();
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles({
    name: "quarterly.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("metric,value\nrevenue,42"),
  });
  await page.keyboard.press("Escape");
  await expect(page.getByText("quarterly.csv", { exact: true })).toBeVisible();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();

  await page.getByRole("textbox", { name: "Message KovaGPT" }).fill("What is the revenue?");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.locator(".kova-user-message").last()).toContainText("What is the revenue?");
  await expect(page.getByText("quarterly.csv", { exact: true })).toBeVisible();
  await expect(page.locator(".kova-assistant-message").last()).toContainText("The total is 42.");
  const messages = requestBody?.messages as Array<{
    attachments?: Array<Record<string, unknown>>;
  }>;
  expect(messages.at(-1)?.attachments).toEqual([
    expect.objectContaining({
      kind: "text_file",
      name: "quarterly.csv",
      content: "metric,value\nrevenue,42",
      fileType: "text/csv",
    }),
  ]);

  await page.locator(".kova-user-message").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit message", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Message KovaGPT" })).toHaveValue(
    "What is the revenue?",
  );
  await expect(
    page.getByLabel("Attachments").getByText("quarterly.csv", { exact: true }),
  ).toBeVisible();
});

test("chat API rejects malformed text attachments at the server boundary", async ({ request }) => {
  const response = await request.post("/api/chat", {
    data: {
      messages: [
        {
          role: "user",
          content: "Analyze this",
          attachments: [
            { kind: "text_file", name: "empty.txt", content: "", fileType: "text/plain" },
          ],
        },
      ],
    },
  });
  expect(response.status()).toBe(400);
  await expect(response.json()).resolves.toEqual(
    expect.objectContaining({ error: "Invalid text file attachment." }),
  );
});

test("an empty completed stream shows a recoverable error instead of a blank answer", async ({
  page,
}) => {
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: "data: [DONE]\n\n",
    }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForKovaHydration(page);
  const composer = page.getByRole("textbox", { name: "Message KovaGPT" });
  await composer.fill("Show a response");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".kova-assistant-message").last()).toContainText("empty response");
  await expect(page.getByRole("button", { name: "Stop generating" })).toBeHidden();
  await composer.fill("Try a different question");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});
