import * as linkPreview from "../../src/lib/link-preview.mjs";
import * as activityGroups from "../../src/lib/activity-groups.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadUiModule, elements, text } from "../helpers/ui-state-harness.mjs";

const icon = (name) => Symbol(name);
const icons = Object.fromEntries(
  ["CalendarDays", "FileText", "Globe", "Loader2", "Mail", "Copy", "Check", "Pencil"].map(
    (name) => [name, icon(name)],
  ),
);
const menus = Object.fromEntries(
  ["ContextMenu", "ContextMenuTrigger", "ContextMenuContent", "ContextMenuItem"].map((name) => [
    name,
    Symbol(name),
  ]),
);
const { MessageActivityList } = loadUiModule(
  "src/components/MessageActivityList.tsx",
  {
    "lucide-react": icons,
    "./ResponseSourceIcon": { ResponseSourceIcon: "response-source-icon" },
    "@/lib/activity-groups.mjs": activityGroups,
  },
  { URL },
);
const { PromptMessage } = loadUiModule("src/components/PromptMessage.tsx", {
  "@/components/LinkPreviewChip": { LinkPreviewChip: () => null },
  "@/lib/link-preview.mjs": linkPreview,
  "lucide-react": icons,
  "@/components/ui/context-menu": menus,
});
const rows = (tree) => elements(tree, (node) => node.type === "li");
const buttons = (tree) => elements(tree, (node) => node.type === "button");

test("activity grows in arrival order and retains running and completed steps", () => {
  const first = { tool: "search_web", label: "Searching example.com", status: "running" };
  const before = MessageActivityList({ activities: [first] });
  assert.equal(rows(before).length, 1);
  assert.match(text(before), /In progress\s*:.*Searching example.com/);
  const after = MessageActivityList({
    activities: [
      { ...first, status: "done" },
      { tool: "drive_read", label: "Reading demo document", status: "running" },
    ],
  });
  assert.deepEqual(
    rows(after).map((row) => row.key),
    [0, 1],
  );
  assert.match(text(rows(after)[0]), /Completed\s*:.*Searching example.com/);
  assert.match(text(rows(after)[1]), /In progress\s*:.*Reading demo document/);
  assert.equal(after.type, "ol");
  assert.equal(after.props["aria-label"], "Activity");
  assert.equal(elements(after, (node) => node.type === "details").length, 0);
});

test("failed and canceled activities retain truthful visible state", () => {
  const tree = MessageActivityList({
    activities: [
      { tool: "gmail_read", label: "Reading Gmail", status: "failed" },
      { tool: "calendar_check", label: "Checking Calendar", status: "canceled" },
    ],
  });
  assert.match(text(rows(tree)[0]), /Failed\s*:/);
  assert.equal(rows(tree)[0].props["data-status"], "failed");
  assert.match(text(rows(tree)[1]), /Canceled\s*:/);
  assert.equal(elements(tree, (node) => node.type === icons.Loader2).length, 0);
});

test("scheduled task receipts stay separate and empty lists do not render", () => {
  assert.equal(MessageActivityList({}), null);
  assert.equal(
    MessageActivityList({
      activities: [{ tool: "scheduled_task", label: "Task created", status: "done" }],
    }),
    null,
  );
});

test("a completed tool history stays above the response as one expandable provider summary", () => {
  const tree = MessageActivityList({
    activities: [
      { tool: "github_read", label: "Read repository", status: "done" },
      { tool: "onedrive_search", label: "Found document", status: "done" },
    ],
  });
  assert.equal(tree.type, "details");
  assert.notEqual(tree.props.open, true);
  assert.match(
    text(elements(tree, (node) => node.type === "summary")[0]),
    /Used GitHub and OneDrive/,
  );
  assert.equal(rows(tree).length, 2);
});

test("collapsed failed tool history does not claim a successful provider read", () => {
  const tree = MessageActivityList({
    activities: [{ tool: "gmail_search", label: "Gmail request failed", status: "failed" }],
  });
  const summary = text(elements(tree, (node) => node.type === "summary")[0]);
  assert.match(summary, /needs attention/);
  assert.doesNotMatch(summary, /Used Gmail/);
});

test("activity labels are plain text, with no fetched favicon or injected site markup", () => {
  const label = "<img src=x onerror=alert(1)>";
  const tree = MessageActivityList({
    activities: [{ tool: "read_source", label, status: "done" }],
  });
  assert.ok(text(tree).includes(label));
  assert.equal(elements(tree, (node) => node.type === "img" || node.type === "a").length, 0);
});

