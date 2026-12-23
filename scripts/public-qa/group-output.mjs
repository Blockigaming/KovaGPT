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
]);

// Runs unchanged in the Playwright page and SafariDriver. The pressed
// button alone cannot prove that the rest of the page switched with it.
export function groupOutput({ selector, index, label }) {
  const visible = (s) =>
    Array.from(document.querySelectorAll(s)).filter(
      (el) =>
        el.getClientRects().length &&
        getComputedStyle(el).visibility !== "hidden" &&
        !el.closest("[hidden],[inert],details:not([open])"),
    );
  const text = (s) => visible(s).map((el) => el.innerText.trim());
  const exact = (s, expected) => JSON.stringify(text(s)) === JSON.stringify(expected);
  switch (selector) {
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
    case ".filters":
      return exact("main .count[role=status]", [
        index ? "6 use cases" : "Showing 9 of 18 use cases",
      ]);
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
