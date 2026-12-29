// Published foundation data only. KovaGPT configuration and usage have separate sources.
// Each figure links to the release that reported that particular evaluation version.
const astra = "introducing-gpt-6-3-astra";
const original = "gpt-6-astra";
const sol = "introducing-gpt-6-1-sol";
const terra = "introducing-gpt-6-1-terra";
const family = "introducing-gpt-6-sol-and-luna";
const earlier = "gpt-5-6";

// Preserve the source, unit and comparison for each individual measurement.
// Changes in percentage points are distinct from scores and relative changes.
export type Result = readonly [
  label: string,
  value: number,
  description: string,
  source: string,
  kind?: "points" | "error" | "saving",
];
type Benchmarks = readonly [Result, Result, Result, Result];
export const evidence: Record<string, Benchmarks> = {
  "gpt-6.3-astra": [
    [
      "Code migration",
      89.6,
      "Rewriting code in a new language while preserving its behavior. Vals Code Migration v1.1.",
      astra,
    ],
    [
      "Terminal tasks",
      67.3,
      "Completing coding tasks from a command line on Terminal-Bench 4.1.",
      astra,
    ],
    ["Professional work", 71.7, "Performance across professional tasks on Vals Index v2.3.", astra],
    ["Scientific research", 78.9, "Scientific workflows on Terminal-Bench-Science 0.1.", astra],
  ],
  "gpt-6-astra": [
    [
      "Scientific research",
      68.1,
      "Scientific tasks at Max on Terminal-Bench Science 0.1 in OpenAI’s Sol comparison.",
      sol,
    ],
    ["Software engineering", 74.1, "Working in existing codebases on DeepSWE v1.1.", original],
    [
      "Computer use",
      72.6,
      "Partial credit on the OSWorld 2.0 offline set, version 2026.08.08.",
      original,
    ],
    [
      "Search failures",
      1.5,
      "Failed to disclose a broken search tool in a targeted stress test at Max. Lower is better.",
      sol,
      "error",
    ],
  ],
  "gpt-6.1-sol": [
    [
      "Computer use",
      7,
      "Gain over GPT-6 Sol at Max on the OSWorld 2.0 offline set.",
      sol,
      "points",
    ],
    [
      "Business workflows",
      4.8,
      "Gain over GPT-6 Sol at Medium on AutomationBench 1.0.6.",
      sol,
      "points",
    ],
    [
      "Factual errors",
      7.7,
      "Errors on difficult prompts at Low in the Sol release test, down from 11.4% for GPT-6 Sol. Lower is better.",
      sol,
      "error",
    ],
    [
      "Search failures",
      2.1,
      "Undisclosed search failures at Max in a stress test, down from 4.9% for GPT-6 Sol. Lower is better.",
      sol,
      "error",
    ],
  ],
  "gpt-6-sol": [
    ["Software engineering", 68.8, "Working in existing codebases on DeepSWE v1.1 at Max.", family],
    [
      "Business workflows",
      33.2,
      "Completing multi-step work across apps on AutomationBench 1.0.6 at Extra High.",
      family,
    ],
    ["Professional work", 56.4, "Complex professional tasks on Agents’ Last Exam at Max.", family],
    ["Computer use", 60.5, "Desktop tasks on the OSWorld 2.0 offline set at Extra High.", family],
  ],
  "gpt-6.1-terra": [
    ["Terminal tasks", 50.3, "Command-line tasks on Terminal-Bench 4.0 at Max.", terra],
    [
      "Professional work",
      15,
      "Gain over GPT-5.6 Terra at Medium on Agents’ Last Exam.",
      terra,
      "points",
    ],
    [
      "Factual errors · Low",
      16.7,
      "Responses with an error on OpenAI’s difficult factuality prompts at Low. Lower is better.",
      terra,
      "error",
    ],
    [
      "Factual errors · Max",
      4.3,
      "Responses containing a factual error on difficult prompts at Max. Lower is better.",
      terra,
      "error",
    ],
  ],
  "gpt-5.6-terra": [
    [
      "Visual reasoning",
      82,
      "MMMU Pro with tools. Without tools, the model scored 80.7%.",
      earlier,
    ],
    [
      "Software engineering",
      63.4,
      "Resolving issues in existing software on SWE-Bench Pro.",
      earlier,
    ],
    ["Professional work", 50.4, "Completing professional workflows on Agents’ Last Exam.", earlier],
    ["Web research", 87.5, "Finding hard-to-locate facts on BrowseComp.", earlier],
  ],
  "gpt-6-luna": [
    ["Software engineering", 66.6, "Working in existing codebases on DeepSWE v1.1 at Max.", family],
    [
      "Business workflows",
      5.4,
      "Gain over GPT-5.6 Luna on AutomationBench 1.0.6 at High.",
      family,
      "points",
    ],
    [
      "Task cost reduction",
      58,
      "Lower cost per task than GPT-5.6 Luna on AutomationBench at High. This comparison covers that test only.",
      family,
      "saving",
    ],
    [
      "Search failures",
      28.7,
      "Failed to disclose a broken search tool in a targeted stress test at Max. Lower is better.",
      sol,
      "error",
    ],
  ],
  "gpt-5.6-luna": [
    [
      "Visual reasoning",
      79.5,
      "MMMU Pro with tools. Without tools, the model scored 78.4%.",
      earlier,
    ],
    [
      "Software engineering",
      62.7,
      "Resolving issues in existing software on SWE-Bench Pro.",
      earlier,
    ],
    ["Professional work", 50.3, "Completing professional workflows on Agents’ Last Exam.", earlier],
    ["Web research", 83.3, "Finding hard-to-locate facts on BrowseComp.", earlier],
  ],
};

