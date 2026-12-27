/** Explicit paid acceptance check for the exact application transport. No key output or files. */
import { execFileSync } from "node:child_process";
import { requestHostedEffort } from "../src/lib/ai/hosted-effort.server.mjs";
import {
  requestKovaHostedChat,
  HOSTED_MODEL_MAP,
} from "../src/lib/ai/kova-hosted-inference.server.mjs";
import { CONSUMER_EFFORTS, hostedEffortProfile } from "../src/lib/consumer-effort-policy.mjs";
import { KOVA_ASSISTANT_IDENTITY } from "../src/lib/ai/kova-identity-policy.mjs";

const flags = new Set(process.argv.slice(2));
for (const flag of flags) {
  if (!["--execute", "--azure-existing-key", "--modes-only"].includes(flag))
    throw new Error("unknown_verification_option");
}
const modesOnly = flags.has("--modes-only");
const models = Object.entries(HOSTED_MODEL_MAP);
const generations = models.length * CONSUMER_EFFORTS.length;
const reviewsExpected = models.reduce(
  (total, [model]) =>
    total + CONSUMER_EFFORTS.reduce((n, { id }) => n + hostedEffortProfile(model, id).reviews, 0),
  0,
);
const modeRequests = generations + reviewsExpected;
const toolRequests = modesOnly ? 0 : 2 * models.length;
const expectedRequests = modeRequests + toolRequests;
if (!flags.has("--execute")) {
  console.log(
    `Dry run: ${generations} mode generations (${modeRequests} provider requests including ${reviewsExpected} reviews), plus ${toolRequests} tool-roundtrip requests. Total: ${expectedRequests} provider requests. Use --execute with OPENAI_API_KEY, or add --azure-existing-key to reuse the production app secret in memory. --modes-only excludes tool round trips. This does not deploy or change key limits.`,
  );
  process.exit(0);
}

// Do not silently expand a paid run if the product catalog changes.
if (models.length !== 8 || generations !== 48 || modeRequests !== 128)
  throw new Error("unexpected_verification_budget");

