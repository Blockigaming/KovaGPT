import { useState, type ReactNode, type DragEvent } from "react";
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronDown,
  ChevronRight,
  Pencil,
  Search,
} from "lucide-react";
import { useDesk } from "./store";
import { filterTags, moveFolder, type Folder as FolderItem } from "./model";
import type { Conversation } from "@/lib/chat-store";
import { Panel } from "./Panel";
import "./organizer.css";

type Editor = { type: "chat"; id: string } | { type: "folder"; id?: string };

function trail(folders: Map<string, FolderItem>, id: string) {
  const path: FolderItem[] = [];
  const visited = new Set<string>();
  for (let node = folders.get(id); node && !visited.has(node.id); node = folders.get(node.parent)) {
    visited.add(node.id);
    path.unshift(node);
  }
  return path;
}

export function Organizer({
  owner,
  chats,
  row,
}: {
  owner: string;
  chats: Conversation[];
  row: (c: Conversation) => ReactNode;
}) {
  const [desk, save] = useDesk(owner);
  const [opened, open] = useState(false);
  const [closed, fold] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [editor, edit] = useState<Editor>();
  const [parent, setParent] = useState("");
  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState("#3975c5");
  const [drag, setDrag] = useState<Editor>();
  const folders = new Map(desk.folders.map((f) => [f.id, f]));
  const chat = editor?.type === "chat" ? chats.find((item) => item.id === editor.id) : undefined;
  const label = name.trim().replace(/^#/u, "").toLowerCase();
  const invalidTag = Boolean(name.trim() && !/^[\p{L}\p{N}_-]{1,36}$/u.test(label));
  const filter = query.trim().toLowerCase();
  let match: ReturnType<typeof filterTags> | undefined;
  let invalidFilter = false;
  if (/tag:|^not\s|^\(/u.test(filter)) {
    try {
      match = filterTags(filter);
    } catch {
      invalidFilter = true;
    }
  }
  const visible = chats.filter((item) => {
    const tag = desk.tags[item.id];
    if (match) return match(tag ? [tag] : []);
    return (
      invalidFilter ||
      item.title.toLowerCase().includes(filter) ||
      Boolean(tag && ("#" + tag.name).includes(filter))
    );
  });
  const order = new Map(desk.order.map((id, i) => [id, i]));
  visible.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  const paths = new Set<string>();
  if (filter && !invalidFilter)
    for (const c of visible) for (const f of trail(folders, desk.locations[c.id])) paths.add(f.id);

  function reveal(target: string) {
    const path = new Set(trail(folders, target).map((item) => item.id));
    fold(closed.filter((id) => !path.has(id)));
  }
  function drop(e: DragEvent, target: string, before?: string) {
    if (!drag?.id) return;
    e.preventDefault();
    e.stopPropagation();
    const id = drag.id;
    setDrag(undefined);
    if (before === id) return;
    if (drag.type === "folder") {
      const next = moveFolder(desk.folders, id, target, before);
      if (next !== desk.folders && save({ folders: next })) reveal(target);
      return;
    }
    const next = [...new Set([...desk.order, ...chats.map((c) => c.id)])].filter((v) => v !== id);
    const index = before ? next.indexOf(before) : -1;
    next.splice(index < 0 ? next.length : index, 0, id);
    if (save({ locations: { ...desk.locations, [id]: target }, order: next })) reveal(target);
  }

  function submit() {
    if (editor?.type === "folder") {
      if (!name.trim()) return;
      const id = editor.id ?? crypto.randomUUID();
      const next = editor.id
        ? (destination === folders.get(id)?.parent
            ? desk.folders
            : moveFolder(desk.folders, id, destination)
          ).map((f) => (f.id === id ? { ...f, name: name.trim() } : f))
        : [...desk.folders, { id, name: name.trim(), parent: destination }];
      if (!save({ folders: next })) return;
      setParent(id);
      setQuery("");
    } else {
      if (!chat || invalidTag) return;
      const tags = { ...desk.tags };
      if (label) tags[chat.id] = { name: label, color };
      else delete tags[chat.id];
      if (!save({ locations: { ...desk.locations, [chat.id]: destination }, tags })) return;
    }
    reveal(destination);
    edit(undefined);
  }

  function tree(parentId: string, depth = 0): ReactNode {
    return (
      <div className="kw-tree" data-indent={depth > 0 && depth < 6}>
        {desk.folders
          .filter((f) => f.parent === parentId && (!filter || invalidFilter || paths.has(f.id)))
          .map((f) => {
            const expanded = !closed.includes(f.id);
            return (
              <div key={f.id}>
                <div className="kw-directory">
                  <button
                    type="button"
                    className="kw-item"
                    draggable
                    aria-expanded={expanded}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-kova-folder", f.id);
                      setDrag({ type: "folder", id: f.id });
                    }}
                    onDragEnd={() => setDrag(undefined)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const above =
                        drag?.type === "folder" &&
                        e.clientY - e.currentTarget.getBoundingClientRect().top < 12;
                      drop(e, above ? parentId : f.id, above ? f.id : undefined);
                    }}
                    onClick={() => {
                      fold(expanded ? [...closed, f.id] : closed.filter((x) => x !== f.id));
                      setParent(expanded ? parentId : f.id);
                    }}
                  >
                    {expanded ? <ChevronDown /> : <ChevronRight />}
                    {expanded ? <FolderOpen /> : <Folder />}
                    <span>{f.name}</span>
                  </button>
                  {opened && (
                    <button
                      type="button"
                      className="kw-small-action"
                      aria-label={"Edit folder " + f.name}
                      onClick={() => {
                        setName(f.name);
                        setDestination(f.parent);
                        edit({ type: "folder", id: f.id });
                      }}
                    >
                      <Pencil />
                    </button>
                  )}
                </div>
                {expanded && tree(f.id, depth + 1)}
              </div>
            );
          })}
        {visible
          .filter(
            (c) => (folders.has(desk.locations[c.id]) ? desk.locations[c.id] : "") === parentId,
          )
          .map((c) => {
            const tag = desk.tags[c.id];
            if (!opened) return row(c);
            return (
              <button
                key={c.id}
                type="button"
                className="kw-item kw-edit-chat"
                aria-label={"Organize " + c.title}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/x-kova-chat", c.id);
                  setDrag({ type: "chat", id: c.id });
                }}
                onDragEnd={() => setDrag(undefined)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => drop(e, parentId, drag?.type === "chat" ? c.id : undefined)}
                onClick={() => {
                  setDestination(parentId);
                  setName(tag?.name ?? "");
                  setColor(tag?.color ?? "#3975c5");
                  edit({ type: "chat", id: c.id });
                }}
              >
                <span>
                  <span>{c.title}</span>
                  {tag && (
                    <span className="kw-single-tag">
                      <i style={{ backgroundColor: tag.color }} />#{tag.name}
                    </span>
                  )}
                </span>
                <Pencil />
              </button>
            );
          })}
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        className="kw-organize"
        aria-label={opened ? "Done organizing chats" : "Organize chats"}
        aria-expanded={opened}
        onClick={() => {
          open(!opened);
          setQuery("");
          setParent("");
        }}
      >
        {opened ? "Done" : "Organize"}
      </button>
      <div className="kw-organizer">
        {opened && (
          <div className="kw-filter">
            <label>
              <Search />
              <input
                type="search"
                aria-label="Filter tags"
                placeholder="Search chats or tags"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  fold([]);
                }}
              />
            </label>
            <button
              type="button"
              className="kw-small-action"
              aria-label="New folder"
              title="New folder"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => drop(e, "")}
              onClick={() => {
                setName("");
                setDestination(folders.has(parent) ? parent : "");
                edit({ type: "folder" });
              }}
            >
              <FolderPlus />
            </button>
          </div>
        )}
        {invalidFilter && <small role="status">Use tag:name with AND, OR or NOT.</small>}
        {filter && !invalidFilter && !visible.length && (
          <small role="status">No matching chats</small>
        )}
        {tree("")}
      </div>
      {editor && (editor.type === "folder" || chat) && (
        <Panel
          title={chat ? "Organize chat" : editor.id ? "Edit folder" : "New folder"}
          close={() => edit(undefined)}
          styleName="kw-edit-organization"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {chat ? (
              <div className="kw-chat-name">{chat.title}</div>
            ) : (
              <label>
                Folder name
                <input
                  autoFocus
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <label>
              {chat ? "Destination folder" : "Parent folder"}
              <select
                aria-label={chat ? "Destination folder" : "Parent folder"}
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              >
                <option value="">Recent chats</option>
                {desk.folders.map((f) => {
                  const path = trail(folders, f.id);
                  return editor.type === "folder" && path.some((t) => t.id === editor.id) ? null : (
                    <option key={f.id} value={f.id}>
                      {path.map((t) => t.name).join(" / ")}
                    </option>
                  );
                })}
              </select>
            </label>
            {chat && (
              <div>
                <label htmlFor="kw-label-name">Tag name</label>
                <div className="kw-label-form">
                  <input
                    id="kw-label-name"
                    type="search"
                    maxLength={37}
                    value={name}
                    placeholder="Optional"
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={invalidTag}
                  />
                  <input
                    type="color"
                    value={color}
                    aria-label="Label color"
                    onChange={(e) => setColor(e.target.value)}
                  />
                </div>
                {invalidTag && (
                  <small role="status">Use up to 36 letters, digits, hyphens or underscores.</small>
                )}
              </div>
            )}
            <div className="kw-save-row">
              <button type="button" onClick={() => edit(undefined)}>
                Cancel
              </button>
              <button
                type="submit"
                className="kw-primary"
                disabled={chat ? invalidTag : !name.trim()}
              >
                {editor.id ? "Save changes" : "Create folder"}
              </button>
            </div>
          </form>
        </Panel>
      )}
    </>
  );
}
