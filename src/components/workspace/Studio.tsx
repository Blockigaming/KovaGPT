import { useState } from "react";
import { Paperclip, Pencil, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "./Panel";
import { validAgent, type Persona, type Template } from "./model";
import { useDesk } from "./store";
import "./studio.css";
const fresh: Persona = {
  name: "",
  instructions: "",
  schema: "",
  web: false,
  code: false,
  files: false,
  knowledge: "",
};
const blank: Template = { id: "", category: "", name: "", body: "" };
export function Studio({
  owner,
  agents,
  close,
  use,
}: {
  owner: string;
  agents: boolean;
  close: () => void;
  use: (t: Template | string) => void;
}) {
  const [desk, save] = useDesk(owner);
  const [a, edit] = useState(fresh),
    [t, change] = useState(blank),
    [query, search] = useState("");
  const match = (text: string) => text.toLowerCase().includes(query.toLowerCase());
  const list = desk.templates
    .filter((x) => match(x.category + " " + x.name + " " + x.body))
    .sort((x, y) => x.category.localeCompare(y.category));
  const others = desk.agents.filter((x) => x.name.toLowerCase() !== a.name.toLowerCase());
  const matches = desk.agents.filter((x) => match(x.name));
  async function file(f: File | undefined, importing = false) {
    if (!f) return;
    try {
      if (f.size > 100000) throw Error("Too large");
      const text = await f.text();
      if (importing) {
        const value = JSON.parse(text);
        if (!validAgent(value)) throw Error();
        edit({
          name: value.name,
          instructions: value.instructions,
          schema: value.schema,
          web: false,
          files: false,
          code: false,
          knowledge: "",
        });
        toast.message("Review the preset. Permissions start off for imports.");
      } else {
        if (text.length + f.name.length + a.knowledge.length + 5 > 16000 || text.includes("\0"))
          throw Error();
        edit({ ...a, knowledge: a.knowledge + "\n" + f.name + "\n" + text });
      }
    } catch {
      toast.error(
        importing
          ? "Choose a valid Kova agent JSON file."
          : "Use text files totaling up to 16,000 characters.",
      );
    }
  }
  function share() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ ...a, knowledge: "" }, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = a.name + ".kova.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Panel title={agents ? "Agent studio" : "Saved prompts"} close={close} styleName="kw-studio">
      <div className="kw-studio-info">
        <small>Saved in this browser for your account</small>
        {agents && (
          <label className="kw-studio-upload">
            <Upload aria-hidden="true" />
            Import agent
            <input
              type="file"
              accept=".json"
              onChange={(e) => void file(e.target.files?.[0], true)}
            />
          </label>
        )}
      </div>
      {Boolean(agents ? desk.agents.length : desk.templates.length) && (
        <div className="kw-studio-library">
          <div className="kw-studio-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Find saved items"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={agents ? "Search agents" : "Search prompts or categories"}
            />
          </div>
          <div className="kw-list">
            {!(agents ? matches.length : list.length) && <small role="status">No matches</small>}
            {agents
              ? matches.map((x) => (
                  <div key={x.name}>
                    <button type="button" onClick={() => use("@" + x.name + " ")}>
                      @{x.name}
                    </button>
                    <button
                      type="button"
                      aria-label="Edit"
                      title={"Edit @" + x.name}
                      onClick={() => edit(x)}
                    >
                      <Pencil aria-hidden="true" />
                    </button>
                  </div>
                ))
              : list.map((x) => (
                  <div key={x.id}>
                    <button type="button" onClick={() => use(x)}>
                      <span>{x.name}</span>
                      <small>{x.category}</small>
                    </button>
                    <button
                      type="button"
                      aria-label="Edit"
                      title={"Edit " + x.name}
                      onClick={() => change(x)}
                    >
                      <Pencil aria-hidden="true" />
                    </button>
                  </div>
                ))}
          </div>
        </div>
      )}
      {agents ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (
              validAgent(a) &&
              save({ agents: [...others, { ...a, knowledge: a.files ? a.knowledge : "" }] })
            )
              edit(fresh);
          }}
        >
          <label>
            Agent name
            <input
              value={a.name}
              required
              maxLength={32}
              placeholder="reviewer"
              pattern={"[A-Za-z0-9_\\-]+"}
              onChange={(e) => edit({ ...a, name: e.target.value })}
            />
          </label>
          <label>
            Instructions
            <textarea
              required
              maxLength={4000}
              value={a.instructions}
              placeholder="How should this agent respond?"
              onChange={(e) => edit({ ...a, instructions: e.target.value })}
            />
          </label>
          <label>
            Preferred output schema
            <input
              maxLength={1000}
              value={a.schema}
              onChange={(e) => edit({ ...a, schema: e.target.value })}
              placeholder="Summary, findings, next steps"
            />
          </label>
          <fieldset className="kw-studio-access">
            <legend>Permissions</legend>
            <div>
              {(["web", "code", "files"] as const).map((key, i) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={a[key]}
                    onChange={(e) => edit({ ...a, [key]: e.target.checked })}
                  />
                  {["Web search", "Code execution", "Read files"][i]}
                </label>
              ))}
            </div>
          </fieldset>
          <small>
            Plan limits apply. Invoking an agent sends its instructions and enabled references to
            Kova. Connected apps are off.
          </small>
          {a.files && (
            <div className="kw-studio-reference">
              <label className="kw-studio-upload">
                <Paperclip aria-hidden="true" />
                Reference file
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  onChange={(e) => void file(e.target.files?.[0])}
                />
              </label>
              <textarea
                aria-label="Reference knowledge"
                placeholder="Attach a text file or paste reference material"
                value={a.knowledge}
                maxLength={16000}
                onChange={(e) => edit({ ...a, knowledge: e.target.value })}
              />
            </div>
          )}
          <div className="kw-studio-actions">
            {others.length < desk.agents.length && (
              <button
                type="button"
                className="kw-studio-delete"
                onClick={() => {
                  if (save({ agents: others })) edit(fresh);
                }}
              >
                Delete
              </button>
            )}
            {validAgent(a) && (
              <button type="button" onClick={share}>
                Export without files
              </button>
            )}
            <button className="kw-primary" disabled={!validAgent(a)} type="submit">
              {others.length === desk.agents.length ? "Save agent" : "Update agent"}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (
              t.name.trim() &&
              t.category.trim() &&
              t.body.trim() &&
              save({
                templates: [
                  ...desk.templates.filter((x) => x.id !== t.id),
                  { ...t, id: t.id || crypto.randomUUID() },
                ],
              })
            )
              change(blank);
          }}
        >
          <div className="kw-studio-names">
            <label>
              Prompt name
              <input
                required
                maxLength={64}
                placeholder="Release notes"
                value={t.name}
                onChange={(e) => change({ ...t, name: e.target.value })}
              />
            </label>
            <label>
              Category
              <input
                required
                maxLength={48}
                placeholder="Product"
                value={t.category}
                onChange={(e) => change({ ...t, category: e.target.value })}
              />
            </label>
          </div>
          <label>
            Template
            <textarea
              required
              maxLength={8000}
              placeholder="Write a short note about {{topic}}."
              value={t.body}
              onChange={(e) => change({ ...t, body: e.target.value })}
            />
          </label>
          <div className="kw-studio-actions">
            {t.id && (
              <button
                type="button"
                className="kw-studio-delete"
                onClick={() => {
                  if (save({ templates: desk.templates.filter((x) => x.id !== t.id) }))
                    change(blank);
                }}
              >
                Delete
              </button>
            )}
            <button
              type="submit"
              disabled={!t.name.trim() || !t.category.trim() || !t.body.trim()}
              className="kw-primary"
            >
              {t.id ? "Update prompt" : "Save prompt"}
            </button>
          </div>
        </form>
      )}
    </Panel>
  );
}
