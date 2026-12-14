import assert from "node:assert/strict";
import test from "node:test";
import { homePromptSuggestions } from "../../src/lib/home-prompt-autocomplete.mjs";

const history = [
  {
    updatedAt: 2,
    messages: [
      { role: "user", content: "How to review a project", requestedTool: "web_search" },
      { role: "assistant", content: "How to read assistant text" },
      { role: "user", content: "How to reset a password" },
    ],
  },
  {
    updatedAt: 3,
    temporary: true,
    messages: [{ role: "user", content: "How to read a private temporary note" }],
  },
];

test("completions match the draft and prefer recent owner history and connected capabilities", () => {
  const suggestions = homePromptSuggestions("how to", history, [], ["github"]);
  assert.equal(suggestions[0], "how to review a project");
  assert.ok(suggestions.includes("how to review a GitHub repository"));
  assert.ok(suggestions.every((item) => item.startsWith("how to")));
  assert.ok(!suggestions.some((item) => /assistant text|password|temporary/.test(item)));
  assert.ok(suggestions.length <= 5);
});

test("memory titles participate without using raw note bodies", () => {
  assert.equal(
    homePromptSuggestions("Plan my", [], [{ title: "Plan my project milestones" }])[0],
    "Plan my project milestones",
  );
});

test("empty and sensitive drafts stay quiet and unconnected apps are not suggested", () => {
  assert.deepEqual(homePromptSuggestions(""), []);
  assert.deepEqual(homePromptSuggestions("api key"), []);
  assert.deepEqual(homePromptSuggestions("Find my documents in OneDrive"), []);
  assert.deepEqual(homePromptSuggestions("unrelated text", history), []);
});

test("literal completions and completed new topics preserve the typed draft", () => {
  assert.ok(homePromptSuggestions("Create a practice qu").includes("Create a practice quiz"));
  assert.deepEqual(homePromptSuggestions("explain thermal inertia"), []);
  const custom = "explain thermal inertia.";
  const suggestions = homePromptSuggestions(custom);
  assert.equal(suggestions.length, 3);
  assert.ok(suggestions.every((suggestion) => suggestion.startsWith(custom + " ")));
  assert.deepEqual(homePromptSuggestions("explain my password"), []);
});

test("long drafts and matching final phrases preserve the entire draft verbatim", () => {
  const draft = "Explain the background first, then how to rev";
  assert.equal(homePromptSuggestions(draft, history)[0], draft + "iew a project");
  const long = "Explain the requirements in detail. ".repeat(5) + "Then plan my project ";
  assert.equal(
    homePromptSuggestions(long, [], [{ title: "Plan my project milestones" }])[0],
    long + "milestones",
  );
  assert.deepEqual(homePromptSuggestions(draft, []), []);
  assert.deepEqual(homePromptSuggestions(long + " password", history), []);
});

test("completed safe drafts can continue without history; incomplete unmatched drafts stay quiet", () => {
  const draft = "Compare these approaches.  ";
  const suggestions = homePromptSuggestions(draft);
  assert.equal(suggestions.length, 3);
  assert.ok(suggestions.every((item) => item.startsWith(draft)));
  assert.deepEqual(homePromptSuggestions("Compare these unrelated approaches"), []);
});
