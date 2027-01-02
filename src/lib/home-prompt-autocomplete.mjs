// Pure, bounded local completions. Do not turn a typed draft into a provider request.
const DEFAULTS = [
  "How to learn a new skill",
  "How to organize a project",
  "How to do research for an assignment",
  "How to do a step-by-step analysis",
  "How to get started with a new project",
  "What can I learn today?",
  "What is the difference between",
  "Explain this concept with examples",
  "Help me plan my next steps",
  "Summarize the main points",
  "Write a clear project outline",
  "Create a practice quiz",
  "Create a chart from my data",
  "Create a weekly schedule",
  "Write a professional email",
  "Write a Python script",
  "Build a simple website",
  "Make a study guide",
  "Explain how this works",
  "What time is it right now?",
  "Can you help me review this?",
  "Compare the options",
  "Can you explain this in more detail",
  "Can you help me understand this",
  "Explain how this works",
  "Explain why this happens",
  "Give me a step-by-step explanation",
  "Give me a few examples",
  "Tell me what I should do next",
  "Show me how to solve this problem",
  "Help me fix this issue",
  "Help me create a plan",
  "Help me improve this draft",
  "Write a concise summary of the main points",
  "Review this and suggest improvements",
  "Research this topic using reliable sources",
  "Compare the advantages and disadvantages",
  "What would be the best approach",
  "What should I do differently",
  "Make this easier to understand",
  "Check whether this is correct",
  "Create a study guide for this topic",
];
const PLUGIN_PROMPTS = {
  github: ["How to review a GitHub repository", "Find recent GitHub pull requests"],
  gmail: ["How to organize my Gmail inbox", "Find my recent emails"],
  "google-calendar": ["What is on my Google Calendar today?", "Show my upcoming meetings"],
  "google-drive": ["Find a document in Google Drive", "How to organize my Google Drive"],
  outlook: ["Find my recent Outlook emails"],
  "outlook-calendar": ["What is on my Outlook calendar today?"],
  onedrive: ["Find my documents in OneDrive"],
  notion: ["Find my notes in Notion"],
  linear: ["Show my Linear issues"],
  slack: ["Find a conversation in Slack"],
};

function safeText(value, maximum = 500) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (
    !text ||
    text.length > maximum ||
    /[\r\n\t<>]/u.test(text) ||
    /https?:\/\/|@|[0-9]{7,}/iu.test(text) ||
    /password|secret|token|api.key|credential|private.key|ssn|social security/iu.test(text) ||
    /self.harm|suicid|porn|weapon|explosive|bypass|unlock speed/iu.test(text)
  )
    return "";
  return text;
}

// These are optional follow-up instructions, not fabricated personal memories
// or claims that we know what the user intended to type.
const FOLLOW_UPS = [
  {
    match: /\b(?:fix|debug|error|bug|troubleshoot|broken)\b/iu,
    phrases: [
      "explain the underlying cause",
      "show me how to verify the fix",
      "include the steps needed to resolve it",
    ],
  },
  {
    match: /\b(?:compare|difference|differences|versus|options|trade-offs)\b/iu,
    phrases: [
      "explain the important differences",
      "include the advantages and disadvantages",
      "compare the practical implications",
    ],
  },
  {
    match: /\b(?:research|news|latest|search|sources)\b/iu,
    phrases: [
      "include reliable sources",
      "distinguish confirmed facts from uncertainty",
      "explain the most relevant findings",
    ],
  },
  {
    match: /\b(?:write|rewrite|draft|edit|revise|polish)\b/iu,
    phrases: [
      "keep the original meaning",
      "make the wording clear and natural",
      "avoid unnecessary repetition",
    ],
  },
  {
    match: /\b(?:plan|schedule|organize|prepare|outline)\b/iu,
    phrases: [
      "break it into manageable steps",
      "explain what to prioritize",
      "include a practical checklist",
    ],
  },
];
const GENERAL_FOLLOW_UPS = [
  "include specific examples",
  "explain the important details",
  "keep the answer concise and clear",
];
const COMMON_CONTEXT_WORDS = new Set(
  "about after also before could from have into just like more much only other please really should some such than that them then these they this those very want what when where which while will with would your".split(
    " ",
  ),
);
function topicWords(text) {
  return (text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (word) => word.length >= 4 && !COMMON_CONTEXT_WORDS.has(word),
  );
}