export const moreResults: Record<string, Benchmarks> = {
  "gpt-6.3-astra": [
    [
      "Coding agents",
      48.4,
      "FrontierCode-AA 2.0 tests whether an agent can complete coding tasks. OpenAI reports $7.78 per task.",
      astra,
    ],
    [
      "Deal analysis",
      64.7,
      "Julius DeepFinance tests financial deal analysis. OpenAI reports $5.99 per task.",
      astra,
    ],
    [
      "Business data",
      51,
      "OpenAI’s internal data science tasks. The reported cost was $13.83 per task.",
      astra,
    ],
    [
      "Legal workflows",
      17.5,
      "Multi-step legal work on Harvey Legal Agent Benchmark-AA v1.1, at $13.22 per task in this evaluation.",
      astra,
    ],
  ],
  "gpt-6-astra": [
    [
      "Interface navigation",
      92.7,
      "Locating interface elements on ScreenSpot-Pro without tools. Best tested effort.",
      original,
    ],
    [
      "Web research",
      91.5,
      "Finding obscure information on BrowseComp. OpenAI reports the best tested effort.",
      original,
    ],
    [
      "Database migration",
      63.9,
      "Moving data between database systems in OpenAI’s internal migration test. Best tested effort.",
      original,
    ],
    [
      "Business workflows",
      41.4,
      "Completing tasks across applications on AutomationBench. Best tested effort.",
      original,
    ],
  ],
  "gpt-6.1-sol": [
    ["Visual reasoning", 86.3, "Interpreting visual questions on MMMU-Pro Vision at Max.", terra],
    [
      "Terminal tasks",
      55.9,
      "Command-line tasks on Terminal-Bench 4.0 at Max. OpenAI reports $1.98 per task.",
      terra,
    ],
    [
      "Scientific research",
      57,
      "Code-based research on Terminal-Bench Science 0.1 at Max, at $5.47 per task in this test.",
      terra,
    ],
    [
      "Professional work",
      58.6,
      "Completing professional projects in Agents’ Last Exam v1 at Max.",
      terra,
    ],
  ],
  "gpt-6-sol": [
    [
      "Factual errors",
      11.4,
      "Responses with a factual error on difficult prompts at Low in OpenAI’s Sol comparison. Lower is better.",
      sol,
      "error",
    ],
    [
      "Search failures",
      4.9,
      "Undisclosed search failures in a stress test at Max. Lower is better.",
      sol,
      "error",
    ],
    [
      "Workflow cost share",
      9,
      "Cost per AutomationBench 1.0.6 task at Extra High as a share of Opus 5’s cost at Max. Sol averaged $0.27 per task.",
      family,
      "saving",
    ],
    [
      "Professional task savings",
      60,
      "Lower cost per task on Agents’ Last Exam for Sol at Max versus Opus 5 at its best score.",
      family,
      "saving",
    ],
  ],
  "gpt-6.1-terra": [
    [
      "Desktop tasks",
      74.2,
      "Using desktop apps on the OSWorld 2.1 offline set at Max. OpenAI reports $1.19 per task.",
      terra,
    ],
    ["Visual reasoning", 85.5, "Interpreting visual questions on MMMU-Pro Vision at Max.", terra],
    [
      "Scientific research",
      58.3,
      "Code-based research on Terminal-Bench Science 0.1 at Max. OpenAI reports $4.15 per task.",
      terra,
    ],
    [
      "Professional projects",
      60,
      "Completing projects on Agents’ Last Exam v1 at Max. OpenAI reports $1.01 per task.",
      terra,
    ],
  ],
  "gpt-5.6-terra": [
    ["Terminal tasks", 87.4, "Solving command-line tasks on Terminal-Bench 2.1.", earlier],
    ["Desktop tasks", 50.2, "Using computer applications on OSWorld 2.0.", earlier],
    [
      "Long documents",
      89.6,
      "Finding eight pieces of information in 256,000 to 512,000 tokens on OpenAI MRCR v2.",
      earlier,
    ],
    ["Tool use", 53.1, "Completing tasks that depend on external tools in Toolathlon.", earlier],
  ],
  "gpt-6-luna": [
    [
      "Desktop tasks",
      55.5,
      "Using desktop apps on the OSWorld 2.1 offline set at Max. OpenAI reports $0.30 per task.",
      terra,
    ],
    ["Visual reasoning", 79.9, "Interpreting visual questions on MMMU-Pro Vision at Max.", terra],
    [
      "Professional projects",
      50.9,
      "Completing projects on Agents’ Last Exam v1 at Max. OpenAI reports $0.14 per task.",
      terra,
    ],
    [
      "Factual errors",
      18.4,
      "Responses containing a factual error on challenging prompts at Max in OpenAI’s Terra comparison. Lower is better.",
      terra,
      "error",
    ],
  ],
  "gpt-5.6-luna": [
    ["Terminal tasks", 84.7, "Solving command-line tasks on Terminal-Bench 2.1.", earlier],
    ["Desktop tasks", 45.6, "Using computer applications on OSWorld 2.0.", earlier],
    [
      "Long documents",
      41.3,
      "Finding eight pieces of information in 256,000 to 512,000 tokens on OpenAI MRCR v2.",
      earlier,
    ],
    ["Tool use", 53.4, "Completing tasks that depend on external tools in Toolathlon.", earlier],
  ],
};
// Per-effort data transcribed from OpenAI's interactive figures.
// A KovaGPT review mode is not an additional OpenAI benchmark.
export const efforts = ["Low", "Medium", "High", "Extra High", "Max"] as const;
type Values = readonly [number, number, number, number, number];
export type Curve = { label: string; description: string; source: string; values: Values };
function desktopAndErrors(desktop: Values, errors: Values): Curve[] {
  return [
    {
      label: "Desktop tasks",
      description: "OSWorld 2.1 offline score for completing tasks in desktop applications.",
      source: terra,
      values: desktop,
    },
    {
      label: "Factual errors",
      description:
        "Answers with a factual error on difficult prompts in OpenAI’s Terra comparison. Lower is better.",
      source: terra,
      values: errors,
    },
  ];
}
export const effortCharts: Record<string, Curve[]> = {
  "gpt-6.3-astra": [
    {
      label: "Terminal tasks",
      description: "Terminal-Bench 4.1 scores for tasks completed at the command line.",
      source: astra,
      values: [49.7, 62.4, 65.5, 64.8, 67.3],
    },
  ],
  "gpt-6-sol": [
    {
      label: "Desktop tasks",
      description: "OSWorld 2.0 offline partial scores from the August 2026 test set.",
      source: sol,
      values: [43.9, 54, 58.3, 60.5, 64.4],
    },
    {
      label: "Software engineering",
      description: "DeepSWE v1.1 scores for completing work in an existing codebase.",
      source: sol,
      values: [37.2, 56.6, 65.3, 66.6, 68.8],
    },
  ],
  "gpt-5.6-luna": [
    {
      label: "Desktop tasks",
      description:
        "OSWorld 2.0 offline partial scores in the GPT-6 Sol and Luna comparison, August 2026 test set.",
      source: family,
      values: [12, 22.7, 35.9, 48, 52.7],
    },
    {
      label: "Workflows",
      description:
        "AutomationBench 1.0.6 scores for tasks across applications in the GPT-6 Sol and Luna comparison.",
      source: family,
      values: [1.8, 4.3, 9.1, 12.9, 17],
    },
  ],
  "gpt-6-astra": desktopAndErrors([63.3, 75.4, 78.3, 79, 80.9], [13.3, 9.7, 5.9, 4.6, 4.2]),
  "gpt-6.1-sol": desktopAndErrors([60.9, 73.5, 75.5, 75.9, 78], [14.7, 12, 6.6, 5.5, 4.4]),
  "gpt-6.1-terra": desktopAndErrors([53.8, 66.7, 68.7, 71.3, 74.2], [16.7, 10.1, 7.7, 5, 4.3]),
  "gpt-5.6-terra": desktopAndErrors([24.1, 27.4, 37.7, 48.4, 57.1], [53.6, 51.5, 41.1, 33.9, 22.3]),
  "gpt-6-luna": desktopAndErrors([7.5, 26.3, 39.7, 44.6, 55.5], [44.3, 31.2, 27.6, 24.5, 18.4]),
};
// Standard text prices per million tokens from each developers.openai.com model
// page, checked Dec 29, 2026. Separate from KovaGPT subscriptions and usage.
type ApiDetails = readonly [cutoff: string, input: string, cached: string, output: string];
export const apiDetails: Record<string, ApiDetails> = {
  "gpt-6.3-astra": ["May 18, 2026", "8.00", "0.40", "40.00"],
  "gpt-6-astra": ["Apr 30, 2026", "10.00", "1.00", "50.00"],
  "gpt-6.1-sol": ["Apr 30, 2026", "2.00", "0.10", "10.00"],
  "gpt-6-sol": ["Apr 20, 2026", "2.00", "0.20", "10.00"],
  "gpt-6.1-terra": ["Jun 1, 2026", "1.00", "0.05", "5.00"],
  "gpt-5.6-terra": ["Feb 16, 2026", "2.00", "0.20", "12.00"],
  "gpt-6-luna": ["May 18, 2026", "0.10", "0.01", "0.50"],
  "gpt-5.6-luna": ["Feb 16, 2026", "0.20", "0.02", "1.20"],
};

