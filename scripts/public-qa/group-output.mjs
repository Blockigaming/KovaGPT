import { connectorExamples } from "./examples.mjs";

const languages = [
  ["en", "/"],
  ["es", "/es-ES"],
  ["fr", "/fr-FR"],
  ["de", "/de-DE"],
  ["pt-BR", "/pt-BR"],
  ["ja", "/ja-JP"],
  ["ko", "/ko-KR"],
  ["ar", "/ar"],
];
const hints = {
  ".personalization-options": [
    "container with drainage",
    "drainage holes",
    "Fill a draining container",
  ],
  ".security-controls-options": ["passkey", "sign out the old laptop", "read-only access"],
  ".mobile-web-options": ["Open the conversation", "attachment button", "microphone access"],
};

export const sharedOutputs = new Set([
  ".public-example-options",
  ".overview-demo-tabs",
  ".overview-image-options",
  ".feature-story-tabs",
  ".feature-category-rail",
  ".pricing-plan-switch",
  ".filters",
  ".kova-faq-cats",
  ".library-layout",
  ".library-filters",
  ".download-platforms",
  ".gs-steps",
  ".gs-categories",
  ".demo .tabs",
  ".lang-list",
  ".thinking-options",
  ".create-images-grid",
  ".files-example-options",
  ".projects-example-options",
  ".memory-options",
  ...Object.keys(hints),
  "main [role=group]",
]);

// Build the expectation outside the browser. Never infer the expected
// question, answer or destination from the page being exercised.
export function expectedOutput(route, selector, index, label) {
  if (!sharedOutputs.has(selector)) throw Error("No output check for " + selector);
  const expected = { selector, index, label };
  if (selector === "main [role=group]") {
    const examples = connectorExamples[route]?.[label];
    if (examples?.length !== 3) throw Error("Missing examples for " + route + " " + label);
    expected.examples = examples;
  }
  if (selector === ".lang-list") expected.language = languages[index];
  if (hints[selector]) expected.hint = hints[selector][index];
  return expected;
}

