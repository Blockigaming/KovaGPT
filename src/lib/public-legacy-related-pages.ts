export const RELATED_PAGES = new Map<
  string,
  readonly { title: string; summary: string; to: string }[]
>([
  [
    "features",
    [
      {
        title: "Apps",
        summary: "Connect supported services with explicit permissions.",
        to: "/features/plugins",
      },
      {
        title: "Study",
        summary: "Learn through explanations and guided practice.",
        to: "/features/study-mode",
      },
      {
        title: "Documents",
        summary: "Ask focused questions against supported files.",
        to: "/features/chat-with-pdfs",
      },
    ],
  ],
  [
    "plans",
    [
      { title: "Free", summary: "Core chat with published daily allowances.", to: "/plans/free" },
      {
        title: "Plus",
        summary: "Higher allowances and advanced supported tools.",
        to: "/plans/plus",
      },
      {
        title: "Pro",
        summary: "Highest published allowances and reasoning modes.",
        to: "/plans/pro",
      },
    ],
  ],
  [
    "use-cases",
    [
      {
        title: "Presentations",
        summary: "Plan, review, and refine a clear narrative.",
        to: "/use-cases/chat-with-presentations",
      },
      {
        title: "Spreadsheets",
        summary: "Reason about structured data and calculations.",
        to: "/use-cases/chat-with-spreadsheets",
      },
      {
        title: "Health",
        summary: "Organize general information with safety boundaries.",
        to: "/use-cases/fitness-wellness-and-health",
      },
      {
        title: "Money",
        summary: "Structure comparisons without individualized advice.",
        to: "/use-cases/money-and-finances",
      },
      {
        title: "Cooking",
        summary: "Plan and adapt recipes with food safety in view.",
        to: "/use-cases/recipes-cooking",
      },
      {
        title: "Science and medicine",
        summary: "Explore evidence with uncertainty visible.",
        to: "/use-cases/science-medicine",
      },
      {
        title: "Students",
        summary: "Support learning and academic integrity.",
        to: "/use-cases/students",
      },
      {
        title: "Teachers",
        summary: "Draft learning materials with educator review.",
        to: "/use-cases/teachers",
      },
      {
        title: "Travel",
        summary: "Plan options and verify live details directly.",
        to: "/use-cases/travel-and-exploration",
      },
      {
        title: "University educators",
        summary: "Support course and research workflows.",
        to: "/use-cases/university-educators",
      },
      {
        title: "Veterans",
        summary: "Organize questions around official resources.",
        to: "/use-cases/veterans",
      },
    ],
  ],
  [
    "business",
    [
      {
        title: "Data and analytics",
        summary: "Build reproducible, reviewable analysis workflows.",
        to: "/business/ai-for-data-science-analytics",
      },
      {
        title: "Engineering",
        summary: "Support code and planning with tests in control.",
        to: "/business/ai-for-engineering",
      },
      {
        title: "Finance",
        summary: "Preserve calculation and approval controls.",
        to: "/business/ai-for-finance",
      },
      {
        title: "Product",
        summary: "Connect synthesis to evidence and decisions.",
        to: "/business/ai-for-product-management",
      },
      {
        title: "Sales and marketing",
        summary: "Draft with claim, consent, and brand review.",
        to: "/business/ai-for-sales-marketing",
      },
      {
        title: "Education",
        summary: "Evaluate privacy, pedagogy, and access needs.",
        to: "/business/education",
      },
      {
        title: "Enterprise",
        summary: "Scope identity, security, retention, and support.",
        to: "/business/enterprise",
      },
    ],
  ],
  [
    "education",
    [
      {
        title: "College students",
        summary: "Learn actively while following course rules.",
        to: "/college-students",
      },
      {
        title: "Students",
        summary: "Use explanations, planning, and guided practice.",
        to: "/use-cases/students",
      },
      {
        title: "Teachers",
        summary: "Create reviewable learning materials.",
        to: "/use-cases/teachers",
      },
      {
        title: "University educators",
        summary: "Support course and research workflows.",
        to: "/use-cases/university-educators",
      },
    ],
  ],
  [
    "families",
    [
      {
        title: "Parent resources",
        summary: "Discuss privacy, safety, limits, and verification.",
        to: "/parent-resources",
      },
      {
        title: "Data controls",
        summary: "Understand history, memory, export, and deletion.",
        to: "/data-controls",
      },
    ],
  ],
]);
