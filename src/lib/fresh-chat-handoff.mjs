import { safeBrowserStorage, writePrincipalHandoff } from "./principal-browser-storage.mjs";

export const FRESH_CHAT_HANDOFF_KEY = "kova-fresh-chat-context";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const plain = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
const string = (value, maximum) => typeof value === "string" && value.length <= maximum;

/** Only references and explicitly selected local text cross a fresh-chat navigation. */
export function parseFreshChatContext(value, userKey) {
  if ((userKey !== null && (typeof userKey !== "string" || !userKey)) || !plain(value)) return null;
  if (value.prompt !== undefined && !string(value.prompt, 24_000)) return null;
  const prompt = value.prompt === undefined ? {} : { prompt: value.prompt };
  if (value.kind === "library") {
    const item = value.item;
    if (
      !userKey ||
      !plain(item) ||
      typeof item.id !== "string" ||
      typeof item.content_generation !== "string" ||
      !UUID.test(item.id) ||
      !UUID.test(item.content_generation)
    )
      return null;
    return {
      kind: "library",
      item: {
        id: item.id.toLowerCase(),
        content_generation: item.content_generation.toLowerCase(),
      },
      ...prompt,
    };
  }
  if (value.kind === "project") {
    const project = value.project;
    if (
      !userKey ||
      !plain(project) ||
      typeof project.id !== "string" ||
      !UUID.test(project.id) ||
      !string(project.name, 200) ||
      !project.name.trim()
    )
      return null;
    return {
      kind: "project",
      project: { id: project.id.toLowerCase(), name: project.name },
      ...prompt,
    };
  }
  if (value.kind === "guest_library") {
    const item = value.item;
    if (
      userKey !== null ||
      !plain(item) ||
      typeof item.id !== "string" ||
      !item.id.startsWith("guest-") ||
      !UUID.test(item.id.slice(6))
    )
      return null;
    return { kind: "guest_library", item: { id: item.id }, ...prompt };
  }
  if (value.kind === "text") {
    const item = value.item;
    if (
      !plain(item) ||
      !string(item.name, 500) ||
      !item.name.trim() ||
      !string(item.text, 100_000) ||
      (item.mimeType !== undefined && !string(item.mimeType, 200))
    )
      return null;
    return {
      kind: "text",
      item: {
        name: item.name,
        text: item.text,
        ...(item.mimeType ? { mimeType: item.mimeType } : {}),
      },
      ...prompt,
    };
  }
  return null;
}

export function stageFreshChatContext(
  userKey,
  value,
  storage = safeBrowserStorage("sessionStorage"),
) {
  const payload = parseFreshChatContext(value, userKey);
  return Boolean(
    payload && writePrincipalHandoff(storage, FRESH_CHAT_HANDOFF_KEY, userKey, payload).ok,
  );
}