// Runs unchanged in the Playwright page and SafariDriver. The pressed
// button alone cannot prove that the rest of the page switched with it.
export function groupOutput({ selector, index, label, examples, language, hint }) {
  const visible = (s) =>
    Array.from(document.querySelectorAll(s)).filter(
      (el) =>
        el.getClientRects().length &&
        getComputedStyle(el).visibility !== "hidden" &&
        !el.closest("[hidden],[inert],details:not([open])"),
    );
  const text = (s) => visible(s).map((el) => el.innerText.trim());
  const exact = (s, expected) => JSON.stringify(text(s)) === JSON.stringify(expected);
  const single = (s) => {
    const nodes = visible(s);
    return nodes.length === 1 && document.querySelectorAll(s).length === 1 ? nodes[0] : null;
  };
  const normalize = (value) => value?.trim().replace(/\s+/g, " ");
  const content = (s) => normalize(single(s)?.textContent);
  const attr = (s, name) => single(s)?.getAttribute(name);
  const includes = (s, value) => !!value && !!content(s)?.includes(value);
  switch (selector) {
    case "main [role=group]": {
      const scope = "main [aria-live=polite] article";
      const articles = visible(scope);
      if (
        articles.length !== 3 ||
        document.querySelectorAll(scope).length !== 3 ||
        examples?.length !== 3
      )
        return false;
      return articles.every((article, n) =>
        ["h2", "section p:last-child"].every((css, i) => {
          const nodes = article.querySelectorAll(css);
          const node = nodes[0];
          return (
            nodes.length === 1 &&
            node.getClientRects().length > 0 &&
            getComputedStyle(node).visibility === "visible" &&
            normalize(node.textContent) === normalize(examples[n][i])
          );
        }),
      );
    }
    case ".download-platforms":
      return (
        content("#download-guide-title") === "Install on " + label &&
        document.querySelectorAll(".download-step h3").length === 3 &&
        text(".download-step h3").length === 3 &&
        text(".download-step h3")[1] ===
          [
            "Add the app",
            "Install from the browser",
            "Use the Share menu",
            "Open the browser menu",
          ][index]
      );
    case ".gs-steps": {
      const buttons = visible(".gs-move button");
      return (
        content("#gs-step-title") === label &&
        attr(".gs-detail-bottom a", "href") ===
          ["/", "/modes", "/login", "/ai-image-generator", "/pricing", "/help"][index] &&
        buttons.length === 2 &&
        buttons.every(
          (b, n) =>
            b.matches(':disabled,[aria-disabled="true"]') === (n ? index === 5 : index === 0),
        )
      );
    }
    case ".gs-categories":
      return (
        content(".gs-prompt-card h3") ===
          [
            "Make your ideas clearer",
            "Understand something new",
            "Work through a coding problem",
            "Explore a question",
            "Describe a visual idea",
          ][index] &&
        attr(".gs-prompt-card a", "href") ===
          ["/ai-writer", "/study-assistant", "/code-helper", "/research-assistant", "/"][index] &&
        !!content(".gs-prompt-copy blockquote")
      );
    case ".demo .tabs":
      return (
        content("#ex-title") ===
          [
            "Make a first draft better",
            "Learn something new",
            "Work through a bug",
            "Investigate a question",
            "Organize your next trip",
          ][index] &&
        !!content("#ex-prompt") &&
        !!visible("#ex-approach li:first-child").length
      );
    case ".lang-list":
      return (
        content("#lang-preview-name") === label &&
        attr("#lang-localized", "lang") === language[0] &&
        attr("#lang-localized", "dir") === (language[0] === "ar" ? "rtl" : "ltr") &&
        attr("#lang-visit", "href") === language[1] &&
        !!content("#lang-title") &&
        !!content("#lang-description")
      );
    case ".thinking-options":
      return (
        content(".thinking-selection h3") === label &&
        content(".thinking-selection span") ===
          "Available on " +
            (index <= 1 ? "Free, Plus and Pro" : index <= 4 ? "Plus and Pro" : "Pro") &&
        content(".public-try-effort") === label
      );
    case ".create-images-grid":
      return (
        content(".create-images-prompt h3") === label &&
        includes(
          ".create-images-prompt-text",
          [
            "futuristic city",
            "3D character",
            "watercolor mountain",
            "sunlit living room",
            "rocket launching",
          ][index],
        ) &&
        !!single(".create-images-grid button:nth-of-type(" + (index + 1) + ") img")
      );
    case ".files-example-options":
      return (
        content(".files-example-filename span") ===
          ["project-brief.pdf", "weekly-budget.xlsx", "project-overview.pptx"][index] &&
        includes(
          ".files-example-question h3",
          ["Summarize", "highest expense", "key points"][index],
        )
      );
    case ".projects-example-options":
      return (
        content(".projects-example-preview h3") === label &&
        content(".projects-example-copy h3") ===
          ["Pick up where you left off.", "Keep your sources close.", "Set the direction once."][
            index
          ]
      );
    case ".memory-options":
      return (
        content(".memory-state") ===
          (index === 0 ? "Available to this example" : "Not used in this example") &&
        includes(".memory-answer", index === 0 ? "30 cm planter" : "suitable containers")
      );
    case ".personalization-options":
    case ".security-controls-options":
    case ".mobile-web-options": {
      const prefix = selector.replace(/-options$/, "");
      return content(prefix + "-state") === label && includes(prefix + "-answer", hint);
    }
    case ".public-example-options":
      return (
        exact(".overview-replay-answer h3", [
          ["Give your idea a voice.", "Make an idea click.", "Make a plan you can use."][index],
        ]) &&
        exact(".overview-replay .public-example-prompt", [
          [
            "Help me invite the neighborhood to our garden opening.",
            "What does the slope of a line tell us?",
            "Help me organize a small community garden launch.",
          ][index],
        ])
      );
    case ".overview-demo-tabs": {
      const [demo] = visible('[data-overview-demo="research"]');
      return index === 0
        ? exact(".overview-source-sample p:first-child", ["Explore the source drawer."])
        : !!demo &&
            demo.innerText.includes("Question 1 of 2") &&
            demo.innerText.includes("Photosynthesis") &&
            !visible(".overview-source-sample").length;
    }
    case ".overview-image-options": {
      const [img] = visible(".overview-image-stage img");
      const [link] = visible(".overview-image-download");
      const slug = label.toLowerCase().replaceAll(" ", "-");
      const preset = document.querySelectorAll(".overview-image-options button img")[index];
      return (
        !!img &&
        !!link &&
        img.src === preset?.src &&
        img.src === link.href &&
        link.download === "kova-" + slug + ".jpg" &&
        img.alt.toLowerCase().includes(label.toLowerCase())
      );
    }
    case ".feature-story-tabs":
      return (
        exact("#features-statement", [
          [
            "Intelligence that moves ideas forward.",
            "Make the unfamiliar feel clearer.",
            "Give your ideas somewhere to grow.",
            "Bring your work together.",
          ][index],
        ]) && exact("[data-chapter-count]", [index + 1 + " / 4"])
      );
    case ".feature-category-rail":
      return (
        exact(
          ".feature-group h3",
          index
            ? [label]
            : [
                "Think and learn",
                "Create and communicate",
                "Make it your workspace",
                "Work and automation",
                "Access and control",
              ],
        ) && visible(".feature-entry").length === (index ? 4 : 20)
      );
    case ".pricing-plan-switch": {
      const personal = ["Kova Free", "Kova Plus", "Kova Pro"],
        business = ["Business", "Enterprise"];
      const titles = text("main h2,main h3").filter((t) => [...personal, ...business].includes(t));
      return JSON.stringify(titles) === JSON.stringify(index ? business : personal);
    }
    case ".filters": {
      // The two-column directory fills four complete rows before expansion.
      const tablet = matchMedia("(min-width: 768px) and (max-width: 1023px)").matches;
      const count = index ? 6 : tablet ? 8 : 9;
      const cards = visible("#learn-use-case-cards .use-card");
      const categories = text("#learn-use-case-cards .card-category");
      return (
        cards.length === count &&
        categories.length === count &&
        (!index || categories.every((category) => category === label)) &&
        exact("main .count[role=status]", [
          index ? "6 use cases" : "Showing " + count + " of 18 use cases",
        ])
      );
    }
    case ".kova-faq-cats":
      return (
        exact("#faq-results-title", [label]) &&
        document.querySelectorAll("details.kova-faq-row").length === [23, 5, 5, 5, 4, 4][index]
      );
    case ".library-layout":
      return visible(".library-items.is-" + (index ? "list" : "grid") + " article").length === 5;
    case ".library-filters":
      return exact(
        ".library-items article p",
        index
          ? Array(5).fill(["", "Conversation", "Image", "File", "Text"][index])
          : ["Conversation", "Image", "File", "Text", "Conversation"],
      );
    default:
      return null;
  }
}
