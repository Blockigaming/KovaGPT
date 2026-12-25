import type { ComposerToolId, PendingAttachment } from "@/components/ChatInput";
import type { ModeId } from "@/lib/modes";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";

export type NextPromptScope = {
  principal: string;
  conversationId: string | null;
  temporary: boolean;
  temporaryContext: string;
  /** Monotonic mounted-workspace boundary, including A → B → A transitions. */
  lifetime?: number;
};
export type NextPrompt = {
  id: string;
  scope: NextPromptScope;
  waitingFor: string;
  text: string;
  attachments: PendingAttachment[];
  tool: ComposerToolId | null;
  mode: ModeId;
  hostedModel?: ConsumerModelId;
  status: "queued" | "ready" | "held";
  reason?: string;
};
export function sameNextPromptContext(a: NextPromptScope, b: NextPromptScope) {
  return (
    a.principal === b.principal &&
    a.conversationId === b.conversationId &&
    a.temporary === b.temporary &&
    a.temporaryContext === b.temporaryContext
  );
}
export function sameNextPromptScope(a: NextPromptScope, b: NextPromptScope) {
  return sameNextPromptContext(a, b) && (a.lifetime ?? 0) === (b.lifetime ?? 0);
}
export function advanceNextPromptScope(
  previous: NextPromptScope,
  next: NextPromptScope,
): NextPromptScope {
  return sameNextPromptContext(previous, next)
    ? previous
    : { ...next, lifetime: (previous.lifetime ?? 0) + 1 };
}
export function snapshotNextPrompt(input: Omit<NextPrompt, "status">): NextPrompt {
  return {
    ...input,
    scope: { ...input.scope },
    attachments: input.attachments.map((file) => ({
      ...file,
      ...(file.pasteOrigin ? { pasteOrigin: { ...file.pasteOrigin } } : {}),
    })),
    status: "queued",
  };
}
export function holdNextPrompt(next: NextPrompt | null, reason: string): NextPrompt | null {
  return next && next.status !== "held" ? { ...next, status: "held", reason } : next;
}
export function settleNextPrompt(
  next: NextPrompt | null,
  waitingFor: string,
  success: boolean,
): NextPrompt | null {
  if (!next || next.waitingFor !== waitingFor || next.status !== "queued") return next;
  return success
    ? { ...next, status: "ready" }
    : holdNextPrompt(
        next,
        "The response did not finish successfully. This message has not been sent.",
      );
}
export function matchesNextPromptDraft(
  next: NextPrompt,
  draft: { text: string; attachments: PendingAttachment[]; tool: ComposerToolId | null },
) {
  return (
    next.text === draft.text &&
    next.tool === draft.tool &&
    JSON.stringify(next.attachments) === JSON.stringify(draft.attachments)
  );
}

/** Exclude the interrupted turn from the replacement request's context. */
export function replacementHistory<T extends { id: string }>(
  messages: T[] | undefined,
  next: NextPrompt | null,
  expected: NextPrompt,
  scope: NextPromptScope,
  target: { assistantMessageId: string; userMessageId: string },
) {
  if (
    !messages ||
    next !== expected ||
    next.status !== "queued" ||
    next.waitingFor !== target.assistantMessageId ||
    !sameNextPromptScope(next.scope, scope)
  )
    return null;
  return messages.filter(
    (message) => message.id !== target.userMessageId && message.id !== target.assistantMessageId,
  );
}

export function keptQuotaDraftLimitMessage(drafts: NextPrompt[], scope: NextPromptScope) {
  if (drafts.filter((draft) => sameNextPromptScope(draft.scope, scope)).length < 3) return null;
  return "Three messages are kept after usage limits. Restore or discard a kept version before sending another message.";
}
