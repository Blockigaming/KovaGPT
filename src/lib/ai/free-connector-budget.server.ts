import { estimateProviderInput } from "./token-estimator.server";

type Usage = {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
};
type Message = { role: string; content: unknown };

/** Preserve the complete chat while making the missing optional access explicit. */
export function connectedToolsUnavailableMessages<T extends Message>(messages: T[]): T[] {
  const first = messages[0];
  if (first?.role !== "system" || typeof first.content !== "string")
    throw new Error("invalid_connector_fallback_context");
  return [
    {
      ...first,
      content:
        first.content +
        "\n\nCONNECTED ACCESS FOR THIS TURN: Optional connected-tool planning did not fit the generation allowance. Connected tools were not run; no new connected-tool results or external action receipts are available. Answer self-contained questions and questions supported by the conversation normally. If the request requires fresh private connected data or an external action, explain that connected access is unavailable for this turn. Never invent retrieved data or claim an action succeeded.",
    },
    ...messages.slice(1),
  ];
}

const zeroUsage = (): Usage => ({
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
});

function reportedUsage(raw: unknown): Usage | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = raw as Record<string, unknown>;
  const input = usage.prompt_tokens ?? usage.input_tokens;
  const output = usage.completion_tokens ?? usage.output_tokens;
  if (!Number.isSafeInteger(input) || Number(input) < 0) return null;
  if (!Number.isSafeInteger(output) || Number(output) < 0) return null;
  const inputDetails = (usage.input_tokens_details ?? usage.prompt_tokens_details) as
    Record<string, unknown> | undefined;
  const outputDetails = (usage.output_tokens_details ?? usage.completion_tokens_details) as
    Record<string, unknown> | undefined;
  const boundedDetail = (value: unknown, maximum: number) =>
    Number.isSafeInteger(value) && Number(value) >= 0 ? Math.min(Number(value), maximum) : 0;
  return {
    inputTokens: Number(input),
    cachedInputTokens: boundedDetail(inputDetails?.cached_tokens, Number(input)),
    outputTokens: Number(output),
    reasoningTokens: boundedDetail(outputDetails?.reasoning_tokens, Number(output)),
  };
}

/** One bounded planning call and one final call, within the existing Free allowance. */
export class FreeConnectorBudget {
  readonly planningInputTokens: number;
  readonly planningOutputTokens: number;
  readonly finalInputTokenLimit: number;
  readonly finalOutputTokens: number;
  readonly reservedTokens: number;
  private planningUsage = zeroUsage();
  private finalUsage = zeroUsage();
  private planningStarted = false;
  private finalStarted = false;
  private verifiedPlanningInputSurplus = 0;

  constructor(input: {
    planningMessages: unknown;
    finalMessages: unknown;
    tools: unknown;
    outputCeiling: number;
    tokenLimit: number;
  }) {
    const { outputCeiling, tokenLimit } = input;
    if (
      !Number.isSafeInteger(outputCeiling) ||
      outputCeiling < 1 ||
      !Number.isSafeInteger(tokenLimit) ||
      tokenLimit < 1
    )
      throw new Error("invalid_connector_budget");
    // Include schemas in planning, and reserve separate room for the arguments,
    // result envelopes and source excerpts that will be repeated in the final call.
    this.planningInputTokens =
      estimateProviderInput({ messages: input.planningMessages, tools: input.tools }).tokens + 128;
    this.planningOutputTokens = Math.min(384, outputCeiling);
    const finalBaseTokens = estimateProviderInput({ messages: input.finalMessages }).tokens + 128;
    const minimumFinalOutput = Math.min(768, outputCeiling);
    const sourceAllowance = Math.min(
      1_024,
      tokenLimit -
        this.planningInputTokens -
        this.planningOutputTokens -
        finalBaseTokens -
        minimumFinalOutput,
    );
    // Keep every instruction and argument. Only source excerpts can shrink,
    // and boundFinalMessages marks their omitted content explicitly.
    if (sourceAllowance < 256) throw new Error("connector_request_budget_exceeded");
    this.finalInputTokenLimit = finalBaseTokens + sourceAllowance;
    const remainingOutput =
      tokenLimit - this.planningInputTokens - this.planningOutputTokens - this.finalInputTokenLimit;
    this.finalOutputTokens = Math.min(outputCeiling, remainingOutput);
    if (this.finalOutputTokens < minimumFinalOutput)
      throw new Error("connector_request_budget_exceeded");
    this.reservedTokens =
      this.planningInputTokens +
      this.planningOutputTokens +
      this.finalInputTokenLimit +
      this.finalOutputTokens;
  }

