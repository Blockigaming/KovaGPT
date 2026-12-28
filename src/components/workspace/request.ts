import type { Conversation } from "@/lib/chat-store";
import type { Persona } from "./model";
export async function sideRequest(
  owner: string,
  active: Conversation | undefined,
  messages: { role: "user" | "assistant"; content: string }[],
  signal: AbortSignal,
  append: (text: string) => void,
  config?: { mode: string; hostedModel: string },
  agent?: Persona,
) {
  const { fetchForPrincipal, chatRequestHeaders, chatResponseError, consumeChatSse } =
    await import("@/lib/chat-summary-snapshot.mjs");
  const response = await fetchForPrincipal(owner, "/api/chat", {
    method: "POST",
    signal,
    headers: chatRequestHeaders(crypto.randomUUID(), crypto.randomUUID()),
    body: JSON.stringify({
      messages: messages.slice(-12),
      mode: active?.mode ?? "instant",
      hostedModel: active?.hostedModel,
      ...config,
      temporary: true,
      temporaryContext: "clean",
      workspace: { side: true, agent },
    }),
  });
  if (!response.ok || !response.body)
    throw await chatResponseError(response, "Could not get a response");
  let received = false;
  await consumeChatSse(response.body, {
    signal,
    onEvent(event) {
      const delta = (event.choices as { delta?: { content?: string } }[] | undefined)?.[0]?.delta;
      if (typeof delta?.content === "string" && delta.content) {
        received = true;
        append(delta.content);
      }
    },
  });
  if (!received) throw Error("No text received. Try again.");
}