export function homePromptSuggestions(draft, conversations = [], memories = [], connectedIds = []) {
  if (typeof draft !== "string" || draft.length > 16000) return [];
  // Normalize spacing only for matching; every returned completion retains
  // the exact original draft, including line breaks and trailing spaces.
  const prefix = safeText(draft.replace(/\s+/gu, " "), 16000);
  if (!prefix) return [];
  const trailingSpace = /\s$/u.test(draft);
  const typed = prefix.toLocaleLowerCase();
  // Match a recent phrase as well as a whole prompt. A partial word alone
  // is not enough to reveal an unrelated saved memory or history item.
  const fragments = [...prefix.matchAll(/\S+/gu)]
    .slice(-8)
    .map((match) => prefix.slice(match.index))
    .filter((fragment) => fragment !== prefix && fragment.length >= 8 && /\s/u.test(fragment));
  const lastWord = prefix.match(/[\p{L}\p{N}]+$/u)?.[0] ?? "";
  const context = new Set(topicWords(prefix.slice(0, prefix.length - lastWord.length)).slice(-48));
  const candidates = new Map();
  function addCompletion(text, matched, score) {
    let rest = text.slice(matched);
    if (trailingSpace) {
      if (!/^\s/u.test(rest)) return;
      rest = rest.trimStart();
    }
    if (!rest.trim() || rest.length > 180) return;
    const completion = draft + rest;
    const key = completion.toLocaleLowerCase();
    const current = candidates.get(key);
    if (!current || current.score < score) candidates.set(key, { text: completion, score });
  }
  function add(value, score, contextual = false) {
    const text = safeText(value);
    if (!text) return;
    const key = text.toLocaleLowerCase();
    if (text.slice(0, prefix.length).toLocaleLowerCase() === typed) {
      addCompletion(text, prefix.length, 1000 + score);
      return;
    }
    if (!contextual) return;
    for (const fragment of fragments) {
      const needle = fragment.toLocaleLowerCase();
      // Only offer extensions of a phrase the user actually typed.
      let at = key.indexOf(needle);
      while (at >= 0) {
        if (
          (at === 0 || /\s/u.test(text[at - 1])) &&
          text.slice(at, at + fragment.length).toLocaleLowerCase() === needle
        ) {
          addCompletion(text, at + fragment.length, score + Math.min(fragment.length, 80));
          break;
        }
        at = key.indexOf(needle, at + 1);
      }
    }
    // If the user changed the wording but kept the subject, a shared nearby
    // topic and a matching final word can still yield a relevant continuation.
    // Never surface an unrelated history item based on a short word alone.
    if (lastWord.length < 3 || !context.size) return;
    const tokens = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
    for (const [index, token] of tokens.entries()) {
      if (token[0].slice(0, lastWord.length).toLocaleLowerCase() !== lastWord.toLocaleLowerCase())
        continue;
      if (
        !tokens
          .slice(Math.max(0, index - 6), index)
          .some((previous) => context.has(previous[0].toLocaleLowerCase()))
      )
        continue;
      addCompletion(text, token.index + lastWord.length, score - 30);
    }
  }
  const recent = [...conversations]
    .filter((chat) => !chat.temporary)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 60);
  for (const [index, chat] of recent.entries()) {
    for (const message of chat.messages.slice(-30)) {
      if (message.role !== "user" || message.attachments?.length) continue;
      add(message.content, 100 - index + (message.requestedTool === "web_search" ? 15 : 0), true);
    }
    add(chat.title, 65 - index, true);
  }
  for (const memory of memories.slice(0, 80)) add(memory.title, 55, true);
  for (const id of connectedIds) {
    if (!Object.hasOwn(PLUGIN_PROMPTS, id)) continue;
    for (const prompt of PLUGIN_PROMPTS[id]) add(prompt, 45);
  }
  for (const prompt of DEFAULTS) add(prompt, 1, true);
  // New requests need not match an old prompt exactly. Offer relevant,
  // selectable instructions when the draft is sufficiently complete.
  const completeSentence = /[.!?]$/u.test(prefix);
  const request =
    /\b(?:explain|compare|help|write|summarize|create|review|fix|plan|research|search|show|tell|give|make|check|debug|revise|describe)\b/iu.test(
      prefix,
    );
  const dangling =
    /\b(?:and|or|the|a|an|to|for|of|with|in|on|at|by|from|is|are|was|were|my|your|this|these|that|those|it|if|when|where|how|why|what)$/iu.test(
      prefix,
    );
  if (
    !candidates.size &&
    (completeSentence ||
      (request && prefix.split(/\s+/u).length >= 3 && lastWord.length >= 4 && !dangling))
  ) {
    const phrases =
      FOLLOW_UPS.find(({ match }) => match.test(prefix))?.phrases ?? GENERAL_FOLLOW_UPS;
    for (const phrase of phrases) {
      const suffix = completeSentence
        ? phrase[0].toUpperCase() + phrase.slice(1) + "."
        : "and " + phrase;
      const completion = draft + (trailingSpace ? "" : " ") + suffix;
      candidates.set(completion.toLocaleLowerCase(), { text: completion, score: 0 });
    }
  }
  return [...candidates.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ text }) => text);
}
