import type { Dispatch, SetStateAction } from "react";

export type ComputerTurn = {
  id: string;
  chat: string;
  task: string;
  finish: (text: string) => void;
  bind: (node: HTMLDivElement | null) => void | (() => void);
};

export function requestsComputer(text: string) {
  const request = text
    .trim()
    .replace(/^(?:(?:hey )?kova[, ]+)?(?:(?:can|could|would) you |please )?/i, "");
  const command = request.replace(
    /^(?:use (?:my |this )?(?:computer|desktop|mac|pc) to |computer use\s*[:,-] *)/i,
    "",
  );
  const launch =
    /^(open|launch|start) ((?:the )?app )?(.+?)( on my (?:computer|desktop|mac|pc))?(?: for me)?[.!?]?$/iu.exec(
      command,
    );
  if (!launch) {
    return /^(?:use (?:my |this )?(?:computer|desktop|mac|pc)\b|computer use\s*[:,-]|(?:click|press|type|write|create) .{0,150}\b(?:on my (?:computer|desktop|mac|pc)|in (?:notepad|textedit|calculator))\b)/i.test(
      request,
    );
  }

  // Keep ordinary chat, links and command lines out of the desktop flow. No
  // inventory is consulted here. Only the main process can resolve a match.
  const [, verb, app, target, machine] = launch;
  if (/[\p{C}\\/:;|<>$=]|\.\w+\b|--|&&| -[\p{L}\p{N}]/iu.test(target)) return false;
  if (
    /^(?:the )?(?:calculator|notepad|textedit|finder|file explorer|calendar|notes|preview|paint|system settings|control panel)(?:$|,? (?:and|then|please)\b)/i.test(
      target,
    ) ||
    / in (?:notepad|textedit|calculator)\b/i.test(target)
  )
    return true;
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .+&'’()_-]{0,95}$/u.test(target)) return false;
  // An explicit desktop target works even with lower-case or localized names.
  if (app || machine || command !== request) return true;
  if (
    /^(?:a|an|the|my|your|our|this|that|new|up|with|to|by|from|in|on|at|it|chat|conversation|project|file|document|folder|link|site|website|tab|window|settings|source|today|over|again|now|here|there|some|more|next|last|previous|campaign|business|research|work|lesson|timer|task|brainstorm|draft|chapter|part|step|section|page|question|prompt|example|code|email|message|homework)\b/i.test(
      target,
    ) ||
    /\b(?:please|then|and|or|instead)\b/iu.test(target)
  )
    return false;

  // “Start summarizing this” and “Open recent files” are not app names.
  // Ambiguous lower-case phrases can be requested as “Open app …”.
  const words = target.split(" ");
  if (words.length === 1 && verb.toLowerCase() !== "start" && !/ing$/u.test(target)) return true;
  return words.every((word) => /[\p{Lu}\p{Lt}\p{Lo}\p{N}]/u.test(word) || word === "&");
}

// Loaded only for eligible desktop turns. Never retain the previous response
// listener across chat changes, or resolve a stopped task a second time.
export function beginComputerTurn(
  id: string,
  chat: string,
  task: string,
  signal: AbortSignal,
  setTurn: Dispatch<SetStateAction<ComputerTurn | null>>,
) {
  signal.throwIfAborted();
  return new Promise<string>((resolve) => {
    let done = false;
    const abort = () => finish("Computer Use stopped.");
    const finish = (text: string) => {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", abort);
      setTurn((turn) => (turn?.id === id ? null : turn));
      resolve(text);
    };
    signal.addEventListener("abort", abort, { once: true });
    setTurn({
      id,
      chat,
      task,
      finish,
      bind(node) {
        if (!node) return;
        const receive = (event: Event) => {
          const value = (event as CustomEvent).detail;
          if (typeof value === "string" && value.length <= 24000) finish(value);
        };
        node.addEventListener("kova-computer-result", receive);
        return () => node.removeEventListener("kova-computer-result", receive);
      },
    });
  });
}
