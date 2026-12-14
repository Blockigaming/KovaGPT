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

export function homePromptSuggestions(draft, conversations = [], memories = [], connectedIds = []) {
  const prefix = safeText(draft, 4000);
  if (!prefix) return [];
  const trailingSpace = /\s$/u.test(draft);
  const typed = prefix.toLocaleLowerCase();
  // Match a recent phrase as well as a whole prompt. A partial word alone
  // is not enough to reveal an unrelated saved memory or history item.
  const fragments = [...prefix.matchAll(/\S+/gu)]
    .slice(-8)
    .map((match) => prefix.slice(match.index))
    .filter((fragment) => fragment !== prefix && fragment.length >= 8 && /\s/u.test(fragment));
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
  for (const prompt of DEFAULTS) add(prompt, 1);
  // A finished sentence may have useful next-step choices even without a
  // history match. Never fabricate a prediction for an incomplete phrase.
  if (!candidates.size && /[.!?]$/u.test(prefix)) {
    for (const suffix of [
      "Include specific examples.",
      "Explain the important details.",
      "Keep the answer concise and clear.",
    ]) {
      const completion = draft + (trailingSpace ? "" : " ") + suffix;
      candidates.set(completion.toLocaleLowerCase(), { text: completion, score: 0 });
    }
  }
  return [...candidates.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ text }) => text);
}
