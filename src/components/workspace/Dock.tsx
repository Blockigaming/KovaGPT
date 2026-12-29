import { useState, useImperativeHandle, type ReactNode, type Ref } from "react";
import { Bot, BookOpen, X } from "lucide-react";
import { toast } from "sonner";
import type { Conversation } from "@/lib/chat-store";
import type { PendingAttachment } from "../ChatInput";
import { Studio } from "./Studio";
import { agentName, blanks, fill, type Template } from "./model";
import { useDesk } from "./store";
import "./workspace.css";
export type Workspace = { owner: string; active?: Conversation; temporary: boolean };
export type DockActions = {
  template: (t: Template) => void;
  intercept: (tool?: string | null) => boolean;
};
export function Dock({
  workspace: { owner },
  offlineStatus,
  value,
  change,
  attachments,
  actions,
  send,
}: {
  workspace: Workspace;
  offlineStatus: ReactNode;
  value: string;
  change: (s: string) => void;
  attachments: PendingAttachment[];
  actions: Ref<DockActions>;
  send: () => void;
}) {
  const [desk] = useDesk(owner);
  const [panel, show] = useState<"agents" | "templates" | null>(null);
  const [template, choose] = useState<Template>(),
    [fields, setFields] = useState<Record<string, string>>({});
  const agent = desk.agents.find((a) => a.name.toLowerCase() === agentName(value));
  const mention = value.match(/(?:^|\s)@([\w-]*)$/u);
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
    show(null);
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
      return false;
    },
  }));
  return (
    <div className="kw kw-dock">
      {panel && (
        <Studio owner={owner} agents={panel === "agents"} close={close} use={useTemplate} />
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
        {offlineStatus}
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