function azureToken() {
  try {
    return execFileSync(
      "az",
      [
        "containerapp",
        "secret",
        "show",
        "-g",
        "rg-kovagpt-prod",
        "-n",
        "kovagpt-prod-web",
        "--secret-name",
        "openai-api-key",
        "--query",
        "value",
        "--only-show-errors",
        "-o",
        "tsv",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
  } catch {
    // CLI exceptions may contain subprocess output.
    throw new Error("azure_key_unavailable");
  }
}
const token = flags.has("--azure-existing-key") ? azureToken() : process.env.OPENAI_API_KEY;
if (typeof token !== "string" || token.trim().length < 16)
  throw new Error("openai_key_unavailable");

// Check the wire payload independently of the application's effort resolver.
const nativeEfforts = {
  instant: "low",
  thinking: "medium",
  high: "high",
  extra_high: "xhigh",
  max: "max",
  ultra: "max",
};
let providerRequests = 0;
let reviewRequests = 0;
let toolCalls = 0;
let failures = 0;

function instrument(foundation, profile) {
  const tools = !profile;
  const effort = tools ? "low" : nativeEfforts[profile.id];
  const limit = tools ? 2 : profile.reviews + 1;
  let calls = 0;
  return {
    effort,
    get calls() {
      return calls;
    },
    async fetchImpl(url, init) {
      if (providerRequests >= expectedRequests || calls >= limit)
        throw new Error("verification_request_limit");
      const body = JSON.parse(init.body);
      const review = !tools && calls < profile.reviews;
      if (
        url !== "https://api.openai.com/v1/responses" ||
        init.method !== "POST" ||
        init.redirect !== "error" ||
        !effort ||
        body.model !== foundation ||
        body.stream !== (!tools && !review) ||
        body.reasoning?.effort !== (review ? "low" : effort) ||
        body.max_output_tokens !==
          (tools ? 2048 : review ? profile.reviewTokens : profile.outputTokens) ||
        Boolean(body.tools) !== tools ||
        (tools &&
          (calls === 0 ? body.tool_choice?.name !== "calculate" : body.tool_choice !== "none"))
      )
        throw new Error("verification_payload_mismatch");
      // Count at the network boundary, synchronously before parallel Ultra dispatch.
      calls++;
      providerRequests++;
      if (review) reviewRequests++;
      if (tools) toolCalls++;
      return fetch(url, init);
    },
  };
}

// Do not log provider output, request headers, raw exception text or CLI output.
const publicErrors = new Set([
  "verification_request_limit",
  "verification_payload_mismatch",
  "acceptance_assertion_failed",
  "hosted_review_response_invalid",
  "hosted_review_usage_invalid",
  "kova_hosted_inference_unavailable",
  "kova_hosted_response_invalid",
  "tool_plan_invalid",
  "tool_result_invalid",
]);
function failureCode(error) {
  if (error?.name === "TimeoutError") return "timeout";
  if (error?.status === 429) return "rate_limited";
  return publicErrors.has(error?.message) ? error.message : "verification_failed";
}

for (const [model, foundation] of models) {
  for (const mode of CONSUMER_EFFORTS) {
    const profile = hostedEffortProfile(model, mode.id);
    const meter = instrument(foundation, profile);
    const reviews = [];
    const metadata = { model, foundation, mode: mode.label, effort: meter.effort };
    let checks;
    try {
      const response = await requestHostedEffort({
        request: {
          model,
          stream: true,
          max_completion_tokens: profile.outputTokens,
          messages: [
            {
              role: "user",
              content:
                "State your Kova product name and calculate 19 times 23. One short sentence.",
            },
          ],
        },
        mode: mode.id,
        token,
        fetchImpl: meter.fetchImpl,
        onUsage: (u) => reviews.push(u),
      });
      const stream = await response.text();
      let text = "",
        usage;
      for (const frame of stream.split("\n\n")) {
        const data = frame
          .split("\n")
          .find((line) => line.startsWith("data:"))
          ?.slice(5)
          .trim();
        if (!data || data === "[DONE]") continue;
        const event = JSON.parse(data);
        text += event.choices?.[0]?.delta?.content ?? "";
        if (event.usage) usage = event.usage;
      }
      checks = {
        completed: stream.includes("[DONE]"),
        identity: text.includes(KOVA_ASSISTANT_IDENTITY[model]),
        arithmetic: /\b437\b/.test(text),
        usage:
          Number.isSafeInteger(usage?.prompt_tokens) &&
          Number.isSafeInteger(usage?.completion_tokens),
        reviews: reviews.length === profile.reviews,
        calls: meter.calls === profile.reviews + 1,
      };
      if (!Object.values(checks).every(Boolean)) throw new Error("acceptance_assertion_failed");
      console.log(
        JSON.stringify({
          ...metadata,
          status: "PASS",
          calls: meter.calls,
          reviewReceipts: reviews.length,
          usage: { prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens },
        }),
      );
    } catch (error) {
      failures++;
      console.log(
        JSON.stringify({
          ...metadata,
          status: "FAIL",
          calls: meter.calls,
          reviewReceipts: reviews.length,
          checks,
          error: failureCode(error),
        }),
      );
    }
  }
  if (modesOnly) continue;
  const meter = instrument(foundation);
  try {
    const tools = [
      {
        type: "function",
        function: {
          name: "calculate",
          description: "Multiply two integers",
          parameters: {
            type: "object",
            properties: { a: { type: "integer" }, b: { type: "integer" } },
            required: ["a", "b"],
            additionalProperties: false,
          },
          strict: true,
        },
      },
    ];
    const messages = [
      { role: "user", content: "Use calculate to multiply 19 by 23, then report the result." },
    ];
    const planned = await (
      await requestKovaHostedChat({
        request: {
          model,
          messages,
          tools,
          tool_choice: { type: "function", function: { name: "calculate" } },
          max_completion_tokens: 2048,
        },
        token,
        effort: "low",
        fetchImpl: meter.fetchImpl,
      })
    ).json();
    const assistant = planned.choices?.[0]?.message;
    const call = assistant?.tool_calls?.[0];
    const args = JSON.parse(call?.function?.arguments ?? "null");
    if (call?.function?.name !== "calculate" || args?.a !== 19 || args?.b !== 23)
      throw new Error("tool_plan_invalid");
    messages.push(assistant, {
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ result: args.a * args.b }),
    });
    const final = await (
      await requestKovaHostedChat({
        request: { model, messages, tools, tool_choice: "none", max_completion_tokens: 2048 },
        token,
        effort: "low",
        fetchImpl: meter.fetchImpl,
      })
    ).json();
    if (
      !/\b437\b/.test(final.choices?.[0]?.message?.content ?? "") ||
      !planned.usage ||
      !final.usage ||
      meter.calls !== 2
    )
      throw new Error("tool_result_invalid");
    console.log(
      JSON.stringify({
        model,
        foundation,
        check: "tool-roundtrip",
        status: "PASS",
        calls: meter.calls,
      }),
    );
  } catch (error) {
    failures++;
    console.log(
      JSON.stringify({
        model,
        foundation,
        check: "tool-roundtrip",
        status: "FAIL",
        calls: meter.calls,
        error: failureCode(error),
      }),
    );
  }
}
const countsMatch =
  providerRequests === expectedRequests &&
  reviewRequests === reviewsExpected &&
  toolCalls === toolRequests;
const passed = failures === 0 && countsMatch;
console.log(
  JSON.stringify({
    check: "summary",
    modesOnly,
    generations,
    expectedRequests,
    providerRequests,
    reviewRequests,
    toolCalls,
    failures,
    countsMatch,
    status: passed ? "PASS" : "FAIL",
  }),
);
process.exitCode = passed ? 0 : 1;