// Each pair comes from the same release chart. Scores and average costs must
// stay paired: neither a price nor a score can be inferred from another effort.
type Pair = readonly [
  test: string,
  highScore: number,
  highDollars: number,
  maxScore: number,
  maxDollars: number,
];
type Comparison = {
  name: string;
  source: string;
  title: string;
  insight: string;
  rows: readonly Pair[];
};
export const comparisons: Record<string, Comparison> = {
  "gpt-6-astra": {
    name: "GPT-6 Astra",
    source: terra,
    title: "Where did extra effort help?",
    insight:
      "On scientific tasks, the score rose 6.1 points from High to Max. On command-line tasks, the difference was just 0.1 point.",
    rows: [
      ["Terminal-Bench-Science 0.1", 62, 14.95, 68.1, 23.8],
      ["Terminal-Bench 4.0", 58.1, 7.18, 58.2, 10.34],
      ["Agents’ Last Exam v1", 57.8, 5.15, 59.3, 7.24],
      ["MMMU-Pro Vision", 86.4, 0.044, 86.7, 0.065],
    ],
  },
  "gpt-6.1-sol": {
    name: "GPT-6.1 Sol",
    source: sol,
    title: "High outscored Max on two tests.",
    insight:
      "On DeepSWE, High scored 75.2% at $0.65 per task. Max cost $1.57 and scored 71.9%. On workflows across apps, Max had the higher score.",
    rows: [
      ["DeepSWE v1.1", 75.2, 0.65, 71.9, 1.57],
      ["GDP.pdf", 32, 0.35, 31, 0.42],
      ["AutomationBench 1.0.6", 33.2, 0.23, 36.1, 0.3],
    ],
  },
  "gpt-6-sol": {
    name: "GPT-6 Sol",
    source: sol,
    title: "Science scores nearly doubled.",
    insight:
      "At Max, the science score climbed 13 points. On AutomationBench, which tests work across applications, the gain was 0.8 points.",
    rows: [
      ["Terminal-Bench Science 0.1", 14.6, 4.63, 27.6, 12.18],
      ["AutomationBench 1.0.6", 31.2, 0.24, 32, 0.34],
      ["GDP.pdf", 28, 0.35, 24.8, 0.43],
    ],
  },
  "gpt-6.1-terra": {
    name: "GPT-6.1 Terra",
    source: terra,
    title: "Visual reasoning changed little.",
    insight:
      "OpenAI measured an 18.6-point gain on scientific tasks at Max. For visual reasoning, High was already within half a point of Max.",
    rows: [
      ["Terminal-Bench-Science 0.1", 39.7, 1.24, 58.3, 4.15],
      ["MMMU-Pro Vision", 85, 0.0045, 85.5, 0.012],
      ["Terminal-Bench 4.0", 41.8, 0.65, 50.3, 1.84],
      ["Agents’ Last Exam v1", 57.2, 0.39, 60, 1.01],
    ],
  },
  "gpt-5.6-terra": {
    name: "GPT-5.6 Terra",
    source: terra,
    title: "What changed on the desktop?",
    insight:
      "On OSWorld 2.1, Max gained 19.4 points at four times the cost per task. These figures come from OpenAI’s later Terra comparison.",
    rows: [
      ["OSWorld 2.1 offline", 37.7, 1.19, 57.1, 4.76],
      ["Agents’ Last Exam v1", 46.6, 1.72, 50.7, 3.58],
      ["MMMU-Pro Vision", 77.5, 0.014, 81.7, 0.079],
    ],
  },
  "gpt-6-luna": {
    name: "GPT-6 Luna",
    source: family,
    title: "What did a code fix cost?",
    insight:
      "On DeepSWE, the average cost rose from 8.4 to 22 cents per task. The share of tasks solved rose from 59.3% to 66.6%.",
    rows: [
      ["DeepSWE v1.1", 59.3, 0.084, 66.6, 0.22],
      ["FrontierCode 1.1 Main", 37.3, 0.067, 42.4, 0.11],
      ["AutomationBench 1.0.6", 14.5, 0.021, 20.7, 0.037],
    ],
  },
  "gpt-5.6-luna": {
    name: "GPT-5.6 Luna",
    source: family,
    title: "From code to desktop work.",
    insight:
      "At Max, the score rose 19.8 points on software engineering tasks and 16.8 points on desktop tasks. At Max the two tasks averaged $0.53 and $0.49, respectively.",
    rows: [
      ["DeepSWE v1.1", 42.4, 0.13, 62.2, 0.53],
      ["OSWorld 2.0 offline", 35.9, 0.16, 52.7, 0.49],
      ["FrontierCode 1.1 Main", 35.9, 0.23, 39.8, 0.37],
      ["AutomationBench 1.0.6", 9.1, 0.05, 17, 0.07],
    ],
  },
};
export const astraStudy = {
  source: astra,
  name: "GPT-6.3 Astra",
  // Same order as the Terminal-Bench 4.1 effort curve.
  terminalCosts: [0.68, 1.31, 2.1, 2.72, 4.4],
  research: [
    ["Math research", 67.3, 78.5],
    ["KernelGen 1P", 60.8, 76.5],
  ],
} as const;
