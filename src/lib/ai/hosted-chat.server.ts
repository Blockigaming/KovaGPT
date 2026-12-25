import { runtimeEnv } from "@/lib/runtime-env.server";
import { consumeOpenAiApplicationAdmission } from "./openai-admission-runtime.server";
import { openAiServices } from "./openai-service-runtime.server";
import { OpenAiServiceError } from "./openai-services.server.mjs";
import { hostedChatResult } from "./hosted-chat-result.mjs";

export async function hostedChatCompletion(
  body: Record<string, unknown>,
  tool: "data_analysis" | "file_analysis",
  question: string,
  ownerId: string,
  signal: AbortSignal,
  onProviderDispatch?: () => void,
) {
  if (
    runtimeEnv("KOVA_OPENAI_SERVICES_ENABLED") !== "true" ||
    !ownerId ||
    ["KOVA_REQUEST_CAPTURE_ENABLED", "KOVA_GENERATION_ACCEPTANCE_ENABLED"].some((name) => {
      const value = runtimeEnv(name);
      return Boolean(value && value !== "false");
    })
  )
    throw new OpenAiServiceError("hosted_tools_unavailable", 503);
  const messages = body.messages as { role: string; content: unknown }[];
  const transcript = JSON.stringify(messages.filter((message) => message.role !== "system"));
  if (transcript.length > 64000) throw new OpenAiServiceError("analysis_context_too_large", 413);
  // Match file-search validation before consuming admission or marking dispatch.
  if (
    tool === "file_analysis" &&
    (typeof question !== "string" || !question.trim() || question.length > 16000)
  )
    throw new OpenAiServiceError("invalid_service_input", 400);
  for (const admission of [
    {
      identity: "openai_hosted_chat_global",
      action: "openai_hosted_chat_global_daily",
      limit: 20,
      windowSeconds: 86400,
    },
    {
      identity: `user:${ownerId}`,
      action: "openai_hosted_chat_user_daily",
      limit: 5,
      windowSeconds: 86400,
    },
  ]) {
    const budget = await consumeOpenAiApplicationAdmission(admission);
    if (budget.allowed) continue;
    if (budget.status === "limited")
      throw new OpenAiServiceError(tool === "data_analysis" ? "analysis_limit" : "tool_limit", 429);
    throw new OpenAiServiceError("hosted_tool_budget_unavailable", 503);
  }
  const provider = openAiServices(String(body.model), {
    maxOutputTokens: Number(body.max_completion_tokens),
    instructions: messages
      .filter((message) => message.role === "system" && typeof message.content === "string")
      .map((message) => message.content)
      .join("\n\n"),
  });
  const options = { signal };
  signal.throwIfAborted();
  // Mark the fee only after local admission and configuration pass. A provider
  // failure after dispatch may have incurred resource or tool charges.
  onProviderDispatch?.();
  if (tool === "data_analysis") {
    try {
      return hostedChatResult(await provider.analyze(transcript, options));
    } catch (error) {
      if (signal.aborted) throw error;
      throw new OpenAiServiceError("analysis_failed", 502);
    }
  }
  return hostedChatResult(
    await provider.searchFiles(
      question,
      [
        { name: "Current chat context part 1", text: transcript.slice(0, 32000) },
        ...(transcript.length > 32000
          ? [{ name: "Current chat context part 2", text: transcript.slice(32000) }]
          : []),
      ],
      options,
    ),
  );
}
