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