test("sent prompts expose one inline copy button and retain exact text", () => {
  let copied = 0;
  const content = "First line\nSecond line <literal>";
  const tree = PromptMessage({
    content,
    copied: false,
    onCopy: () => copied++,
    onEdit() {},
    onBranch() {},
  });
  const controls = buttons(tree).filter((button) => button.props["aria-label"] === "Copy prompt");
  assert.equal(controls.length, 1);
  assert.equal(controls[0].props["aria-label"], "Copy prompt");
  controls[0].props.onClick();
  assert.equal(copied, 1);
  assert.ok(text(tree).includes(content));
});

test("successful copy switches the same control to the checkmark state", () => {
  const tree = PromptMessage({ content: "Demo", copied: true, onCopy() {} });
  assert.equal(buttons(tree).length, 1);
  assert.equal(buttons(tree)[0].props["data-copied"], true);
  assert.equal(buttons(tree)[0].props["aria-label"], "Copied prompt");
  assert.match(text(tree), /Prompt copied/);
});

test("edit and branch remain context menu actions and edit also has a mobile shortcut", () => {
  let edit = 0;
  let branch = 0;
  const tree = PromptMessage({
    content: "Demo",
    copied: false,
    onCopy() {},
    onEdit: () => edit++,
    onBranch: () => branch++,
  });
  const items = elements(tree, (node) => node.type === menus.ContextMenuItem);
  items.find((item) => text(item) === "Edit message").props.onSelect();
  items.find((item) => text(item).startsWith("Branch from")).props.onSelect();
  assert.equal(edit, 1);
  assert.equal(branch, 1);
  const editShortcut = buttons(tree).find(
    (button) => button.props["aria-label"] === "Edit message",
  );
  assert.match(editShortcut.props.className, /kova-prompt-edit-mobile/);
  editShortcut.props.onClick();
  assert.equal(edit, 2);
  assert.deepEqual(
    buttons(tree).map((button) => button.props["aria-label"]),
    ["Copy prompt", "Edit message"],
  );
  const css = readFileSync("src/components/prompt-activity.css", "utf8");
  assert.match(css, /\.kova-prompt-edit-mobile\s*\{\s*display: none/);
  assert.match(
    css,
    /@media \(width < 1024px\), \(pointer: coarse\) and \(hover: none\)[\s\S]*?\.kova-prompt-edit-mobile\s*\{\s*display: inline-flex/,
  );
});

test("progress sentences stay plain text and never count as a finished step", () => {
  const tree = MessageActivityList({
    activities: [
      {
        activityId: "note",
        tool: "progress",
        presentation: "commentary",
        label: "I’m working through the next step.",
        status: "done",
      },
      { activityId: "step", tool: "agent", label: "Agent step completed", status: "done" },
    ],
  });
  const [summary] = elements(tree, (node) => node.type === "summary");
  assert.match(text(summary), /Agent step completed/);
  const [note, step] = rows(tree);
  assert.equal(note.props.className, "kova-progress-commentary");
  assert.equal(text(note).trim(), "I’m working through the next step.");
  assert.match(text(step), /Completed\s*:.*Agent step completed/);
});

test("a website row uses the observed site for its logo", () => {
  const tree = MessageActivityList({
    activities: [
      {
        activityId: "site",
        tool: "read_source",
        hostname: "github.com",
        label: "Opening github.com",
        status: "running",
      },
    ],
  });
  const [logo] = elements(tree, (node) => node.type === "response-source-icon");
  assert.equal(logo.props.hostname, "github.com");
});

test("source cards follow their operation and reject foreign or unsafe destinations", () => {
  const results = Symbol.for("kova.liveResults");
  const tree = MessageActivityList({
    activities: [
      {
        tool: "gmail_search",
        status: "done",
        label: "Searched Gmail",
        [results]: [
          { title: "Notice", url: "https://mail.google.com/mail/u/0/#all/abc" },
          { title: "Fake", url: "https://example.org/" },
        ],
      },
      {
        tool: "github_read",
        status: "done",
        label: "Checked GitHub",
        [results]: [{ title: "Launch", url: "https://github.com/org/app/pull/2" }],
      },
      {
        tool: "search_web",
        status: "done",
        label: "Searched websites",
        [results]: [
          { title: "Article", url: "https://journal.example/article/1" },
          { title: "bad", url: "javascript:bad" },
        ],
      },
      { tool: "image_generation", status: "running", label: "Creating image" },
    ],
  });
  assert.equal(rows(tree).length, 4);
  assert.deepEqual(
    [...elements(tree, (node) => node.type === "a")].map((item) => item.props.href),
    [
      "https://mail.google.com/mail/u/0/#all/abc",
      "https://github.com/org/app/pull/2",
      "https://journal.example/article/1",
    ],
  );
});
