import type { Message } from "@/lib/chat-store";
export type Folder = { id: string; name: string; parent: string };
export type Tag = { name: string; color: string };
export type Template = { id: string; category: string; name: string; body: string };
export type Persona = {
  name: string;
  instructions: string;
  schema: string;
  files: boolean;
  web: boolean;
  code: boolean;
  knowledge: string;
};
export type Anchor = {
  id: string;
  message: string;
  start: number;
  text: string;
  replies: { role: "user" | "assistant"; content: string }[];
};
export type Desk = {
  folders: Folder[];
  locations: Record<string, string>;
  order: string[];
  tags: Record<string, Tag[]>;
  templates: Template[];
  agents: Persona[];
  merges: { id: string; sources: string[]; text: string }[];
  excluded: Record<string, string[]>;
  threads: Record<string, Anchor[]>;
};
export function empty(): Desk {
  return {
    merges: [],
    folders: [],
    locations: {},
    order: [],
    tags: {},
    templates: [
      {
        id: "review",
        category: "Engineering",
        name: "Review code",
        body: "Act as a {{role}} and review this {{language}} snippet for {{focus_area}}.",
      },
      {
        id: "brief",
        category: "Writing",
        name: "Write a brief",
        body: "Write a brief on {{topic}} for {{audience}}.",
      },
    ],
    agents: [],
    excluded: {},
    threads: {},
  };
}
export function filterTags(query: string) {
  const terms =
    query
      .trim()
      .toLowerCase()
      .match(/\(|\)|[^\s()]+/gu) ?? [];
  if (!terms.length) return () => true;
  if (terms.length > 160) throw Error("Shorten the filter");
  type Test = (set: Set<string>) => boolean;
  let pos = 0;
  function atom(): Test {
    const term = terms[pos++];
    if (term === "not") {
      const operand = atom();
      return (s) => !operand(s);
    }
    if (term === "(") {
      const inner = or();
      if (terms[pos++] !== ")") throw Error();
      return inner;
    }
    if (!term || !/^tag:[\p{L}\p{N}_-]+$/u.test(term)) throw Error();
    return (s) => s.has(term.slice(4));
  }
  function and(): Test {
    const parts = [atom()];
    while (terms[pos] === "and") {
      pos++;
      parts.push(atom());
    }
    return (s) => parts.every((p) => p(s));
  }
  function or(): Test {
    const parts = [and()];
    while (terms[pos] === "or") {
      pos++;
      parts.push(and());
    }
    return (s) => parts.some((p) => p(s));
  }
  const match = or();
  if (pos !== terms.length) throw Error();
  return (tags: Tag[]) => match(new Set(tags.map((t) => t.name.toLowerCase())));
}
export function moveFolder(list: Folder[], id: string, parent: string, before?: string) {
  const source = list.find((f) => f.id === id);
  if (!source || id === before) return list;
  const byId = new Map(list.map((f) => [f.id, f.parent]));
  const seen = new Set([id]);
  for (let p = parent; p; p = byId.get(p) ?? "") {
    if (seen.has(p) || !byId.has(p)) return list;
    seen.add(p);
  }
  const next = list.filter((f) => f.id !== id);
  const at = next.findIndex((f) => f.id === before);
  next.splice(at < 0 ? next.length : at, 0, { ...source, parent });
  return next;
}
export const blanks = (template: string) => [
  ...new Set(Array.from(template.matchAll(/\{\{([\w -]+)\}\}/gu), (m) => m[1])),
];
export const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{([\w -]+)\}\}/gu, (token, name) =>
    Object.hasOwn(values, name) ? values[name] : token,
  );
export function prune(messages: Message[], hidden: string[], boundary = 0) {
  const removed = new Set(hidden);
  const keep = (m: Message) => !removed.has(m.id);
  const kept = messages.filter(keep);
  return {
    kept,
    offset: messages.slice(0, boundary).filter(keep).length,
    pruned: kept.length !== messages.length,
  };
}
export const agentName = (input: string) =>
  input.match(/(?:^|\s)@([\w-]+)(?=\s|$|[,.!?])/u)?.[1]?.toLowerCase();
export function validAgent(a: Persona) {
  return (
    !!a &&
    typeof a.name === "string" &&
    /^[\w-]{1,32}$/u.test(a.name) &&
    typeof a.instructions === "string" &&
    a.instructions.trim() &&
    a.instructions.length <= 4000 &&
    typeof a.schema === "string" &&
    a.schema.length <= 1000 &&
    typeof a.knowledge === "string" &&
    a.knowledge.length <= 16000 &&
    [a.files, a.web, a.code].every((v) => typeof v === "boolean")
  );
}
