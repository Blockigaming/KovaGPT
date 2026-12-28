import { useState, type ReactNode, type DragEvent } from "react";
import { Folder, FolderOpen, FolderPlus, ChevronDown, ChevronRight } from "lucide-react";
import { useDesk } from "./store";
import { filterTags, moveFolder } from "./model";
import type { Conversation } from "@/lib/chat-store";
import "./workspace.css";
export function Organizer({
  owner,
  chats,
  row,
}: {
  owner: string;
  chats: Conversation[];
  row: (c: Conversation) => ReactNode;
}) {
  const [d, save] = useDesk(owner);
  const [opened, open] = useState(false),
    [closed, fold] = useState<string[]>([]),
    [selected, select] = useState<string[]>([]),
    [folder, setFolder] = useState(""),
    [name, setName] = useState(""),
    [tag, setTag] = useState(""),
    [color, setColor] = useState("#3575c6"),
    [query, setQuery] = useState("");
  const [drag, setDrag] = useState<{ folder?: string; chats?: string[] }>({});
  let match: ReturnType<typeof filterTags> | undefined;
  try {
    match = filterTags(query);
  } catch {
    /* While editing, keep all rows reachable. */
  }
  const visible = chats.filter((c) => match?.(d.tags[c.id] ?? []) ?? true);
  const order = new Map(d.order.map((id, i) => [id, i]));
  visible.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  function move(ids: string[], target: string, before?: string) {
    if (before && ids.includes(before)) return;
    const locations = { ...d.locations };
    for (const id of ids) locations[id] = target;
    const next = [...new Set([...d.order, ...chats.map((c) => c.id)])].filter(
      (id) => !ids.includes(id),
    );
    const index = before ? next.indexOf(before) : -1;
    next.splice(index < 0 ? next.length : index, 0, ...ids);
    if (save({ locations, order: next })) {
      select([]);
      fold(closed.filter((id) => id !== target));
    }
  }
  function drop(e: DragEvent, parent: string, before?: string) {
    e.preventDefault();
    e.stopPropagation();
    if (drag.folder) save({ folders: moveFolder(d.folders, drag.folder, parent, before) });
    if (drag.chats) move(drag.chats, parent, before);
    setDrag({});
  }
  const label = tag.trim().replace(/^#/u, "").toLowerCase();
  const valid = /^[\p{L}\p{N}_-]{1,36}$/u.test(label);
  function labelChats(remove = false) {
    const tags = { ...d.tags };
    for (const id of selected) {
      tags[id] = (tags[id] ?? []).filter((t) => t.name !== label);
      if (!remove) tags[id].push({ name: label, color });
    }
    if (save({ tags })) setTag("");
  }
  function tree(parent: string, depth: number): ReactNode {
    return (
      <div className="kw-level" style={{ paddingLeft: depth && depth < 7 ? 10 : 0 }}>
        {d.folders
          .filter((f) => f.parent === parent)
          .map((f) => {
            const expanded = !closed.includes(f.id);
            return (
              <div key={f.id}>
                <button
                  type="button"
                  className="kw-folder"
                  draggable
                  aria-expanded={expanded}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", f.name);
                    setDrag({ folder: f.id });
                  }}
                  onDragEnd={() => setDrag({})}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const above =
                      drag.folder && e.clientY - e.currentTarget.getBoundingClientRect().top < 12;
                    drop(e, above ? parent : f.id, above ? f.id : undefined);
                  }}
                  onClick={() => {
                    fold(expanded ? [...closed, f.id] : closed.filter((x) => x !== f.id));
                    setFolder(f.id);
                  }}
                >
                  {expanded ? <ChevronDown /> : <ChevronRight />}
                  {expanded ? <FolderOpen /> : <Folder />}
                  <span>{f.name}</span>
                </button>
                {expanded && tree(f.id, depth + 1)}
              </div>
            );
          })}
        {visible
          .filter((c) => (d.locations[c.id] || "") === parent)
          .map((c) => (
            <div
              key={c.id}
              className="kw-record"
              draggable={opened}
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", c.title);
                setDrag({ chats: selected.includes(c.id) ? selected : [c.id] });
              }}
              onDragEnd={() => setDrag({})}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => drop(e, parent, c.id)}
            >
              {opened && (
                <input
                  type="checkbox"
                  aria-label={"Select " + c.title}
                  checked={selected.includes(c.id)}
                  onChange={(e) =>
                    select(
                      e.target.checked ? [...selected, c.id] : selected.filter((x) => x !== c.id),
                    )
                  }
                />
              )}
              <div>
                {row(c)}
                {d.tags[c.id]?.map((t) => (
                  <button
                    type="button"
                    key={t.name}
                    className="kw-tag"
                    onClick={() => {
                      open(true);
                      setQuery("tag:" + t.name);
                    }}
                  >
                    <i style={{ background: t.color }} />#{t.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
      </div>
    );
  }
  return (
    <div className="kw-organizer">
      <button
        type="button"
        className="kw-folder"
        aria-expanded={opened}
        onClick={() => {
          open(!opened);
          setQuery("");
          select([]);
        }}
      >
        <FolderPlus />
        Organize chats{opened ? <ChevronDown /> : <ChevronRight />}
      </button>
      {opened && (
        <div className="kw kw-tools">
          <input
            aria-label="Filter tags"
            placeholder="tag:python AND NOT tag:draft"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!match && <small role="status">Use tag:name with AND, OR or NOT.</small>}
          <select
            aria-label="Destination folder"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, folder)}
          >
            <option value="">All chats · root</option>
            {d.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <div>
            <input
              placeholder="New folder"
              maxLength={60}
              aria-label="New folder"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button
              type="button"
              disabled={!name.trim()}
              onClick={() => {
                const id = crypto.randomUUID();
                if (save({ folders: [...d.folders, { id, name: name.trim(), parent: folder }] })) {
                  setName("");
                  fold(closed.filter((i) => i !== folder));
                  setFolder(id);
                }
              }}
            >
              Add
            </button>
          </div>
          {selected.length > 0 && (
            <>
              <div>
                <button type="button" onClick={() => move(selected, folder)}>
                  Move {selected.length} here
                </button>
                <button type="button" onClick={() => select([])}>
                  Clear
                </button>
              </div>
              <div>
                <input
                  aria-label="Tag name"
                  placeholder="#label"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                />
                <input
                  aria-label="Label color"
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
              </div>
              <div>
                <button type="button" disabled={!valid} onClick={() => labelChats()}>
                  Apply tag
                </button>
                <button type="button" disabled={!valid} onClick={() => labelChats(true)}>
                  Remove
                </button>
              </div>
            </>
          )}
          <small>Saved on this device</small>
        </div>
      )}
      {tree("", 0)}
    </div>
  );
}
