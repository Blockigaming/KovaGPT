import { useEffect, useState, useRef, useImperativeHandle, type Ref } from "react";
import { Bot, BookOpen, Columns2, X } from "lucide-react";
import { toast } from "sonner";
import { CONSUMER_MODELS } from "@/lib/consumer-model-selection.mjs";
import { modesForTier, type Tier } from "@/lib/modes";
import type { Conversation } from "@/lib/chat-store";
import type { PendingAttachment } from "../ChatInput";
import { Studio } from "./Studio";
import { Panel } from "./Panel";
import { agentName, blanks, fill, type Template } from "./model";
import { useDesk } from "./store";
import { sideRequest } from "./request";
import diff from "fast-diff";
import "./workspace.css";
export type Workspace = { owner: string; active?: Conversation; temporary: boolean };
export type DockActions = {
  template: (t: Template) => void;
  intercept: (tool?: string | null) => boolean;
};
function Difference({ results, index }: { results: string[]; index: number }) {
  const [a, b] = results;
  // Bound edit distance work on large or unrelated documents.
  const limit = 6000;
  const parts = diff(a.slice(0, limit), b.slice(0, limit), undefined, true);
  function category(text: string) {
    if (/(?:[{};]|=>|\b(?:class|function|def|import|return)\b)/u.test(text))
      return "Code structure";
    if (
      /\b(?:if|unless|because|therefore|not|never|always|only|instead|however|except)\b/iu.test(
        text,
      )
    )
      return "Reasoning or condition";
    if (/\d|https?:/u.test(text)) return "Figure or citation";
    return "Wording or claim";
  }
  return (
    <>
      {parts.map(([op, text], i) =>
        op === 0 ? (
          text
        ) : op === (index ? 1 : -1) ? (
          <mark title={category(text)} key={i}>
            {text}
          </mark>
        ) : null,
      )}
      {results[index].slice(limit)}
      {results[index].length > limit && (
        <small>Highlighting covers the first 6,000 characters.</small>
      )}
    </>
  );
}
const size = (s: string) => Math.ceil(new TextEncoder().encode(s).length / 3);
export function Dock({
  workspace: { owner, active },
  tier,
  value,
  change,
  attachments,
  actions,
  send,
  busy,
}: {
  workspace: Workspace;
  tier: Tier;
  value: string;
  change: (s: string) => void;
  attachments: PendingAttachment[];
  actions: Ref<DockActions>;
  send: () => void;
  busy: boolean;
}) {
  const [desk] = useDesk(owner);
  const [panel, show] = useState<"agents" | "templates" | "results" | null>(null);
  const [template, choose] = useState<Template>(),
    [fields, setFields] = useState<Record<string, string>>({});
  const [compare, toggle] = useState(false),
    [results, write] = useState(["", ""]),
    [errors, fail] = useState(["", ""]),
    [running, run] = useState(false),
    [highlight, light] = useState(true);
  const [usage, setUsage] = useState<{ input?: number; system?: number }>({});
  const [details, reveal] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [configs, setConfigs] = useState(["kova-argon-4.6:instant", "kova-argon-4.6:thinking"]);
  const hidden = desk.excluded[active?.id ?? ""] ?? [];
  const history = (active?.messages ?? [])
    .filter((m) => !hidden.includes(m.id) && m.content)
    .slice(-11);
  const agent = desk.agents.find((a) => a.name.toLowerCase() === agentName(value));
  const mention = value.match(/(?:^|\s)@([\w-]*)$/u);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const receive = (e: Event) => {
      const data = (e as CustomEvent).detail;
      if (data.owner === owner && data.chat === active?.id) setUsage(data);
    };
    window.addEventListener("kova-context-usage", receive);
    return () => window.removeEventListener("kova-context-usage", receive);
  }, [owner, active?.id]);
  const sections = [
    { name: "System instructions", count: usage.system ?? 0 },
    {
      name: "Uploaded documents",
      count: attachments.reduce(
        (n, a) => n + (a.kind === "image" ? 1200 : size(a.textContent ?? "")),
        size(agent?.knowledge ?? ""),
      ),
    },
    {
      name: "Conversation history and draft",
      count: history.reduce((n, m) => n + size(m.content) + 4, size(value)),
    },
  ];
  const total = sections.reduce((n, s) => n + s.count, 0);
  const percent = total / 1280;
  const options = CONSUMER_MODELS.filter((m) => m.tiers.includes(tier)).flatMap((m) =>
    modesForTier(tier).map((mode) => ({
      id: m.id + ":" + mode.id,
      label: m.label + " · " + mode.label,
    })),
  );
  function useTemplate(t: Template | string) {
    show(null);
    setFields({});
    if (typeof t === "string") {
      choose(undefined);
      change(value + " " + t);
      return;
    }
    choose(blanks(t.body).length ? t : undefined);
    change(t.body);
  }
  function close() {
    controller.current?.abort();
    show(null);
  }
  async function compareNow() {
    const next = new AbortController();
    controller.current = next;
    run(true);
    show("results");
    write(["", ""]);
    fail(["", ""]);
    const messages = [
      ...history.map(({ role, content }) => ({ role, content })),
      { role: "user" as const, content: value },
    ];
    await Promise.all(
      configs.map(async (id, i) => {
        const [hostedModel, mode] = id.split(":");
        try {
          await sideRequest(
            owner,
            active,
            messages,
            next.signal,
            (t) => {
              if (!next.signal.aborted) write((prev) => prev.map((s, j) => (j === i ? s + t : s)));
            },
            { mode, hostedModel },
            agent,
          );
        } catch (e) {
          if (!next.signal.aborted) fail((prev) => prev.map((s, j) => (j === i ? String(e) : s)));
        }
      }),
    );
    if (controller.current === next) run(false);
  }
  const editing = template && value === fill(template.body, fields) ? template : undefined;
  useImperativeHandle(actions, () => ({
    template: useTemplate,
    intercept(tool) {
      if (editing && blanks(editing.body).some((k) => !fields[k]?.trim())) {
        toast.error("Fill each prompt field before sending.");
        return true;
      }
      if (
        agent &&
        ((!agent.files && attachments.length) ||
          (!agent.web && tool === "web_search") ||
          (!agent.code && ["data_analysis", "file_analysis"].includes(tool ?? "")) ||
          tool === "image")
      ) {
        toast.error("This agent does not allow the selected tool or files.");
        return true;
      }
      if (!compare) return false;
      if (!navigator.onLine) {
        toast.error("Reconnect to compare.");
        return true;
      }
      if (attachments.length || tool || active?.kova || active?.skill) {
        toast.error("Compare supports plain text without a selected tool, Kova or skill.");
        return true;
      }
      if (configs[0] === configs[1]) {
        toast.error("Select different configurations.");
        return true;
      }
      if (!busy && !running && value.trim()) void compareNow();
      return true;
    },
  }));
  return (
    <div className="kw kw-dock">
      {panel && panel !== "results" && (
        <Studio owner={owner} agents={panel === "agents"} close={close} use={useTemplate} />
      )}
      {panel === "results" && (
        <Panel styleName="kw-wide" title="Compare responses" close={close}>
          <div className="kw-bar">
            <button type="button" aria-pressed={highlight} onClick={() => light(!highlight)}>
              Highlight differences
            </button>
            <small>
              {running
                ? "Generating two responses…"
                : "Text differences only. Verify factual claims independently."}
            </small>
          </div>
          <div className="kw-split">
            {configs.map((config, i) => (
              <section key={config}>
                <h3>{options.find((o) => o.id === config)?.label}</h3>
                <p>
                  {errors[i] ||
                    (!running && highlight && results.every(Boolean) ? (
                      <Difference results={results} index={i} />
                    ) : (
                      results[i] || "Waiting…"
                    ))}
                </p>
                {results[i] && !running && (
                  <button
                    type="button"
                    onClick={() => {
                      change(results[i]);
                      toggle(false);
                      close();
                    }}
                  >
                    Use as draft
                  </button>
                )}
              </section>
            ))}
          </div>
        </Panel>
      )}
      {editing && (
        <div className="kw-fields">
          {editing.body.split(/(\{\{[\w -]+\}\})/gu).map((part, i) =>
            i % 2 ? (
              <input
                key={i}
                autoFocus={i === 1}
                placeholder={part.slice(2, -2)}
                aria-label={part.slice(2, -2)}
                value={fields[part.slice(2, -2)] ?? ""}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                onChange={(e) => {
                  const next = { ...fields, [part.slice(2, -2)]: e.target.value };
                  setFields(next);
                  change(fill(editing.body, next));
                }}
              />
            ) : (
              part
            ),
          )}
          <button
            type="button"
            aria-label="Finish editing fields"
            onClick={() => choose(undefined)}
          >
            <X />
          </button>
        </div>
      )}
      {mention &&
        desk.agents
          .filter((a) => a.name.toLowerCase().startsWith(mention[1].toLowerCase()))
          .map((a) => (
            <button
              type="button"
              key={a.name}
              onClick={() => change(value.slice(0, value.lastIndexOf("@")) + "@" + a.name + " ")}
            >
              @{a.name}
            </button>
          ))}
      {agent && (
        <small>
          Using @{agent.name} ·{" "}
          {[agent.web && "web", agent.files && "files", agent.code && "code"]
            .filter(Boolean)
            .join(", ") || "text only"}
        </small>
      )}
      {compare && (
        <>
          <div className="kw-pair">
            {configs.map((config, i) => (
              <select
                key={i}
                aria-label={"Configuration " + (i + 1)}
                value={config}
                onChange={(e) => setConfigs(configs.map((c, j) => (i === j ? e.target.value : c)))}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            ))}
          </div>
          <small>Two separate requests count toward usage. Text only.</small>
        </>
      )}
      {details && (
        <div className="kw-usage">
          {sections.map((s) => (
            <span key={s.name}>
              {s.name} · {s.count || "—"}
            </span>
          ))}
          <small>
            {usage.input
              ? "Last provider input · " + usage.input.toLocaleString() + " tokens"
              : "Estimate for visible text. System usage appears after a reply."}
          </small>
        </div>
      )}
      <div className="kw-bar">
        <button
          type="button"
          className="kw-meter"
          aria-expanded={details}
          onClick={() => reveal(!details)}
          data-risk={percent >= 90 ? "high" : percent >= 75 ? "medium" : "low"}
        >
          <span className="kw-track">
            {sections.map((s) => (
              <i
                key={s.name}
                title={s.name + " · " + s.count}
                style={{ width: s.count / 1280 + "%", minWidth: s.count ? 3 : 0 }}
              />
            ))}
          </span>
          <span>
            ≈ {total.toLocaleString()} / 128,000<span className="kw-units"> tokens</span>
          </span>
        </button>
        <button
          type="button"
          aria-label="Saved prompts"
          title="Saved prompts"
          onClick={() => show("templates")}
        >
          <BookOpen />
        </button>
        <button
          type="button"
          aria-label="Agent studio"
          title="Agent studio"
          onClick={() => show("agents")}
        >
          <Bot />
        </button>
        <button
          type="button"
          aria-label="Compare"
          title="Compare"
          aria-pressed={compare}
          onClick={() => toggle(!compare)}
        >
          <Columns2 />
          <span className="kw-units">Compare</span>
        </button>
      </div>
    </div>
  );
}
