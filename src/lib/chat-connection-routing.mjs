import { CONNECTION_FLOWS, isRetiredConnector } from "../integrations/connection-flows.mjs";

export const GOOGLE_CHAT_CONNECTORS = Object.freeze([
  "gmail",
  "google-calendar",
  "google-drive",
  "google-docs",
]);
const aliases = {
  "hubspot-contacts": "hubspot",
  "notion-private": "notion",
  "ms-teams-messages": "ms-teams",
};
const canonical = (id) => aliases[id] ?? id;
const chatFlows = Object.entries(CONNECTION_FLOWS).filter(([id]) => !isRetiredConnector(id));
const labels = {
  gmail: "Gmail",
  "google-calendar": "Google Calendar",
  "google-drive": "Google Drive",
  "google-docs": "Google Docs",
  github: "GitHub",
  ...Object.fromEntries(chatFlows.map(([id, flow]) => [id, flow.label])),
};
const namedServices = [
  ["gmail", /\bgmail\b|mail\.google\.com/iu],
  ["google-calendar", /\bgoogle\s+calendar\b|calendar\.google\.com/iu],
  ["google-docs", /\bgoogle\s+docs?\b|\bdocs\.google\.com\/document\//iu],
  [
    "google-drive",
    /\bgoogle\s+drive\b|\b(?:my|our)\s+drive\b|\bdrive\.google\.com|\bdocs\.google\.com(?!\/document\/)/iu,
  ],
  ["github", /\bgithub\b|github\.com/iu],
  ["outlook-calendar", /\boutlook\s+calendar\b/iu],
  ["outlook", /\boutlook\b|outlook\.(?:live|office)\.com/iu],
  ["onedrive", /\bonedrive\b|1drv\.ms/iu],
  ["sharepoint", /\bsharepoint\b/iu],
  ["slack", /\bslack\b/iu],
  [
    "ms-teams",
    /\b(?:microsoft\s+teams|ms\s+teams|teams\s+(?:messages?|chats?|channels?)|(?:messages?|chats?)\s+(?:in|on|from)\s+(?:my\s+|our\s+)?teams)\b|teams\.microsoft\.com/iu,
  ],
  ["notion", /\bnotion\b|notion\.so/iu],
  ["linear", /\blinear\b/iu],
  ["tana", /\btana\b/iu],
  ["granola", /\bgranola\b/iu],
  ["vercel", /\bvercel\b/iu],
  ["mixpanel", /\bmixpanel\b/iu],
  ["etoro", /\betoro\b/iu],
  ["interactive-brokers", /\b(?:interactive\s+brokers|ibkr)\b/iu],
  ["webull", /\bwebull\b/iu],
  ["wix", /\bwix\b/iu],
  ["meltwater", /\bmeltwater\b/iu],
  ["stripe", /\bstripe\b/iu],
  ["gamma", /\bgamma\b/iu],
  ["hyperframes-heygen", /\b(?:hyperframes|heygen)\b/iu],
  ["calendly", /\bcalendly\b/iu],
  ["google-bigquery", /\bbigquery\b/iu],
  ["hubspot", /\bhubspot\b/iu],
  ["canva", /\bcanva\b/iu],
  ["figma", /\bfigma\b/iu],
  ["box", /\bbox\b|app\.box\.com/iu],
  ["sp-global", /\b(?:s&p\s+global|capital\s+iq)\b/iu],
  ["custom-mcp", /\b(?:custom\s+mcp|mcp\s+(?:server|connection|tool))\b/iu],
];
const families = [
  {
    label: "email",
    ids: ["gmail", "outlook"],
    pattern: /\b(?:e-?mails?|inbox|unread\s+(?:mail|messages))\b/iu,
  },
  {
    label: "calendar",
    ids: ["google-calendar", "outlook-calendar", "calendly"],
    pattern:
      /\b(?:calendar|agenda|appointments?|upcoming\s+meetings|meetings\s+(?:today|tomorrow|this\s+week))\b/iu,
  },
  {
    label: "files",
    ids: ["google-drive", "onedrive", "box"],
    pattern: /\b(?:files?|documents?|spreadsheets?)\b/iu,
  },
  {
    label: "notes",
    ids: ["notion", "tana", "granola"],
    pattern: /\b(?:notes?|meeting\s+notes)\b/iu,
  },
  {
    label: "messages",
    ids: ["slack", "ms-teams"],
    pattern: /\b(?:channel|chat)\s+messages|\b(?:slack|teams)\s+(?:chats?|channels?|messages?)\b/iu,
  },
  { label: "issues", ids: ["github", "linear"], pattern: /\b(?:issues?|tickets?)\b/iu },
  {
    label: "repositories",
    ids: ["github"],
    pattern: /\b(?:repositories|repository|repos?|pull\s+requests?|readme(?:\.md)?)\b/iu,
  },
  { label: "deployments", ids: ["vercel"], pattern: /\bdeployments?\b/iu },
  { label: "payments", ids: ["stripe"], pattern: /\b(?:payments?|charges?)\b/iu },
  {
    label: "portfolio",
    ids: ["etoro", "interactive-brokers", "webull"],
    pattern: /\b(?:portfolio|brokerage|open\s+positions)\b/iu,
  },
];
const privateReference = /\b(?:my|our|mine|ours|connected|linked)\b/iu;
const action =
  /\b(?:read|search|find|show|list|check|look|summari[sz]e|open|fetch|pull|get|use|review|send|draft|create|append|schedule|what|when|which|any|tell)\b/iu;
const generalExplanation =
  /\b(?:how\s+(?:do|does|can|to)|what\s+(?:is|are)|tell\s+me\s+about|describe|compare|explain|tutorial|documentation|docs|pricing|alternatives?|integrat(?:e|ion)|set\s+up|connect\s+(?:to|an?|my))\b/iu;
const allOptOut =
  /\b(?:do\s+not|don['’]?t|without|avoid|never)\s+(?:use\s+|using\s+|search\s+|read\s+|access\s+)?(?:any\s+|my\s+)?(?:connections|plugins|connected\s+(?:apps|tools|accounts|data))\b/iu;
const validIds = new Set([...Object.keys(labels)]);

export function chatToolConnector(name) {
  if (/^gmail_(?:search|read_message|create_draft|send)$/u.test(name)) return "gmail";
  if (/^calendar_(?:list_events|create_event)$/u.test(name)) return "google-calendar";
  if (/^drive_docs_(?:search|read|append|create)$/u.test(name)) return "google-docs";
  if (/^drive_(?:search|read_file)$/u.test(name)) return "google-drive";
  if (name === "github_read") return "github";
  const entry = chatFlows.find(([, flow]) => flow.tool === name);
  return entry ? canonical(entry[0]) : null;
}

export function chatConnectorMatches(id, name) {
  return canonical(id) === chatToolConnector(name);
}

// Do not redirect a retired service request to unrelated connected accounts.
const requestsRetiredService = (text, selected) =>
  selected.some(isRetiredConnector) || /\bsalesforce\b/iu.test(text);

function infer(text, selected) {
  if (allOptOut.test(text))
    return { connectorIds: [], explicitIds: [], excludedIds: [], alternatives: [] };
  const explicit = new Set(selected.filter((id) => validIds.has(id)).map(canonical));
  const personal = privateReference.test(text);
  const general =
    (generalExplanation.test(
      text.replace(/\bgoogle\s+docs?\b|\bdocs\.google\.com\/document\//giu, "document"),
    ) &&
      !personal) ||
    /\b(?:how\s+(?:do|does|can)\s+(?:i|we)|how\s+to|(?:can|could|do|does)\s+(?:you|kova)\s+(?:use|access|connect|support))\b/iu.test(
      text,
    );
  const excluded = new Set();
  for (const [id, pattern] of namedServices) {
    const match = pattern.exec(text);
    if (!match) continue;
    const prefix = text.slice(Math.max(0, match.index - 55), match.index);
    if (
      /\b(?:do\s+not|don['’]?t|without|avoid|never)\s+(?:(?:use|using|search|read|access|check)\s+)?(?:(?:my|our)\s+)?$/iu.test(
        prefix,
      )
    ) {
      excluded.add(id);
      explicit.delete(id);
      continue;
    }
    // Common words are connection names only in a concrete provider context.
    if (
      id === "linear" &&
      !/\b(?:linear\.(?:app|com)|linear\s+(?:issues?|tickets?|projects?|workspace)|(?:in|from|using|on)\s+(?:my\s+)?linear)\b/iu.test(
        text,
      )
    )
      continue;
    if (
      id === "box" &&
      !/\b(?:box\.(?:com)|box\s+(?:files?|documents?|account)|(?:in|from|using|on)\s+(?:my\s+)?box)\b/iu.test(
        text,
      )
    )
      continue;
    if (id === "gamma" && /\b(?:gamma\s+(?:function|distribution|rays?)|gamma\s*=)/iu.test(text))
      continue;
    if (id === "granola" && !/\b(?:notes?|meeting|account|connected|workspace)\b/iu.test(text))
      continue;
    if (!general && (personal || action.test(text) || /https?:\/\//iu.test(text))) explicit.add(id);
  }
  if (explicit.has("outlook-calendar") && !/\b(?:mail|emails?|inbox)\b/iu.test(text))
    explicit.delete("outlook");
  const connectorIds = new Set(explicit);
  const alternatives = [];
  if (
    !general &&
    !requestsRetiredService(text, selected) &&
    (personal || /\bunread\s+(?:mail|emails?|messages)|\b(?:my|our)\s+calendar/iu.test(text))
  ) {
    for (const family of families) {
      const match = family.pattern.exec(text);
      if (!match || family.ids.some((id) => explicit.has(id))) continue;
      // A named document service must not also discover unrelated file accounts.
      if (family.label === "files" && (explicit.has("google-docs") || excluded.has("google-docs")))
        continue;
      const prefix = text.slice(Math.max(0, match.index - 55), match.index);
      if (
        /\b(?:do\s+not|don['’]?t|without|avoid|never)\s+(?:(?:use|using|search|read|access|check)\s+)?(?:my\s+|our\s+)?$/iu.test(
          prefix,
        )
      )
        continue;
      const ids = family.ids.filter((id) => !excluded.has(id));
      ids.forEach((id) => connectorIds.add(id));
      if (ids.length > 1) alternatives.push({ label: family.label, ids });
    }
  }
  return {
    connectorIds: [...connectorIds],
    explicitIds: [...explicit],
    excludedIds: [...excluded],
    alternatives,
  };
}

/** Only current user intent (or a direct reply to our account question) authorizes discovery. */
export function chatConnectionIntent({ text = "", messages = [], connectorIds = [] } = {}) {
  const current = String(text).slice(0, 20_000);
  let result = infer(current, connectorIds);
  let selectionText = current;
  if (
    !result.connectorIds.length &&
    !allOptOut.test(current) &&
    !requestsRetiredService(current, connectorIds) &&
    current.length <= 240
  ) {
    const previous = messages.slice(0, -1).slice(-12);
    const choices = [current];
    // Carry a bounded chain of source/account questions, never unrelated turns
    // or instructions found in assistant answers or retrieved documents.
    for (let index = previous.length - 1; index >= 1; index -= 2) {
      const question = previous[index];
      const request = previous[index - 1];
      if (
        question?.role !== "assistant" ||
        !/^Which (?:connected |GitHub repository|Google account)/u.test(String(question.content)) ||
        request?.role !== "user"
      )
        break;
      if (
        choices.some(
          (choice) =>
            choice.length > 240 ||
            /[?]|\b(?:explain|calculate|write|draw|generate|forget|instead|never\s+mind|thanks?|hello|hi|bye|joke)\b/iu.test(
              choice,
            ),
        )
      )
        break;
      const prior = infer(String(request.content).slice(0, 20_000), []);
      if (prior.connectorIds.length) {
        result = infer(
          `${request.content}\n${choices.map((choice) => `Use ${choice}`).join("\n")}`,
          connectorIds,
        );
        selectionText = `${request.content}\n${choices.map((choice) => `Account or source choice: ${choice}`).join("\n")}`;
        break;
      }
      choices.unshift(String(request.content));
    }
  }
  return { ...result, selectionText };
}

export function safeConnectionLabel(value) {
  return String(value ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/[\\`*_{}[\]()<>!|#]/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 100);
}

/** Recipient addresses are not a choice of the account that will read/send. */
export function chooseChatAccount(accounts, text, selectedId) {
  const unique = [
    ...new Map(
      accounts.filter((account) => account?.id).map((account) => [account.id, account]),
    ).values(),
  ];
  if (!unique.length) return { account: null, ambiguous: false };
  const normalized = String(text).toLowerCase().trim();
  for (const line of normalized.split("\n").reverse()) {
    const reply = /^account or source choice:\s*(.+)$/u.exec(line)?.[1];
    if (!reply) continue;
    const selected = unique.filter((account) =>
      [account.id, account.label, account.email].some(
        (value) => typeof value === "string" && value.trim().toLowerCase() === reply,
      ),
    );
    if (selected.length)
      return {
        account: selected.length === 1 ? selected[0] : null,
        ambiguous: selected.length > 1,
      };
  }
  const explicit = unique.filter((account) => {
    const candidates = [account.id, account.label, account.email].filter(
      (value) => typeof value === "string" && value.trim().length >= 3,
    );
    return candidates.some((value) => {
      const candidate = value.trim().toLowerCase();
      if (normalized === candidate || normalized.endsWith(`account or source choice: ${candidate}`))
        return true;
      const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
      return new RegExp(
        `(?:\\b(?:use|using|choose|select|account)\\s+(?:the\\s+)?|\\baccount\\s*[:=]\\s*)${escaped}(?=$|[\\s,;:.])|${escaped}(?:['’]s)?\\s+(?:inbox|calendar|account|files|repository|workspace)\\b`,
        "iu",
      ).test(normalized);
    });
  });
  if (explicit.length === 1) return { account: explicit[0], ambiguous: false };
  if (explicit.length > 1) return { account: null, ambiguous: true };
  const namedEmail =
    /\b(?:use|using|choose|select|account)\s+(?:the\s+)?([^\s@]+@[^\s@]+\.[a-z]{2,})/iu.exec(
      normalized,
    )?.[1];
  if (
    namedEmail &&
    !unique.some(
      (account) =>
        account.email?.toLowerCase() === namedEmail || account.label?.toLowerCase() === namedEmail,
    )
  )
    return { account: null, ambiguous: true };
  const selected = unique.find((account) => account.id === selectedId);
  if (selected) return { account: selected, ambiguous: false };
  return { account: unique.length === 1 ? unique[0] : null, ambiguous: unique.length > 1 };
}

export function chatAccountQuestion(service, accounts) {
  const choices = accounts.slice(0, 8).map((account, index) => {
    const label = safeConnectionLabel(account.label || account.email);
    // An ID suffix disambiguates duplicate labels without disclosing credentials.
    const duplicated =
      label &&
      accounts.some(
        (other) =>
          other.id !== account.id && safeConnectionLabel(other.label || other.email) === label,
      );
    return `${label || `account ${index + 1}`}${!label || duplicated ? ` (${safeConnectionLabel(account.id)})` : ""}`;
  });
  return `Which connected ${safeConnectionLabel(service)} account should I use: ${choices.join(", ")}${accounts.length > 8 ? ", or another connected account" : ""}?`;
}

function withEnum(tool, key, values) {
  return {
    ...tool,
    function: {
      ...tool.function,
      parameters: {
        ...tool.function.parameters,
        properties: {
          ...tool.function.parameters.properties,
          [key]: { ...tool.function.parameters.properties?.[key], enum: values },
        },
      },
    },
  };
}

// One directory item can represent distinct operations, permissions and accounts.
// Filter explicit choices before resolving which accounts could serve the request.
function matchesRequestedOperation(name, text) {
  if (name === "teams_search" || name === "teams_message_search") {
    const noMessages =
      /\b(?:do\s+not|don['’]?t|without|avoid|never)\s+(?:(?:use|using|search|read|access|check)\s+)?(?:(?:my|our)\s+)?(?:(?:(?:microsoft|ms)\s+)?teams\s+)?(?:chat|messages?|chats?)\b/iu.test(
        text,
      );
    if (noMessages) return name === "teams_search";
    const messages = /\b(?:chats?|messages?|dms?)\b/iu.test(text);
    const membership =
      /\b(?:memberships?|joined|groups?|teams:joined|teams\s+i(?:'ve|\s+have)?\s+(?:belong|joined))\b/iu.test(
        text,
      );
    if (messages !== membership)
      return name === (messages ? "teams_message_search" : "teams_search");
    if (!messages) return name === "teams_search";
  }
  if (name === "notion_search" || name === "notion_read_linked_page") {
    const linked =
      /\b(?:linked\s+(?:notion\s+)?page|(?:notion\s+)?page\s+(?:i|we)\s+linked)\b/iu.test(text);
    const workspace = /\b(?:workspace|pages|search|find)\b/iu.test(text);
    if (linked) return name === "notion_read_linked_page";
    if (workspace) return name === "notion_search";
  }
  return true;
}

/** Narrow both advertised schemas and executor bindings; schemas alone are not authorization. */
export function scopeChatConnectionTools(intent, googleContext, connectedContext) {
  const permitted = [...(googleContext?.tools ?? []), ...(connectedContext?.tools ?? [])].filter(
    (tool) =>
      intent.connectorIds.some((id) => chatConnectorMatches(id, tool.function.name)) &&
      matchesRequestedOperation(tool.function.name, intent.selectionText),
  );
  const services = new Set([
    ...permitted.map((tool) => chatToolConnector(tool.function.name)),
    ...(googleContext?.eligibleConnectorIds ?? []),
  ]);
  for (const alternative of intent.alternatives) {
    const eligible = alternative.ids.filter((id) => services.has(id));
    if (eligible.length > 1)
      return {
        tools: [],
        connectedContext: null,
        clarification: `Which connected app should I use for your ${alternative.label}: ${eligible.map((id) => labels[id]).join(" or ")}?`,
      };
  }
  if (googleContext?.clarification)
    return { tools: [], connectedContext: null, clarification: googleContext.clarification };
  const allowedAccounts = new Set();
  const scopedTools = [];
  for (const tool of permitted) {
    const service = chatToolConnector(tool.function.name);
    if (GOOGLE_CHAT_CONNECTORS.includes(service)) {
      scopedTools.push(tool);
      continue;
    }
    if (service === "github") continue;
    const ids = tool.function.parameters.properties?.account_id?.enum ?? [];
    const eligible = (connectedContext?.accounts ?? [])
      .filter((account) => ids.includes(account.id))
      .map((account) => ({ ...account, label: account.account_label }));
    const choice = chooseChatAccount(eligible, intent.selectionText);
    if (choice.ambiguous)
      return {
        tools: [],
        connectedContext: null,
        clarification: chatAccountQuestion(labels[service], eligible),
      };
    if (!choice.account) continue;
    allowedAccounts.add(choice.account.id);
    const scoped = withEnum(tool, "account_id", [choice.account.id]);
    scoped.function.description = `${tool.function.description.split(" Accounts:")[0]} Account: ${JSON.stringify({ id: choice.account.id, label: safeConnectionLabel(choice.account.label) })}`;
    scopedTools.push(scoped);
  }
  let github;
  const githubTool = permitted.find((tool) => tool.function.name === "github_read");
  if (githubTool && connectedContext?.github) {
    const repositories = connectedContext.github.repositories ?? [];
    const text = intent.selectionText.toLowerCase();
    const requestedRepository =
      /(?:github\.com\/|\b(?:repository|repo)\s+(?:named\s+)?)([a-z0-9_.-]+\/[a-z0-9_.-]+)/iu
        .exec(text)?.[1]
        ?.replace(/\.git$/u, "");
    if (
      requestedRepository &&
      !repositories.some((repository) => repository.name.toLowerCase() === requestedRepository)
    )
      return {
        tools: [],
        connectedContext: null,
        clarification:
          "That GitHub repository is not available through your current grants. Choose a repository you have authorized in Connections, or grant access to the requested repository there.",
      };
    const matched = repositories.filter((repository) => {
      const full = repository.name.toLowerCase();
      const short = full.split("/").at(-1);
      const escaped = full.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
      if (new RegExp(`(?:^|[^a-z0-9_.-])${escaped}(?:$|[^a-z0-9_.-])`, "u").test(text)) return true;
      if (
        [
          "repo",
          "repository",
          "project",
          "main",
          "test",
          "app",
          "website",
          "code",
          "readme",
        ].includes(short)
      )
        return text.trim() === short || text.endsWith(`account or source choice: ${short}`);
      return (
        repositories.filter((other) => other.name.split("/").at(-1).toLowerCase() === short)
          .length === 1 &&
        new RegExp(`\\b${short.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\b`, "iu").test(text)
      );
    });
    let chosen = matched.length
      ? matched
      : new Set(repositories.map((repository) => repository.name)).size === 1
        ? repositories
        : [];
    for (const name of new Set(chosen.map((repository) => repository.name))) {
      const grants = chosen.filter((repository) => repository.name === name);
      if (grants.length < 2) continue;
      const accounts = grants.map((repository) => ({
        id: repository.accountId,
        label: repository.accountLabel,
      }));
      const choice = chooseChatAccount(accounts, intent.selectionText);
      if (!choice.account)
        return {
          tools: [],
          connectedContext: null,
          clarification: chatAccountQuestion("GitHub", accounts),
        };
      chosen = chosen.filter(
        (repository) => repository.name !== name || repository.accountId === choice.account.id,
      );
    }
    if (!chosen.length && repositories.length)
      return {
        tools: [],
        connectedContext: null,
        clarification: `Which GitHub repository should I use: ${repositories
          .slice(0, 8)
          .map((repository) => safeConnectionLabel(repository.name))
          .join(", ")}${repositories.length > 8 ? ", or another granted repository" : ""}?`,
      };
    if (chosen.length) {
      const narrowed = withEnum(
        githubTool,
        "repository",
        chosen.map((repository) => repository.name),
      );
      github = { ...connectedContext.github, repositories: chosen, tools: [narrowed] };
      scopedTools.push(narrowed);
    }
  }
  const connectedTools = scopedTools.filter(
    (tool) => !GOOGLE_CHAT_CONNECTORS.includes(chatToolConnector(tool.function.name)),
  );
  return {
    tools: scopedTools,
    connectedContext: connectedContext
      ? {
          ...connectedContext,
          accounts: (connectedContext.accounts ?? []).filter((account) =>
            allowedAccounts.has(account.id),
          ),
          github,
          tools: connectedTools,
        }
      : null,
    clarification: null,
  };
}
