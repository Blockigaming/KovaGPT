import { splitGenerativeContent } from "@/lib/generative-ui.mjs";
import type { WorkspaceResultDescriptor } from "@/components/WorkspaceResultContent";
import { extractResponseFiles } from "@/lib/response-files.mjs";
import { fileResultDescriptor } from "@/lib/response-file-result";

/** Result-pane descriptor for the last complete file in a finished reply, if any. */
export function latestFileResult(message: { id: string; content: string }, request?: string) {
  const file = extractResponseFiles(message.content, request)
    .filter(
      (candidate) =>
        candidate.complete && (candidate.content.trim() || candidate.language === "pdf"),
    )
    .at(-1);
  return file ? fileResultDescriptor(message.id, file) : null;
}

/** A reply that finished in a background tab notifies only if the user already allowed it. */
export function notifyResponseReady(messageId: string) {
  try {
    if (Notification.permission === "granted")
      new Notification("KovaGPT", { body: "Your response is ready.", tag: messageId });
  } catch {
    /* Notifications are unavailable on this device. */
  }
}

export function completedReplyResult(
  message: { id: string; content: string },
  request?: string,
): WorkspaceResultDescriptor | null {
  const file = latestFileResult(message, request);
  if (file) return file;
  const parts = splitGenerativeContent(message.content);
  const index = parts.findIndex((part) => part.kind === "widget");
  const part = parts[index];
  if (part?.kind !== "widget") return null;
  return {
    title: part.widget.title,
    initialContent: JSON.stringify(part.widget, null, 2),
    kind: "writing",
    initialMode: "edit",
    widget: part.widget,
    canvasSourceKey: `${message.id}:${index}:${part.source}`,
    chatId: null,
    messageId: null,
    projectId: null,
  };
}
