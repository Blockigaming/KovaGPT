import { useEffect, useState, useRef, useImperativeHandle, type Ref } from "react";
import { Bot, BookOpen, Columns2, X, ChevronRight, ChevronLeft, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
export function Dock({
  workspace: { owner, active },
  tier,
  model,
  mode,
  value,
  change,
  attachments,
  actions,
  send,
  busy,
}: {
  workspace: Workspace;
  tier: Tier;
  model?: string;
  mode?: string;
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
  const [alternate, setAlternate] = useState(""),
    [results, write] = useState(["", ""]),
    [errors, fail] = useState(["", ""]),
    [running, run] = useState(false),
    [highlight, light] = useState(true);
  const [menu, setMenu] = useState(false);
  const [candidate, chooseModel] = useState("");
  const [resultsFor, setResultsFor] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);

  const hidden = desk.excluded[active?.id ?? ""] ?? [];
  const history = (active?.messages ?? [])
    .filter((m) => !hidden.includes(m.id) && m.content)
    .slice(-11);
  const agent = desk.agents.find((a) => a.name.toLowerCase() === agentName(value));
  const mention = value.match(/(?:^|\s)@([\w-]*)$/u);
  useEffect(() => () => controller.current?.abort(), []);
  const models = CONSUMER_MODELS.filter((m) => m.tiers.includes(tier));
  const efforts = modesForTier(tier);
  const primary =
    models.find((m) => m.id === model) ??
    models.find((m) => m.id === "kova-argon-4.6") ??
    models[0];
  const current = primary.id + ":" + (efforts.find((e) => e.id === mode)?.id ?? "instant");
  const options = models.flatMap((m) =>
    efforts.map((e) => ({
      id: m.id + ":" + e.id,
      label: m.label.replace(/^Kova /u, "") + " " + e.label,
    })),
  );
  const compare = options.find((o) => o.id === alternate && o.id !== current);
  const target = models.find((m) => m.id === candidate) ?? primary;
  const [modelList, setModelList] = useState(false);
  useEffect(() => {
    if (alternate && !compare) setAlternate("");
  }, [compare, alternate]);
  function openMenu(next: boolean) {
    if (next) {
      chooseModel(compare?.id.split(":")[0] ?? primary.id);
      setModelList(false);
    }
    setMenu(next);
  }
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
    if (!compare) return;
    const configs = [current, compare.id];
    setResultsFor(configs);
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
            {resultsFor.map((config, i) => (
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
                      setAlternate("");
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
      <div className="kw-bar kw-actions" role="group" aria-label="Chat tools">
        <button
          type="button"
          aria-label="Saved prompts"
          title="Saved prompts"
          onClick={() => show("templates")}
        >
          <BookOpen />
          <span>Prompts</span>
        </button>
        <button
          type="button"
          aria-label="Agent studio"
          title="Agent studio"
          onClick={() => show("agents")}
        >
          <Bot />
          <span>Agents</span>
        </button>
        <Popover open={menu} onOpenChange={openMenu}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Compare"
              aria-pressed={!!compare}
              title={compare ? "Compare with " + compare.label : "Compare responses"}
            >
              <Columns2 />
              <span>{compare ? "vs. " + compare.label : "Compare"}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            onCloseAutoFocus={(event) => {
              // The exit animation can finish after focus has moved into a different menu.
              if (document.activeElement && document.activeElement !== document.body)
                event.preventDefault();
            }}
            align="end"
            side="top"
            sideOffset={6}
            className="kw kw-compare-menu"
            aria-label="Compare with"
          >
            {modelList ? (
              <>
                <button type="button" onClick={() => setModelList(false)}>
                  <ChevronLeft />
                  Models
                </button>
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={m.id === target.id}
                    onClick={() => {
                      chooseModel(m.id);
                      setModelList(false);
                    }}
                  >
                    {m.label.replace(/^Kova /u, "")}
                    {m.id === target.id && <Check />}
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="kw-compare-title">Compare with</div>
                {models.length > 1 && (
                  <button
                    type="button"
                    aria-label="Change comparison model"
                    onClick={() => setModelList(true)}
                  >
                    {target.label.replace(/^Kova /u, "")} <ChevronRight />
                  </button>
                )}
                <div className="kw-efforts">
                  {efforts.map((e) => {
                    const id = target.id + ":" + e.id;
                    return (
                      <button
                        type="button"
                        key={id}
                        disabled={id === current}
                        aria-label={e.label}
                        aria-pressed={id === compare?.id}
                        onClick={() => {
                          setAlternate(id);
                          setMenu(false);
                        }}
                      >
                        {e.label}
                        {id === current ? (
                          <small>In use</small>
                        ) : id === compare?.id ? (
                          <Check />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <small>Comparing uses two text requests.</small>
              </>
            )}
          </PopoverContent>
        </Popover>
        {compare && (
          <button
            className="kw-dismiss"
            type="button"
            aria-label="Stop comparing"
            onClick={() => setAlternate("")}
          >
            <X />
          </button>
        )}
      </div>
      {editing && (
        <div className="kw-fields" role="group" aria-label={editing.name}>
          <div className="kw-variables">
            {blanks(editing.body).map((name, i) => (
              <label key={name}>
                <span>{name.replaceAll("_", " ")}</span>
                <input
                  autoFocus={i === 0}
                  aria-label={name}
                  value={Object.hasOwn(fields, name) ? fields[name] : ""}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      choose(undefined);
                    }
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  onChange={(e) => {
                    const next = { ...fields, [name]: e.target.value };
                    setFields(next);
                    change(fill(editing.body, next));
                  }}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            className="kw-dismiss"
            aria-label="Finish editing fields"
            onClick={() => choose(undefined)}
          >
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
