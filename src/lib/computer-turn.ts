import type { Dispatch, SetStateAction } from "react";

export type ComputerTurn = {
  id: string;
  chat: string;
  task: string;
  finish: (text: string) => void;
  bind: (node: HTMLDivElement | null) => void | (() => void);
};

export function requestsComputer(text: string) {
  return /^(?:(?:hey )?kova[, ]+)?(?:(?:can|could|would) you |please )?(?:use (?:my |this )?(?:computer|desktop|mac|pc)\b|computer use\s*[:,-]|(?:open|launch|start) (?:the )?(?:calculator|notepad|textedit|finder|file explorer|calendar|notes|preview|paint|system settings|control panel)\b|(?:click|press|type|write|create|open) .{0,150}\b(?:on my (?:computer|desktop|mac|pc)|in (?:notepad|textedit|calculator))\b)/i.test(
    text,
  );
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