  startPlanning(): void {
    if (this.planningStarted || this.finalStarted)
      throw new Error("connector_call_budget_exceeded");
    this.planningStarted = true;
    // Unknown/aborted responses retain a conservative charge. A valid usage
    // receipt replaces it, including reasoning and function-call output tokens.
    this.planningUsage = {
      ...zeroUsage(),
      inputTokens: this.planningInputTokens,
      outputTokens: this.planningOutputTokens,
    };
  }

  reportPlanning(raw: Record<string, unknown>): boolean {
    const usage = reportedUsage(raw.usage);
    if (usage) {
      this.planningUsage = usage;
      // Once the provider has measured the completed planning call, its unused
      // input reservation can cover mandatory tool envelopes in the final call.
      // This moves input tokens only; the total reservation, cost ceiling and
      // final answer floor are unchanged. Missing receipts release nothing.
      this.verifiedPlanningInputSurplus =
        usage.inputTokens <= this.planningInputTokens &&
        usage.outputTokens <= this.planningOutputTokens
          ? this.planningInputTokens - usage.inputTokens
          : 0;
    }
    return (
      this.planningUsage.inputTokens <= this.planningInputTokens &&
      this.planningUsage.outputTokens <= this.planningOutputTokens
    );
  }

  rejectPlanning(status: number): void {
    if (status >= 400 && status < 500) this.planningUsage = zeroUsage();
  }

  /** Preserve every tool-call ID; only shorten source-result text, with a visible marker. */
  boundFinalMessages<T extends Message>(messages: T[]): T[] | null {
    const result = messages.map((message) => ({ ...message }));
    const excerpts = new Map<number, { original: string; length: number }>();
    for (let index = 0; index < result.length; index++) {
      const message = result[index];
      if (message.role === "tool" && typeof message.content === "string")
        excerpts.set(index, { original: message.content, length: message.content.length });
    }
    for (let step = 0; step <= 256; step++) {
      if (estimateProviderInput({ messages: result }).tokens + 128 <= this.finalInputTokenLimit)
        return result;
      let largest = -1;
      for (const [index, excerpt] of excerpts) {
        if (excerpt.length > 0 && (largest < 0 || excerpt.length > excerpts.get(largest)!.length))
          largest = index;
      }
      if (largest < 0)
        return estimateProviderInput({ messages: result }).tokens + 128 <=
          this.finalInputTokenLimit + this.verifiedPlanningInputSurplus
          ? result
          : null;
      const excerpt = excerpts.get(largest)!;
      excerpt.length = Math.floor(excerpt.length / 2);
      const excerptText = JSON.stringify({
        source_excerpt_truncated: true,
        content: excerpt.original.slice(0, excerpt.length),
        notice: "Only this excerpt is available. Do not claim to have read the omitted source.",
      });
      // A truncation wrapper can be longer than an already tiny result. Keep
      // the complete original result in that case rather than spending more
      // tokens to discard it.
      if (excerptText.length < String(result[largest].content).length)
        result[largest].content = excerptText;
    }
    return null;
  }

  startFinal(messages: unknown): void {
    if (this.finalStarted) throw new Error("connector_call_budget_exceeded");
    const tokens = estimateProviderInput({ messages }).tokens + 128;
    if (tokens > this.finalInputTokenLimit + this.verifiedPlanningInputSurplus)
      throw new Error("connector_request_budget_exceeded");
    this.finalStarted = true;
    this.finalUsage = {
      ...zeroUsage(),
      inputTokens: tokens,
      outputTokens: this.finalOutputTokens,
    };
  }

  rejectFinal(status: number): void {
    if (status >= 400 && status < 500) this.finalUsage = zeroUsage();
  }

  reportFinal(raw: unknown): void {
    const usage = reportedUsage(raw);
    if (usage) this.finalUsage = usage;
  }

  usage(): Usage {
    return {
      inputTokens: this.planningUsage.inputTokens + this.finalUsage.inputTokens,
      cachedInputTokens: this.planningUsage.cachedInputTokens + this.finalUsage.cachedInputTokens,
      outputTokens: this.planningUsage.outputTokens + this.finalUsage.outputTokens,
      reasoningTokens: this.planningUsage.reasoningTokens + this.finalUsage.reasoningTokens,
    };
  }
}
