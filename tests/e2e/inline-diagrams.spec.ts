import { expect, test } from "@playwright/test";
import { fixture } from "./actual-app-fixture";
import { waitForKovaHydration } from "./hydration";

const examples = [
  ["Decision flow", 'flowchart LR\n  A["Input"] --> B{"Accepted?"}\n  B -->|Yes| C["Complete"]'],
  [
    "Swimlane",
    'flowchart LR\n  subgraph Customer\n  A["Request"]\n  end\n  subgraph Team\n  B["Review"]\n  end\n  A --> B',
  ],
  ["Class diagram", "classDiagram\n  Customer --> Order\n  class Order {\n    +string id\n  }"],
  [
    "Sequence",
    "sequenceDiagram\n  participant Reader\n  participant Service\n  Reader->>Service: Request\n  Service-->>Reader: Ready",
  ],
  [
    "State diagram",
    "stateDiagram-v2\n  [*] --> Waiting\n  Waiting --> Complete\n  Complete --> [*]",
  ],
  ["Entity relationship", "erDiagram\n  CUSTOMER ||--o{ ORDER : places"],
  ["Mind map", "mindmap\n  root((Study))\n    Recall\n    Practice"],
  ["Journey", "journey\n  title Buying\n  section Evaluate\n    Compare: 4: Buyer"],
  [
    "Schedule",
    "gantt\n  title Project\n  dateFormat YYYY-MM-DD\n  section Design\n  Draft :2026-12-01, 2d",
  ],
];
for (const theme of ["light", "dark"] as const) {
  test(`inline diagrams draw in ${theme}`, async ({ page }, info) => {
    test.skip(!["desktop-1440x900", "phone-390x844"].includes(info.project.name));
    test.setTimeout(65_000);
    await fixture(page, theme, true, false, "plus");
    const content = [...examples, ["Invalid diagram", "invalid diagram declaration"]]
      .map(([title, spec]) => [title, "```mermaid", spec, "```"].join("\n"))
      .join("\n\n");
    await page.route("**/api/chat", (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
      }),
    );
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForKovaHydration(page);
    await page
      .getByRole("textbox", { name: "Message KovaGPT", exact: true })
      .fill("Draw the diagrams");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const response = page.getByRole("article", { name: "KovaGPT response" });
    await expect(response.getByRole("img", { name: "Diagram", exact: true })).toHaveCount(
      examples.length,
      { timeout: 42_000 },
    );
    await expect(
      response.getByRole("alert").filter({ hasText: "Couldn’t draw this diagram." }),
    ).toHaveCount(1);
    const diagram = response.locator("figure.kova-diagram").first();
    await expect(diagram).toHaveCSS("border-top-width", "0px");
    await expect(response.locator('pre[aria-label="Diagram source"]')).toHaveCount(0);
    await diagram.getByRole("button", { name: "Source", exact: true }).click();
    await expect(diagram.locator('pre[aria-label="Diagram source"]')).toContainText("flowchart LR");
    await diagram.getByRole("button", { name: "Diagram", exact: true }).click();
    await expect(diagram.getByRole("img", { name: "Diagram", exact: true })).toBeVisible();
  });
}
