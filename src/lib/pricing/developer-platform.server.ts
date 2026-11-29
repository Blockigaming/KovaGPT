import {
  developerHttpError,
  developerRateError,
  developerRetryHeaders,
} from "./developer-http-errors.mjs";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readAccountIdentity } from "@/lib/account-identity.server.mjs";
import { createClient } from "@supabase/supabase-js";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { consumeApplicationRateLimit } from "@/lib/distributed-rate-limit.server";
import { consumeOpenAiApplicationAdmission } from "@/lib/ai/openai-admission-runtime.server";
import { readBoundedJsonObject } from "@/lib/bounded-json.server.mjs";
import { isCrossSiteMutation } from "@/lib/auth-security.mjs";
import { assertLockdownAllows } from "@/lib/lockdown-policy.mjs";
import { requireVerifiedUser } from "@/lib/api-auth.server";
import { resolveAnonymousClientKey } from "@/lib/chat-ingress.server.mjs";
import {
  developerResponses,
  developerAnalysis,
  developerComputerUse,
  developerModerations,
  developerTranscriptions,
  developerDecisions,
  embeddings,
  imageGenerations,
  imageEdits,
  getAiProviderConfig,
  providerModelId,
  type ProviderCapability,
} from "@/lib/ai/provider.server";
import { meterProviderRequest, withDeveloperBilling } from "./developer-billing.server";
import { prepareDeveloperQuote } from "./developer-metering.mjs";
import { pricingRegistryIds } from "./pricing-administration.mjs";
import { fundingAdjustedVersion } from "./developer-funding-allowance.mjs";
import { developerRequestTrace } from "./developer-request-trace.mjs";
import {
  summarizeDeveloperUsage,
  developerUsageDimensions,
  developerUsageDimension,
  assertDeveloperUsageScope,
  publicDeveloperUsageFields,
} from "./developer-usage-summary.mjs";
import { developerFileReferences } from "./developer-file-policy.mjs";
import { developerImageEditBytes } from "./developer-image-edit-policy.mjs";
import {
  SPEECH_MODEL,
  bindDeveloperSpeechVoice,
  runDeveloperSpeech,
} from "./developer-speech-policy.mjs";
import { REALTIME_MODEL, runDeveloperRealtime } from "./developer-realtime-policy.mjs";
import { developerBrowserChannel } from "./developer-browser-interactive.mjs";
import { TRANSLATION_MODEL, runDeveloperTranslation } from "./developer-translation-policy.mjs";
import { TRANSCRIPTION_BODY_LIMIT } from "./developer-transcription-policy.mjs";
import { normalizeDeveloperOperation } from "./developer-api-aliases.mjs";
import { developerChatCompletion } from "./developer-chat-compat.mjs";
import { readDeveloperDecisionResponse } from "./developer-decisions-policy.mjs";
import { readDeveloperAnalysisResponse } from "./developer-analysis-policy.mjs";
import { prepareDeveloperAnalysisCleanup } from "./developer-analysis-cleanup.server";
import { readDeveloperComputerResponse } from "./developer-computer-policy.mjs";
import {
  BROWSER_MODEL,
  developerBrowserReceipt,
  developerBrowserTargets,
} from "./developer-browser-policy.mjs";
import {
  assertDeveloperBrowserAuthority,
  developerBrowserEnabled,
  runDeveloperBrowser,
} from "./developer-browser.server";
import {
  expandDeveloperAgentTurn,
  parseDeveloperAgentRequest,
  parseDeveloperAgentTurn,
  projectDeveloperAgentReceipt,
} from "./developer-agent-policy.mjs";
import { expandDeveloperSkills, parseDeveloperSkillRequest } from "./developer-skill-policy.mjs";
import { parseDeveloperPromptRequest } from "./developer-prompt-policy.mjs";
import {
  developerConversationReference,
  expandDeveloperConversation,
  type ConversationBinding,
} from "./developer-conversation-policy.mjs";
import {
  batchChargeTicks,
  developerBatchCapability,
  developerBatchRequestKey,
  type BatchOperation,
} from "./developer-batch-policy.mjs";
import {
  loadDeveloperFileContent,
  readDeveloperFileRecords,
} from "./developer-file-content.server";
import {
  parseDeveloperFileSearch,
  searchDeveloperFileRecords,
} from "./developer-file-search-policy.mjs";
import {
  DEVELOPER_SCOPES,
  developerRequestKey,
  developerUuid,
  parseDeveloperCredential,
  parseDeveloperInput,
  parseDeveloperLimits,
} from "./developer-platform-policy.mjs";

export function developerDatabase() {
  const url = runtimeEnv("SUPABASE_URL"),
    secret = runtimeEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw new Error("developer_storage_unavailable");
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
function pepper() {
  const value = runtimeEnv("DEVELOPER_KEY_PEPPER");
  if (!value || value.length < 32 || value.length > 512)
    throw new Error("developer_auth_unavailable");
  return value;
}
function digest(domain: string, value: string) {
  return createHmac("sha256", pepper()).update(`${domain}\n${value}`).digest("hex");
}
function equal(a: string, b: string) {
  return (
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  );
}
export const developerJson = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...developerRetryHeaders(status),
    },
  });
export function developerFailure(error: unknown) {
  const { status, code, message } = developerHttpError(error);
  return developerJson({ error: { code, message } }, status);
}
function developerModerationEnabled() {
  if (runtimeEnv("KOVA_DEVELOPER_MODERATION_ENABLED") !== "true") return false;
  const config = getAiProviderConfig("moderation");
  return config.configured && config.capabilities?.includes("moderation") === true;
}
function developerTranscriptionEnabled() {
  if (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_TRANSCRIPTION_ENABLED") !== "true"
  )
    return false;
  const config = getAiProviderConfig("audio_transcription");
  return config.configured && config.capabilities?.includes("audio_transcription") === true;
}
function developerTranslationEnabled() {
  return (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") === "true" &&
    runtimeEnv("KOVA_DEVELOPER_TRANSLATION_ENABLED") === "true" &&
    Boolean(runtimeEnv("OPENAI_API_KEY"))
  );
}
function developerRealtimeEnabled() {
  return (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") === "true" &&
    runtimeEnv("KOVA_DEVELOPER_REALTIME_ENABLED") === "true" &&
    Boolean(runtimeEnv("OPENAI_API_KEY"))
  );
}
function developerSpeechEnabled() {
  return (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") === "true" &&
    runtimeEnv("KOVA_DEVELOPER_SPEECH_ENABLED") === "true" &&
    Boolean(runtimeEnv("ELEVENLABS_API_KEY")) &&
    /^[A-Za-z0-9_-]{1,64}$/.test(runtimeEnv("KOVA_DEVELOPER_SPEECH_VOICE_ID") ?? "")
  );
}
function developerDecisionsEnabled() {
  if (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_DECISIONS_ENABLED") !== "true"
  )
    return false;
  const config = getAiProviderConfig("decisions");
  return config.configured && config.capabilities?.includes("decisions") === true;
}
function developerAnalysisEnabled() {
  if (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_ANALYSIS_ENABLED") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_ANALYSIS_CLEANUP_SCHEMA_READY") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_ANALYSIS_CLEANUP_BATCH_SCHEMA_READY") !== "true"
  )
    return false;
  const config = getAiProviderConfig("file_analysis");
  return (
    config.configured &&
    config.provider === "openai" &&
    config.capabilities?.includes("file_analysis") === true
  );
}
function developerComputerEnabled() {
  if (
    runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_COMPUTER_USE_ENABLED") !== "true"
  )
    return false;
  const config = getAiProviderConfig("computer_use");
  return (
    config.configured &&
    config.provider === "openai" &&
    config.capabilities?.includes("computer_use") === true
  );
}
export function developerEnabled() {
  return (
    runtimeEnv("KOVA_DEVELOPER_API_ENABLED") === "true" &&
    runtimeEnv("KOVA_DEVELOPER_BILLING_ENABLED") === "true"
  );
}
export async function authenticateDeveloper(request: Request) {
  if (!developerEnabled()) throw new Error("developer_platform_disabled");
  if (request.headers.has("origin") && isCrossSiteMutation(request))
    throw new Error("developer_origin_invalid");
  const credential = parseDeveloperCredential(request.headers.get("authorization"));
  const rate = await consumeOpenAiApplicationAdmission({
    identity: `developer-auth:${createHash("sha256").update(resolveAnonymousClientKey(request.headers)).digest("hex")}`,
    action: "developer_authentication",
    limit: 120,
    windowSeconds: 60,
  });
  const rateError = developerRateError(rate);
  if (rateError) throw rateError;
  const db = developerDatabase();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10000)]);
  const result = await db
    .from("developer_billing_keys")
    .select("id,account_id,project_id,capabilities,secret_digest")
    .eq("id", credential.keyId)
    .eq("enabled", true)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .abortSignal(signal)
    .maybeSingle();
  if (
    result.error ||
    !result.data ||
    result.data.id !== credential.keyId ||
    !equal(result.data.secret_digest ?? "", digest("key", credential.token))
  )
    throw new Error("developer_unauthorized");
  const authenticatedRate = await consumeOpenAiApplicationAdmission({
    identity: `developer:${credential.keyId}`,
    action: "developer_ingress",
    limit: 120,
    windowSeconds: 60,
  });
  const authenticatedRateError = developerRateError(authenticatedRate);
  if (authenticatedRateError) throw authenticatedRateError;
  const owner = await db
    .from("developer_account_owners")
    .select("owner_id")
    .eq("account_id", result.data.account_id)
    .abortSignal(signal)
    .maybeSingle();
  if (owner.error || !owner.data) throw new Error("developer_unauthorized");
  const user = await readAccountIdentity(db, owner.data.owner_id);
  if (!user || user.id !== owner.data.owner_id) throw new Error("developer_unauthorized");
  const [fence, banned] = await Promise.all([
    db
      .from("account_deletion_fences")
      .select("user_id")
      .eq("user_id", user.id)
      .abortSignal(signal)
      .maybeSingle(),
    db
      .from("banned_users")
      .select("user_id")
      .eq("user_id", user.id)
      .abortSignal(signal)
      .maybeSingle(),
  ]);
  if (fence.error || banned.error) throw new Error("developer_auth_unavailable");
  if (fence.data || banned.data) throw new Error("developer_unauthorized");
  await assertLockdownAllows(db, user.id, "agent");
  signal.throwIfAborted();
  // Authentication material must never survive into request, billing or tool contexts.
  return {
    id: result.data.id,
    account_id: result.data.account_id,
    project_id: result.data.project_id,
    capabilities: result.data.capabilities,
    ownerId: user.id,
    db,
  };
}
export type DeveloperIdentity = Awaited<ReturnType<typeof authenticateDeveloper>>;
async function currentPricing(identity: DeveloperIdentity) {
  const account = await identity.db
    .from("developer_credit_accounts")
    .select("currency,funding_collection_rate")
    .eq("id", identity.account_id)
    .is("suspended_at", null)
    .maybeSingle();
  if (account.error || !account.data) throw new Error("developer_account_unavailable");
  const now = new Date().toISOString();
  const version = await identity.db
    .from("api_pricing_versions")
    .select("*")
    .eq("currency", account.data.currency)
    .eq("status", "approved")
    .lte("effective_at", now)
    .gt("expires_at", now)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (version.error || !version.data) throw new Error("developer_pricing_unavailable");
  return fundingAdjustedVersion(version.data, account.data);
}
function requireDeveloperAgents(identity: DeveloperIdentity) {
  if (!identity.capabilities.includes("chat")) throw new Error("developer_scope_required");
  if (
    runtimeEnv("KOVA_DEVELOPER_AGENT_SCHEMA_READY") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_AGENTS_ENABLED") !== "true"
  )
    throw new Error("developer_agent_unavailable");
}
async function agentResource(
  identity: DeveloperIdentity,
  operation: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
) {
  requireDeveloperAgents(identity);
  const result = await identity.db
    .rpc("manage_developer_agents_v1", {
      p_owner: identity.ownerId,
      p_key: identity.id,
      p_project: identity.project_id,
      p_operation: operation,
      p_input: input,
    })
    .abortSignal(
      signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    );
  if (result.error || !result.data) {
    const known = result.error?.message?.match(
      /^developer_(?:agent_not_found|agent_quota_exceeded|agent_conflict|agent_invalid|scope_required|owner_unavailable)$/,
    )?.[0];
    throw new Error(known ?? "developer_agent_unavailable");
  }
  return projectDeveloperAgentReceipt(
    operation,
    input,
    result.data,
    identity.project_id,
    identity.ownerId,
  );
}
export async function handleDeveloperAgentDefinitions(request: Request) {
  try {
    const identity = await authenticateDeveloper(request);
    requireDeveloperAgents(identity);
    const rate = await consumeApplicationRateLimit({
      identity: `developer:${identity.id}`,
      action: "developer_agent_definitions",
      limit: 30,
      windowSeconds: 60,
    });
    const rateError = developerRateError(rate);
    if (rateError) throw rateError;
    if (
      request.method === "POST" &&
      request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json"
    )
      throw new Error("developer_json_required");
    const parsed = parseDeveloperAgentRequest(
      request.method,
      new URL(request.url).searchParams,
      request.method === "POST"
        ? await readBoundedJsonObject(request, 16384, request.signal)
        : undefined,
    );
    const result = await agentResource(identity, parsed.operation, parsed.input, request.signal);
    return developerJson(result, parsed.operation === "create" ? 201 : 200);
  } catch (error) {
    return developerFailure(error);
  }
}
function requireDeveloperSkills(identity: DeveloperIdentity) {
  if (!identity.capabilities.includes("chat")) throw new Error("developer_scope_required");
  if (
    runtimeEnv("KOVA_DEVELOPER_SKILL_SCHEMA_READY") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_SKILLS_ENABLED") !== "true"
  )
    throw new Error("developer_skill_unavailable");
}
async function skillResource(
  identity: DeveloperIdentity,
  operation: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
) {
  requireDeveloperSkills(identity);
  const result = await identity.db
    .rpc("manage_developer_skills_v1", {
      p_owner: identity.ownerId,
      p_key: identity.id,
      p_project: identity.project_id,
      p_operation: operation,
      p_input: input,
    })
    .abortSignal(
      signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    );
  if (result.error || !result.data) {
    const known = result.error?.message?.match(
      /^developer_(?:skill_not_found|skill_quota_exceeded|skill_conflict|skill_invalid|scope_required|owner_unavailable)$/,
    )?.[0];
    throw new Error(known ?? "developer_skill_unavailable");
  }
  return result.data;
}
export async function handleDeveloperSkills(request: Request) {
  try {
    const identity = await authenticateDeveloper(request);
    requireDeveloperSkills(identity);
    const rate = await consumeApplicationRateLimit({
      identity: `developer:${identity.id}`,
      action: "developer_skill_definitions",
      limit: 30,
      windowSeconds: 60,
    });
    const rateError = developerRateError(rate);
    if (rateError) throw rateError;
    if (
      request.method === "POST" &&
      request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json"
    )
      throw new Error("developer_json_required");
    const parsed = parseDeveloperSkillRequest(
      request.method,
      new URL(request.url).searchParams,
      request.method === "POST"
        ? await readBoundedJsonObject(request, 16384, request.signal)
        : undefined,
    );
    const result = await skillResource(identity, parsed.operation, parsed.input, request.signal);
    return developerJson(result, parsed.operation === "create" ? 201 : 200);
  } catch (error) {
    return developerFailure(error);
  }
}
function requireDeveloperPrompts(identity: DeveloperIdentity) {
  if (!identity.capabilities.includes("chat")) throw new Error("developer_scope_required");
  if (
    runtimeEnv("KOVA_DEVELOPER_PROMPT_SCHEMA_READY") !== "true" ||
    runtimeEnv("KOVA_DEVELOPER_PROMPTS_ENABLED") !== "true"
  )
    throw new Error("developer_prompt_unavailable");
}
async function promptResource(
  identity: DeveloperIdentity,
  operation: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
) {
  requireDeveloperPrompts(identity);
  const result = await identity.db
    .rpc("manage_developer_prompts_v1", {
      p_owner: identity.ownerId,
      p_key: identity.id,
      p_project: identity.project_id,
      p_operation: operation,
      p_input: input,
    })
    .abortSignal(
      signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    );
  if (result.error || !result.data) {
    const known = result.error?.message?.match(
      /^developer_(?:prompt_not_found|prompt_quota_exceeded|prompt_conflict|prompt_invalid|scope_required|owner_unavailable)$/,
    )?.[0];
    throw new Error(known ?? "developer_prompt_unavailable");
  }
  return result.data;
}
export async function handleDeveloperPrompts(request: Request) {
  try {
    const identity = await authenticateDeveloper(request);
    requireDeveloperPrompts(identity);
    const rate = await consumeApplicationRateLimit({
      identity: `developer:${identity.id}`,
      action: "developer_prompt_definitions",
      limit: 30,
      windowSeconds: 60,
    });
    const rateError = developerRateError(rate);
    if (rateError) throw rateError;
    if (
      request.method === "POST" &&
      request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json"
    )
      throw new Error("developer_json_required");
    const parsed = parseDeveloperPromptRequest(
      request.method,
      new URL(request.url).searchParams,
      request.method === "POST"
        ? await readBoundedJsonObject(request, 16384, request.signal)
        : undefined,
    );
    const result = await promptResource(identity, parsed.operation, parsed.input, request.signal);
    return developerJson(result, parsed.operation === "create" ? 201 : 200);
  } catch (error) {
    return developerFailure(error);
  }
}
async function preparePublicRequest(identity: DeveloperIdentity, kind: string, raw: unknown) {
  if (
    kind === "search" &&
    raw &&
    typeof raw === "object" &&
    "research" in raw &&
    raw.research === true &&
    (runtimeEnv("KOVA_DEVELOPER_BATCH_SCHEMA_READY") !== "true" ||
      runtimeEnv("KOVA_DEVELOPER_BATCHES_ENABLED") !== "true" ||
      runtimeEnv("KOVA_DEVELOPER_RESEARCH_ENABLED") !== "true")
  )
    throw new Error("developer_batch_unavailable");
  let agentBinding: { id: string; version: number; createdAt: string } | null = null;
  let skillBinding: string | null = null;
  if (kind === "agent-turns") {
    requireDeveloperAgents(identity);
    const turn = parseDeveloperAgentTurn(raw);
    const saved = await agentResource(identity, "get", {
      id: turn.agent_id,
      version: turn.version,
    });
    if (typeof saved.created_at !== "string" || !Number.isFinite(Date.parse(saved.created_at)))
      throw new Error("developer_agent_unavailable");
    agentBinding = { id: turn.agent_id, version: turn.version, createdAt: saved.created_at };
    const expanded = expandDeveloperAgentTurn(turn, saved);
    if (turn.skills?.length) {
      requireDeveloperSkills(identity);
      const rows = await Promise.all(
        turn.skills.map((ref) =>
          skillResource(identity, "get", { id: ref.id, version: ref.version }),
        ),
      );
      const result = expandDeveloperSkills(String(expanded.instructions), turn.skills, rows);
      expanded.instructions = result.instructions;
      skillBinding = createHash("sha256").update(JSON.stringify(result.bindings)).digest("hex");
    }
    raw = expanded;
  }
  let conversationBinding: ConversationBinding | null = null;
  let conversationExpiresAt: number | null = null;
  const conversation = developerConversationReference(
    kind === "agent-turns" ? "responses" : kind,
    raw,
  );
  raw = conversation.body;
  if (conversation.reference) {
    if (!identity.capabilities.includes("chat") && !identity.capabilities.includes("streaming"))
      throw new Error("developer_scope_required");
    if (
      runtimeEnv("KOVA_DEVELOPER_CONVERSATION_SCHEMA_READY") !== "true" ||
      runtimeEnv("KOVA_DEVELOPER_CONVERSATIONS_ENABLED") !== "true"
    )
      throw new Error("developer_conversation_unavailable");
    const result = await identity.db
      .rpc("manage_developer_conversations_v1", {
        p_owner: identity.ownerId,
        p_key: identity.id,
        p_project: identity.project_id,
        p_operation: "get",
        p_input: { id: conversation.reference.id },
      })
      .abortSignal(AbortSignal.timeout(10000));
    if (result.error || !result.data) {
      if (result.error?.message === "developer_conversation_not_found")
        throw new Error("developer_conversation_not_found");
      throw new Error("developer_conversation_unavailable");
    }
    const expanded = expandDeveloperConversation(
      conversation.reference,
      conversation.body,
      result.data,
      identity.project_id,
    );
    raw = expanded.body;
    conversationBinding = expanded.binding;
    conversationExpiresAt = expanded.expiresAt;
  }
  const normalized = normalizeDeveloperOperation(kind === "agent-turns" ? "responses" : kind, raw);
  const references = developerFileReferences(normalized.operation, normalized.input);
  const parsed = parseDeveloperInput(normalized.operation, references.body);
  if (!identity.capabilities.includes(parsed.capability))
    throw new Error("developer_scope_required");
  const files = await loadDeveloperFileContent(
    identity,
    parsed.body,
    references.ids,
    normalized.operation,
  );
  parsed.body = files.body;
  const version = await currentPricing(identity);
  const providerConfig = [
    "cloud_browser",
    "audio_speech",
    "realtime",
    "audio_translation",
  ].includes(parsed.capability)
    ? null
    : getAiProviderConfig(parsed.capability as ProviderCapability);
  const provider =
    parsed.capability === "audio_speech"
      ? "elevenlabs"
      : ["realtime", "audio_translation"].includes(parsed.capability)
        ? "openai"
        : (providerConfig?.provider ?? "browserbase");
  if (parsed.capability === "audio_translation" && !developerTranslationEnabled())
    throw new Error("developer_translation_unavailable");
  if (parsed.capability === "realtime" && !developerRealtimeEnabled())
    throw new Error("developer_realtime_unavailable");
  if (parsed.capability === "audio_speech") {
    if (!developerSpeechEnabled()) throw new Error("developer_speech_unavailable");
    parsed.body = bindDeveloperSpeechVoice(
      parsed.body,
      runtimeEnv("KOVA_DEVELOPER_SPEECH_VOICE_ID"),
    );
  }
  if (
    parsed.capability === "cloud_browser" &&
    parsed.body.interactive === true &&
    runtimeEnv("KOVA_DEVELOPER_BROWSER_INTERACTIVE_ENABLED") !== "true"
  )
    throw Error("developer_browser_unavailable");
  if (parsed.capability === "cloud_browser")
    for (const target of developerBrowserTargets(parsed.body))
      await assertDeveloperBrowserAuthority(identity, target);
  if (
    parsed.body.image !== undefined &&
    (runtimeEnv("KOVA_DEVELOPER_IMAGE_EDITS_ENABLED") !== "true" ||
      runtimeEnv("KOVA_IMAGE_EDITS_ENABLED") === "false" ||
      provider !== "openai")
  )
    throw new Error("developer_image_edits_unavailable");
  if (
    parsed.capability === "moderation" &&
    (!developerModerationEnabled() || provider !== "openai")
  )
    throw new Error("developer_moderation_unavailable");
  if (parsed.capability === "decisions" && (!developerDecisionsEnabled() || provider !== "openai"))
    throw new Error("developer_decision_unavailable");
  if (parsed.capability === "audio_transcription" && !developerTranscriptionEnabled())
    throw new Error("developer_transcription_unavailable");
  if (parsed.capability === "computer_use" && !developerComputerEnabled())
    throw new Error("developer_computer_unavailable");
  if (parsed.capability === "file_analysis" && !developerAnalysisEnabled())
    throw new Error("developer_analysis_unavailable");
  if (
    parsed.capability !== "file_analysis" &&
    parsed.body.max_tool_calls !== undefined &&
    (runtimeEnv("KOVA_DEVELOPER_WEB_SEARCH_ENABLED") !== "true" ||
      provider !== "openai" ||
      !providerConfig?.capabilities?.includes("web_search"))
  )
    throw new Error("developer_web_search_unavailable");
  const contracts = version.public_price_configuration?.contracts;
  const contract = Array.isArray(contracts)
    ? contracts.find(
        (entry: { publicModel: string; capability: string; provider: string }) =>
          entry.publicModel === parsed.publicModel &&
          entry.capability === parsed.capability &&
          entry.provider === provider,
      )
    : null;
  if (!contract || typeof contract.upstreamModel !== "string")
    throw new Error("developer_model_unavailable");
  // A reviewed model contract selects the deployment, never a client URL or upstream identifier.
  parsed.body.model =
    parsed.capability === "cloud_browser"
      ? BROWSER_MODEL
      : parsed.capability === "audio_speech"
        ? SPEECH_MODEL
        : parsed.capability === "audio_translation"
          ? TRANSLATION_MODEL
          : parsed.capability === "realtime"
            ? REALTIME_MODEL
            : providerModelId(contract.upstreamModel, parsed.capability as ProviderCapability);
  if (parsed.capability === "audio_translation" && contract.upstreamModel !== TRANSLATION_MODEL)
    throw new Error("developer_translation_unavailable");
  if (parsed.capability === "realtime" && contract.upstreamModel !== REALTIME_MODEL)
    throw new Error("developer_realtime_unavailable");
  if (parsed.capability === "audio_speech" && contract.upstreamModel !== SPEECH_MODEL)
    throw new Error("developer_speech_unavailable");
  if (parsed.capability === "cloud_browser" && contract.upstreamModel !== BROWSER_MODEL)
    throw new Error("developer_browser_unavailable");
  const at = new Date();
  const registry = await identity.db
    .from("upstream_price_registry")
    .select("*")
    .in("id", pricingRegistryIds(version))
    .eq("provider", provider)
    .eq("upstream_model", parsed.body.model)
    .eq("currency", version.currency)
    .eq("active", true)
    .eq("verification_status", "approved")
    .lte("effective_at", at.toISOString())
    .gt("expires_at", at.toISOString())
    .order("version")
    .limit(257);
  if (registry.error || !registry.data || registry.data.length > 256)
    throw new Error("developer_pricing_unavailable");
  const prepared = prepareDeveloperQuote(
    { version, registry: registry.data },
    { provider, capability: parsed.capability, body: parsed.body },
    at,
  );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ provider, capability: parsed.capability, body: parsed.body }))
    .digest("hex");
  return {
    ...parsed,
    operation: normalized.operation,
    agentBinding,
    skillBinding,
    conversationBinding,
    conversationExpiresAt,
    version,
    prepared,
    fingerprint,
    fileBindings: files.bindings,
    fileExpiresAt: files.expiresAt,
  };
}
export async function developerQuote(identity: DeveloperIdentity, kind: string, input: unknown) {
  const value = await preparePublicRequest(identity, kind, input);
  const quote = {
    key: identity.id,
    version: value.version.id,
    fingerprint: value.fingerprint,
    operation: kind,
    agentBinding: value.agentBinding,
    skillBinding: value.skillBinding,
    conversationBinding: value.conversationBinding,
    maximumCharge: Number(value.prepared.quote.maximumReservedCharge),
    expiresAt: Math.min(
      Date.now() + 120000,
      value.fileExpiresAt ?? Infinity,
      value.conversationExpiresAt ?? Infinity,
    ),
  };
  const payload = Buffer.from(JSON.stringify(quote)).toString("base64url");
  return {
    quoteToken: `${payload}.${digest("quote", payload)}`,
    pricingVersion: quote.version,
    currency: value.version.currency,
    maximumCharge: quote.maximumCharge,
    expiresAt: quote.expiresAt,
  };
}
type PublicQuote = {
  key: string;
  version: string;
  fingerprint: string;
  operation: string;
  agentBinding?: unknown;
  skillBinding?: string | null;
  conversationBinding?: ConversationBinding | null;
  maximumCharge: number;
  expiresAt: number;
};
function readDeveloperQuote(identity: DeveloperIdentity, quoteToken: string | null): PublicQuote {
  if (!quoteToken || quoteToken.length > 2048) throw new Error("developer_quote_required");
  const [payload, signature, extra] = quoteToken.split(".");
  if (extra !== undefined || !payload || !signature || !equal(signature, digest("quote", payload)))
    throw new Error("developer_quote_invalid");
  let quote;
  try {
    quote = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new Error("developer_quote_invalid");
  }
  if (
    quote.key !== identity.id ||
    !Number.isSafeInteger(quote.expiresAt) ||
    quote.expiresAt <= Date.now() ||
    quote.expiresAt > Date.now() + 120000
  )
    throw new Error("developer_quote_expired");
  if (
    typeof quote.version !== "string" ||
    typeof quote.fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(quote.fingerprint) ||
    !Number.isFinite(quote.maximumCharge) ||
    quote.maximumCharge <= 0
  )
    throw new Error("developer_quote_invalid");
  return quote;
}
function checkDeveloperQuote(
  quote: PublicQuote,
  kind: string,
  parsed: Awaited<ReturnType<typeof preparePublicRequest>>,
) {
  if (
    quote.operation !== kind ||
    JSON.stringify(quote.agentBinding ?? null) !== JSON.stringify(parsed.agentBinding) ||
    (quote.skillBinding ?? null) !== parsed.skillBinding ||
    JSON.stringify(quote.conversationBinding ?? null) !==
      JSON.stringify(parsed.conversationBinding) ||
    quote.version !== parsed.version.id ||
    quote.fingerprint !== parsed.fingerprint ||
    quote.maximumCharge < Number(parsed.prepared.quote.maximumReservedCharge)
  )
    throw new Error("developer_quote_changed");
}
export async function executeDeveloper(
  identity: DeveloperIdentity,
  kind: string,
  input: unknown,
  requestKey: string,
  quoteToken: string | null,
  signal?: AbortSignal,
) {
  developerRequestKey(requestKey);
  const quote = readDeveloperQuote(identity, quoteToken);
  const parsed = await preparePublicRequest(identity, kind, input);
  checkDeveloperQuote(quote, kind, parsed);
  if (kind === "browser" && parsed.body.interactive === true && !developerBrowserChannel())
    throw Error("developer_browser_session_required");
  const cleanupAnalysis = kind === "analysis" ? await prepareDeveloperAnalysisCleanup() : null;
  const response = await withDeveloperBilling(
    {
      keyId: identity.id,
      requestKey,
      pricingVersion: quote.version,
      maximumCharge: quote.maximumCharge,
      requestFingerprint: quote.fingerprint,
      fileBindings: parsed.fileBindings,
    },
    () => {
      if (kind === "images" && parsed.body.image !== undefined) {
        const { image, ...body } = parsed.body;
        return imageEdits(
          body,
          { image: { bytes: developerImageEditBytes(image), contentType: "image/png" } },
          { signal },
        );
      }
      if (kind === "browser")
        return meterProviderRequest({
          provider: "browserbase",
          capability: "cloud_browser",
          body: parsed.body,
          signal,
          send: () => runDeveloperBrowser(identity, parsed.body, signal),
        });
      if (kind === "computer-use") return developerComputerUse(parsed.body, { signal });
      if (kind === "analysis") return developerAnalysis(parsed.body, { signal });
      if (kind === "audio/translations")
        return meterProviderRequest({
          provider: "openai",
          capability: "audio_translation",
          body: parsed.body,
          signal,
          send: async () => {
            const { WebSocket: ProviderWebSocket } = await import("undici");
            return runDeveloperTranslation(parsed.body, {
              apiKey: runtimeEnv("OPENAI_API_KEY"),
              signal,
              connect: (url, headers) =>
                new ProviderWebSocket(url, { headers }) as unknown as WebSocket,
            });
          },
        });
      if (kind === "realtime")
        return meterProviderRequest({
          provider: "openai",
          capability: "realtime",
          body: parsed.body,
          signal,
          send: async () => {
            const { WebSocket: ProviderWebSocket } = await import("undici");
            return runDeveloperRealtime(parsed.body, {
              apiKey: runtimeEnv("OPENAI_API_KEY"),
              signal,
              maximumUsage: parsed.prepared.contract.maximumUsage,
              connect: (url, headers) =>
                new ProviderWebSocket(url, { headers }) as unknown as WebSocket,
            });
          },
        });
      if (kind === "audio/speech")
        return meterProviderRequest({
          provider: "elevenlabs",
          capability: "audio_speech",
          body: parsed.body,
          signal,
          send: () =>
            runDeveloperSpeech(parsed.body, {
              apiKey: runtimeEnv("ELEVENLABS_API_KEY"),
              approvedVoice: runtimeEnv("KOVA_DEVELOPER_SPEECH_VOICE_ID"),
              signal: AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]),
            }),
        });
      if (kind === "audio/transcriptions") return developerTranscriptions(parsed.body, { signal });
      const call =
        parsed.operation === "responses"
          ? developerResponses
          : kind === "images"
            ? imageGenerations
            : kind === "moderations"
              ? developerModerations
              : kind === "decisions"
                ? developerDecisions
                : embeddings;
      return call(parsed.body, { signal });
    },
  );
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("developer_provider_unavailable");
  }
  if (
    kind === "audio/transcriptions" ||
    kind === "audio/speech" ||
    kind === "realtime" ||
    kind === "audio/translations"
  ) {
    const receipt = await response.json();
    return developerJson({ ...receipt, model: parsed.publicModel });
  }
  if (kind === "browser") {
    const receipt = await response.json();
    if (!developerBrowserReceipt(receipt) || !receipt.result)
      throw new Error("developer_browser_unavailable");
    return developerJson({ ...receipt.result, model: parsed.publicModel, usage: receipt.usage });
  }
  if (kind === "computer-use")
    return developerJson(
      await readDeveloperComputerResponse(
        response,
        parsed.body,
        parsed.prepared.contract.expectedResponseModels,
        parsed.publicModel,
      ),
    );
  if (kind === "analysis")
    return developerJson(
      await readDeveloperAnalysisResponse(
        response,
        parsed.prepared.contract.expectedResponseModels,
        parsed.publicModel,
        cleanupAnalysis!,
      ),
    );
  if (kind === "decisions")
    return developerJson(
      await readDeveloperDecisionResponse(
        response,
        parsed.body.questions as Record<string, unknown>[],
        parsed.prepared.contract.expectedResponseModels,
        parsed.publicModel,
      ),
    );
  if (kind === "chat/completions")
    return developerChatCompletion(response, {
      publicModel: parsed.publicModel,
      expectedModels: parsed.prepared.contract.expectedResponseModels,
      stream: parsed.body.stream === true,
    });
  return new Response(response.body, {
    status: response.status,
    headers: {
      "Content-Type": response.headers.get("content-type") ?? "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

type BatchAuthorization = {
  operation: BatchOperation;
  agentBinding: unknown;
  skillBinding: string | null;
  conversationBinding?: ConversationBinding | null;
  runAt: number | null;
  batch: string;
  item: string;
  key: string;
  project: string;
  currency: string;
  version: string;
  fingerprint: string;
  maximumCharge: number;
  expiresAt: number;
};
export async function authorizeDeveloperBatchItem(
  identity: DeveloperIdentity,
  batch: string,
  item: {
    id: string;
    operation: BatchOperation;
    input: Record<string, unknown>;
    quote_token: string;
    run_at?: string;
  },
  currency: string,
  expiresAt: number,
) {
  const quote = readDeveloperQuote(identity, item.quote_token);
  const parsed = await preparePublicRequest(identity, item.operation, item.input);
  checkDeveloperQuote(quote, item.operation, parsed);
  if (
    parsed.capability !== developerBatchCapability(item.operation) ||
    (parsed.capability === "chat" &&
      (parsed.body.stream !== false || Number(parsed.body.max_output_tokens) > 2048)) ||
    parsed.fileBindings.length !== 0 ||
    (parsed.conversationBinding !== null && item.operation !== "agent-turns") ||
    currency !== parsed.version.currency ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now() ||
    expiresAt > Date.now() + 86400000
  )
    throw new Error("developer_batch_invalid");
  const runAt = item.run_at === undefined ? null : Date.parse(item.run_at);
  const authorityExpiresAt = Math.min(expiresAt, parsed.conversationExpiresAt ?? Infinity);
  if (
    authorityExpiresAt <= Date.now() ||
    (runAt !== null &&
      (!Number.isSafeInteger(runAt) || runAt <= Date.now() || runAt >= authorityExpiresAt))
  )
    throw new Error("developer_batch_invalid");
  const authorization: BatchAuthorization = {
    operation: item.operation,
    agentBinding: parsed.agentBinding,
    skillBinding: parsed.skillBinding,
    conversationBinding: parsed.conversationBinding,
    runAt,
    batch,
    item: item.id,
    key: identity.id,
    project: identity.project_id,
    currency,
    version: quote.version,
    fingerprint: quote.fingerprint,
    maximumCharge: quote.maximumCharge,
    expiresAt: authorityExpiresAt,
  };
  const payload = Buffer.from(JSON.stringify(authorization)).toString("base64url");
  return {
    id: item.id,
    operation_kind: item.operation,
    input: item.input,
    authorization: payload + "." + digest("batch-authorization-v1", payload),
    maximum_ticks: batchChargeTicks(quote.maximumCharge),
    ...(item.run_at === undefined ? {} : { run_at: item.run_at }),
    request_group: createHash("sha256")
      .update(developerBatchRequestKey(batch, item.id))
      .digest("hex"),
  };
}
export async function executeAuthorizedBatchItem(
  identity: DeveloperIdentity,
  batch: string,
  item: string,
  input: Record<string, unknown>,
  token: string,
  currency: string,
  maximumTicks: number,
  operation: string,
  runAt: string | null,
  signal?: AbortSignal,
) {
  if (typeof token !== "string" || token.length > 2048) throw new Error("developer_batch_invalid");
  const [payload, signature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !payload ||
    !signature ||
    !equal(signature, digest("batch-authorization-v1", payload))
  )
    throw new Error("developer_batch_invalid");
  const authorization = JSON.parse(
    Buffer.from(payload, "base64url").toString("utf8"),
  ) as BatchAuthorization;
  developerBatchCapability(operation);
  if (
    authorization.operation !== operation ||
    authorization.batch !== batch ||
    authorization.item !== item ||
    authorization.key !== identity.id ||
    authorization.project !== identity.project_id ||
    authorization.currency !== currency ||
    (authorization.runAt ?? null) !== (runAt === null ? null : Date.parse(runAt)) ||
    (runAt !== null && Date.parse(runAt) > Date.now()) ||
    batchChargeTicks(authorization.maximumCharge) !== maximumTicks ||
    !Number.isSafeInteger(authorization.expiresAt) ||
    authorization.expiresAt <= Date.now() ||
    authorization.expiresAt > Date.now() + 86400000
  )
    throw new Error("developer_batch_invalid");
  const quote: PublicQuote = {
    key: identity.id,
    version: authorization.version,
    fingerprint: authorization.fingerprint,
    operation: authorization.operation,
    agentBinding: authorization.agentBinding,
    skillBinding: authorization.skillBinding,
    conversationBinding: authorization.conversationBinding,
    maximumCharge: authorization.maximumCharge,
    expiresAt: Math.min(Date.now() + 120000, authorization.expiresAt),
  };
  const signed = Buffer.from(JSON.stringify(quote)).toString("base64url");
  return executeDeveloper(
    identity,
    authorization.operation,
    input,
    developerBatchRequestKey(batch, item),
    signed + "." + digest("quote", signed),
    signal,
  );
}

const publicUsage = (row: Record<string, unknown>, includeOwnerIdentifiers = false) => {
  const { authoritative_usage } = row;
  const usage =
    authoritative_usage && typeof authoritative_usage === "object"
      ? (authoritative_usage as Record<string, unknown>)
      : {};
  return {
    ...publicDeveloperUsageFields(row, includeOwnerIdentifiers),
    ...Object.fromEntries(
      Object.keys(developerUsageDimensions).map((key) => [
        key,
        developerUsageDimension(usage, key),
      ]),
    ),
  };
};
export async function developerKeyUsage(identity: DeveloperIdentity, request: Request) {
  const params = new URL(request.url).searchParams;
  const allowed = new Set(["limit", "offset", "id"]);
  for (const key of params.keys()) {
    if (!allowed.has(key) || params.getAll(key).length !== 1)
      throw new Error("developer_input_invalid");
  }
  const number = (key: string, fallback: number, minimum: number, maximum: number) => {
    const value = params.get(key);
    if (value === null) return fallback;
    if (!/^(0|[1-9][0-9]{0,4})$/.test(value)) throw new Error("developer_input_invalid");
    const parsed = Number(value);
    if (parsed < minimum || parsed > maximum) throw new Error("developer_input_invalid");
    return parsed;
  };
  const id = params.has("id") ? developerUuid(params.get("id")) : null;
  if (id && (params.has("limit") || params.has("offset")))
    throw new Error("developer_input_invalid");
  const limit = number("limit", 25, 1, 100);
  const offset = number("offset", 0, 0, 10000);
  // A bearer key may inspect only its own activity, never sibling keys or
  // organization-wide billing records. The owner console is a separate boundary.
  const query = identity.db
    .from("developer_api_requests")
    .select(
      "id,account_id,project_id,api_key_id,public_model,capability,currency,settlement_state,maximum_reserved_charge,final_customer_charge,created_at,settled_at,authoritative_usage",
    )
    .eq("account_id", identity.account_id)
    .eq("project_id", identity.project_id)
    .eq("api_key_id", identity.id);
  const scope = {
    accountIds: [identity.account_id],
    projectId: identity.project_id,
    keyId: identity.id,
    requestId: id,
  };
  if (id) {
    const result = await query.eq("id", id).range(0, 0).abortSignal(AbortSignal.timeout(10000));
    if (result.error || !result.data) throw new Error("developer_storage_unavailable");
    assertDeveloperUsageScope(result.data, scope);
    if (result.data.length !== 1)
      return developerJson(
        { error: { code: "developer_request_not_found", message: "developer request not found" } },
        404,
      );
    return developerJson({
      object: "usage",
      data: publicUsage(result.data[0]),
      amount_unit: "currency_minor_unit",
    });
  }
  const result = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit)
    .abortSignal(AbortSignal.timeout(10000));
  if (result.error || !result.data) throw new Error("developer_storage_unavailable");
  assertDeveloperUsageScope(result.data, scope);
  const hasMore = result.data.length > limit;
  return developerJson({
    object: "list",
    data: result.data.slice(0, limit).map((row) => publicUsage(row)),
    has_more: hasMore,
    next_offset: hasMore && offset + limit <= 10000 ? offset + limit : null,
    amount_unit: "currency_minor_unit",
  });
}
export async function developerModels(identity: DeveloperIdentity, request: Request) {
  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) {
    if (key !== "id" || params.getAll(key).length !== 1) throw new Error("developer_input_invalid");
  }
  const id = params.get("id");
  if (
    id !== null &&
    (id.length < 2 || id.length > 80 || !/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/.test(id))
  )
    throw new Error("developer_model_invalid");
  const pricing = await currentPricing(identity);
  const contracts = pricing.public_price_configuration?.contracts;
  const models = Array.isArray(contracts)
    ? contracts
        .filter(
          (entry: { publicModel: string; capability: string; provider: string }) =>
            (id === null || entry.publicModel === id) &&
            identity.capabilities.includes(entry.capability) &&
            (entry.capability !== "moderation" || developerModerationEnabled()) &&
            (entry.capability !== "audio_transcription" || developerTranscriptionEnabled()) &&
            (entry.capability !== "decisions" || developerDecisionsEnabled()) &&
            (entry.capability !== "file_analysis" || developerAnalysisEnabled()) &&
            (entry.capability !== "computer_use" || developerComputerEnabled()) &&
            (entry.capability === "cloud_browser"
              ? developerBrowserEnabled() && entry.provider === "browserbase"
              : entry.capability === "audio_speech"
                ? developerSpeechEnabled() && entry.provider === "elevenlabs"
                : entry.capability === "audio_translation"
                  ? developerTranslationEnabled() && entry.provider === "openai"
                  : entry.capability === "realtime"
                    ? developerRealtimeEnabled() && entry.provider === "openai"
                    : entry.provider ===
                      getAiProviderConfig(entry.capability as ProviderCapability).provider),
        )
        .map(
          (entry: {
            publicModel: string;
            capability: string;
            allowedReasoningEfforts?: string[];
            maximumInlineImageTokens?: number;
            maximumImageEditInputTokens?: number;
            meter?: string;
            provider: string;
          }) => ({
            id: entry.publicModel,
            capability: entry.capability,
            reasoning_efforts: entry.allowedReasoningEfforts ?? [],
            web_search:
              entry.meter === "responses_search" &&
              entry.provider === "openai" &&
              runtimeEnv("KOVA_DEVELOPER_WEB_SEARCH_ENABLED") === "true" &&
              getAiProviderConfig("chat").capabilities?.includes("web_search") === true,
            inline_image_input:
              Number.isSafeInteger(entry.maximumInlineImageTokens) &&
              Number(entry.maximumInlineImageTokens) > 0,
            image_edits:
              entry.capability === "image_generation" &&
              entry.provider === "openai" &&
              Number.isSafeInteger(entry.maximumImageEditInputTokens) &&
              Number(entry.maximumImageEditInputTokens) > 0 &&
              runtimeEnv("KOVA_DEVELOPER_IMAGE_EDITS_ENABLED") === "true" &&
              runtimeEnv("KOVA_IMAGE_EDITS_ENABLED") !== "false",
          }),
        )
    : [];
  if (id !== null && models.length === 0)
    return developerJson(
      { error: { code: "developer_model_not_found", message: "developer model not found" } },
      404,
    );
  return developerJson({ object: "list", data: models, pricingVersion: pricing.id });
}
// Share the same scope, rate and project boundary between REST and authenticated MCP.
export async function executeDeveloperFileSearch(
  identity: DeveloperIdentity,
  body: unknown,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  if (!identity.capabilities.includes("files")) throw new Error("developer_scope_required");
  if (runtimeEnv("KOVA_DEVELOPER_FILE_SEARCH_ENABLED") !== "true")
    throw new Error("developer_file_search_unavailable");
  const input = parseDeveloperFileSearch(body);
  const rate = await consumeApplicationRateLimit({
    identity: `developer:${identity.id}`,
    action: "developer_file_search",
    limit: 30,
    windowSeconds: 60,
  });
  const rateError = developerRateError(rate);
  if (rateError) throw rateError;
  signal?.throwIfAborted();
  const files = await readDeveloperFileRecords(identity, input.fileIds);
  signal?.throwIfAborted();
  return searchDeveloperFileRecords(input, files);
}
export async function handleDeveloperApi(request: Request, operation: string) {
  try {
    const identity = await authenticateDeveloper(request);
    if (operation === "usage") return await developerKeyUsage(identity, request);
    if (operation === "models") return await developerModels(identity, request);
    if (request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json")
      throw new Error("developer_json_required");
    const limit =
      operation === "quotes" ||
      operation === "audio/transcriptions" ||
      operation === "realtime" ||
      operation === "audio/translations"
        ? TRANSCRIPTION_BODY_LIMIT
        : 65536;
    const body = await readBoundedJsonObject(request, limit, request.signal);
    if (
      operation === "quotes" &&
      body.operation !== "audio/transcriptions" &&
      body.operation !== "realtime" &&
      body.operation !== "audio/translations" &&
      Buffer.byteLength(JSON.stringify(body)) > 65536
    )
      throw new Error("developer_input_too_large");
    if (operation === "file_search")
      return developerJson(await executeDeveloperFileSearch(identity, body, request.signal));
    if (operation === "quotes") {
      if (
        typeof body.operation !== "string" ||
        Object.keys(body).length !== 2 ||
        !Object.hasOwn(body, "input")
      )
        throw new Error("developer_input_invalid");
      return developerJson(await developerQuote(identity, body.operation, body.input));
    }
    const requestKey = developerRequestKey(request.headers.get("idempotency-key"));
    if (requestKey.startsWith("batch:")) throw new Error("developer_idempotency_key_invalid");
    return await executeDeveloper(
      identity,
      operation,
      body,
      requestKey,
      request.headers.get("x-kova-quote"),
      request.signal,
    );
  } catch (error) {
    return developerFailure(error);
  }
}

export async function handleDeveloperConsole(request: Request) {
  if (request.method !== "GET" && isCrossSiteMutation(request))
    return developerJson({ error: "cross_site_request_blocked" }, 403);
  const caller = await requireVerifiedUser(request);
  if (caller instanceof Response) return caller;
  if (request.headers.get("x-kova-expected-user") !== caller.userId)
    return developerJson(
      {
        error: {
          code: "developer_principal_conflict",
          message: "Your signed-in account changed. Reload the developer console.",
        },
      },
      409,
    );
  const rate = await consumeApplicationRateLimit({
    identity: `user:${caller.userId}`,
    action: "developer_console",
    limit: 60,
    windowSeconds: 60,
  });
  const rateError = developerRateError(rate);
  if (rateError) return developerFailure(rateError);
  const db = developerDatabase();
  const workspaceV2 = runtimeEnv("KOVA_DEVELOPER_WORKSPACE_V2") === "true";
  const organizationSettings =
    workspaceV2 && runtimeEnv("KOVA_DEVELOPER_ORGANIZATION_SETTINGS_SCHEMA_READY") === "true";
  const serviceAccountsEnabled =
    workspaceV2 && runtimeEnv("KOVA_DEVELOPER_SERVICE_ACCOUNTS_SCHEMA_READY") === "true";
  const archiveEnabled =
    workspaceV2 && runtimeEnv("KOVA_DEVELOPER_ARCHIVE_SCHEMA_READY") === "true";
  const securitySettings =
    workspaceV2 && runtimeEnv("KOVA_DEVELOPER_SECURITY_SETTINGS_SCHEMA_READY") === "true";
  const manageSecurity = async (operation: string, input: Record<string, unknown>) => {
    if (!securitySettings) throw new Error("developer_workspace_upgrade_unavailable");
    const result = await db
      .rpc("manage_developer_security_v1", {
        p_owner: caller.userId,
        p_operation: operation,
        p_input: input,
      })
      .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
    if (result.error?.code === "42501") throw new Error("developer_owner_required");
    if (result.error?.message === "developer_input_invalid")
      throw new Error("developer_input_invalid");
    if (result.error || !result.data) throw new Error("developer_change_unavailable");
    if (operation === "get")
      return developerJson({
        ...result.data,
        retentionEnabled: runtimeEnv("KOVA_DEVELOPER_CONTENT_RETENTION_SCHEMA_READY") === "true",
      });
    return developerJson(result.data);
  };
  const membersEnabled =
    workspaceV2 && runtimeEnv("KOVA_DEVELOPER_MEMBERS_SCHEMA_READY") === "true";
  const manageMembers = async (operation: string, input: Record<string, unknown>) => {
    if (!membersEnabled) throw new Error("developer_workspace_upgrade_unavailable");
    const result = await db
      .rpc("manage_developer_members_v1", {
        p_actor: caller.userId,
        p_operation: operation,
        p_input: input,
      })
      .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
    if (result.error?.code === "42501") throw new Error("developer_owner_required");
    if (result.error?.message === "developer_quota_exceeded")
      throw new Error("developer_quota_exceeded");
    if (result.error?.message === "developer_input_invalid")
      throw new Error("developer_input_invalid");
    if (result.error || !result.data) throw new Error("developer_change_unavailable");
    return developerJson(result.data);
  };
  try {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      if (params.has("securityAccount")) {
        if (!securitySettings) return developerJson({ enabled: false });
        if (
          [...params.keys()].some(
            (key) => !["securityAccount", "securityProject", "securityPage"].includes(key),
          ) ||
          new Set(params.keys()).size !== params.size
        )
          throw new Error("developer_input_invalid");
        const page = Number(params.get("securityPage") ?? 0);
        if (!Number.isSafeInteger(page) || page < 0 || page > 1000)
          throw new Error("developer_input_invalid");
        return await manageSecurity("get", {
          accountId: developerUuid(params.get("securityAccount")),
          projectId: params.has("securityProject")
            ? developerUuid(params.get("securityProject"))
            : null,
          page,
        });
      }
      if (params.has("serviceAudit")) {
        if (!serviceAccountsEnabled || params.size !== 1)
          throw new Error("developer_input_invalid");
        const result = await db
          .rpc("manage_developer_service_v1", {
            p_owner: caller.userId,
            p_operation: "audit",
            p_input: { accountId: developerUuid(params.get("serviceAudit")) },
          })
          .abortSignal(AbortSignal.timeout(10000));
        if (result.error?.code === "42501") throw new Error("developer_owner_required");
        if (result.error || !result.data) throw new Error("developer_storage_unavailable");
        return developerJson(result.data);
      }
      if (params.has("members")) {
        if (params.size !== 1 || params.get("members") !== "1")
          throw new Error("developer_input_invalid");
        return membersEnabled ? await manageMembers("list", {}) : developerJson({ enabled: false });
      }
      if (params.has("trace") && params.size !== 1) throw new Error("developer_input_invalid");
      if (params.has("mcpProject")) {
        const { manageOwnerMcpConnections } = await import("./developer-mcp-connections.server");
        return developerJson(
          await manageOwnerMcpConnections(
            db,
            caller.userId,
            developerUuid(params.get("mcpProject")),
            "owner_list",
            {},
            request.signal,
          ),
        );
      }
      if (params.has("creditWallet")) {
        if (runtimeEnv("KOVA_DEVELOPER_CREDIT_LOTS_V2") !== "true")
          return developerJson({ enabled: false });
        const accountId = developerUuid(params.get("creditWallet"));
        const page = Number(params.get("creditPage") ?? 0);
        if (!Number.isSafeInteger(page) || page < 0 || page > 4000)
          throw new Error("developer_page_invalid");
        const wallet = await db
          .rpc("developer_credit_wallet_status_v2", {
            p_owner: caller.userId,
            p_account: accountId,
            p_offset: page * 25,
          })
          .abortSignal(AbortSignal.timeout(10000));
        if (wallet.error?.code === "42501") throw new Error("developer_owner_required");
        if (wallet.error) throw new Error("developer_storage_unavailable");
        return developerJson({ enabled: true, wallet: wallet.data, page });
      }
      const limitsPage = Number(params.get("limitsPage") ?? 0);
      const usagePage = Number(params.get("usagePage") ?? 0);
      const summaryRequested = params.get("usageSummary") === "1";
      const exportRequested = params.get("usageExport") === "1";
      if (summaryRequested && exportRequested) throw new Error("developer_input_invalid");
      if (
        [limitsPage, usagePage].some(
          (page) => !Number.isSafeInteger(page) || page < 0 || page > 10000,
        )
      )
        throw new Error("developer_page_invalid");
      const accountQuery = db.from("developer_account_owners");
      const accounts = await (
        archiveEnabled
          ? accountQuery.select("account_id,name,created_at,archived_at")
          : accountQuery.select("account_id,name,created_at")
      )
        .eq("owner_id", caller.userId)
        .order("created_at")
        .limit(10);
      if (accounts.error) throw new Error("developer_storage_unavailable");
      const ids = (accounts.data ?? []).map((row) => row.account_id);
      if (params.has("trace")) {
        const id = developerUuid(params.get("trace"));
        if (!ids.length) throw new Error("developer_request_not_found");
        const trace = await db
          .from("developer_api_requests")
          .select(
            "id,account_id,project_id,api_key_id,public_model,capability,currency,settlement_state,maximum_reserved_charge,final_customer_charge,created_at,dispatched_at,settled_at,terminal_outcome,authoritative_usage",
          )
          .in("account_id", ids)
          .eq("id", id)
          .range(0, 0)
          .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
        if (trace.error || !trace.data) throw new Error("developer_storage_unavailable");
        if (trace.data.length !== 1) throw new Error("developer_request_not_found");
        assertDeveloperUsageScope(trace.data, { accountIds: ids, requestId: id });
        const row = trace.data[0];
        const observedAt = new Date().toISOString();
        const since = new Date(Date.parse(observedAt) - 86400000).toISOString();
        let observations = db
          .from("developer_api_requests")
          .select("settlement_state")
          .eq("account_id", row.account_id)
          .eq("capability", row.capability);
        observations = row.project_id
          ? observations.eq("project_id", row.project_id)
          : observations.is("project_id", null);
        const recent = await observations
          .gte("created_at", since)
          .lte("created_at", observedAt)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(0, 100)
          .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
        if (recent.error || !recent.data) throw new Error("developer_storage_unavailable");
        return developerJson(developerRequestTrace(row, recent.data, observedAt));
      }
      let consumerCreditSharing = false;
      if (workspaceV2) {
        const preference = await db
          .from("developer_credit_sharing_preferences")
          .select("allow_consumer_usage")
          .eq("owner_id", caller.userId)
          .maybeSingle();
        if (preference.error) throw new Error("developer_storage_unavailable");
        consumerCreditSharing = preference.data?.allow_consumer_usage === true;
      }
      if (!ids.length)
        return developerJson({
          enabled: developerEnabled(),
          workspaceV2,
          organizationSettings,
          archiveEnabled,
          serviceAccountsEnabled,
          serviceAccounts: [],
          moderationEnabled: developerModerationEnabled(),
          transcriptionEnabled: developerTranscriptionEnabled(),
          speechEnabled: developerSpeechEnabled(),
          realtimeEnabled: developerRealtimeEnabled(),
          translationEnabled: developerTranslationEnabled(),
          mcpReadEnabled: (
            await import("./developer-mcp-connections.server")
          ).developerMcpReadEnabled(),
          decisionsEnabled: developerDecisionsEnabled(),
          analysisEnabled: developerAnalysisEnabled(),
          computerEnabled: developerComputerEnabled(),
          browserEnabled: developerBrowserEnabled(),
          consumerCreditSharing,
          accounts: [],
          projects: [],
          keys: [],
          limits: [],
          usage: [],
          balances: [],
          limitsPage,
          limitsHasMore: false,
          usagePage,
          usageHasMore: false,
          ...(summaryRequested
            ? { summary: summarizeDeveloperUsage([]), summaryReadAt: new Date().toISOString() }
            : {}),
          ...(exportRequested ? { exportRows: [], exportReadAt: new Date().toISOString() } : {}),
        });
      const usageAccount = params.get("usageAccount");
      const usageProject = params.get("usageProject");
      const usageKey = params.get("usageKey");
      const usageModel = params.get("usageModel");
      const usageService = params.get("usageService");
      const usageStatus = params.get("usageStatus");
      const dateBound = (key: string) => {
        const value = params.get(key);
        if (!value) return null;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("developer_input_invalid");
        const date = new Date(value + "T00:00:00.000Z");
        if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
          throw new Error("developer_input_invalid");
        return date;
      };
      const from = dateBound("usageFrom");
      const through = dateBound("usageThrough");
      if (from && through && from > through) throw new Error("developer_input_invalid");
      if (
        (summaryRequested || exportRequested) &&
        (!from || !through || +through - +from > 92 * 86400000)
      )
        throw new Error("developer_summary_range_invalid");
      if (usageAccount && !ids.includes(developerUuid(usageAccount)))
        throw new Error("developer_owner_required");
      if (usageProject) developerUuid(usageProject);
      if (usageKey) developerUuid(usageKey);
      if (usageModel && !/^[a-zA-Z0-9._:-]{1,100}$/.test(usageModel))
        throw new Error("developer_input_invalid");
      if (usageService && !/^[a-zA-Z0-9_-]{1,80}$/.test(usageService))
        throw new Error("developer_input_invalid");
      if (
        usageStatus &&
        ![
          "reserved",
          "dispatched",
          "settled",
          "uncertain",
          "reconciliation_required",
          "rejected",
        ].includes(usageStatus)
      )
        throw new Error("developer_input_invalid");
      const usageScope = {
        accountIds: usageAccount ? [usageAccount] : ids,
        projectId: usageProject || null,
        keyId: usageKey || null,
      };
      let usageQuery = db
        .from("developer_api_requests")
        .select(
          "id,account_id,project_id,api_key_id,public_model,capability,currency,settlement_state,maximum_reserved_charge,final_customer_charge,created_at,settled_at,authoritative_usage",
        )
        .in("account_id", ids);
      if (usageAccount) usageQuery = usageQuery.eq("account_id", usageAccount);
      if (usageProject) usageQuery = usageQuery.eq("project_id", usageProject);
      if (usageKey) usageQuery = usageQuery.eq("api_key_id", usageKey);
      if (usageModel) usageQuery = usageQuery.eq("public_model", usageModel);
      if (usageService) usageQuery = usageQuery.eq("capability", usageService);
      if (usageStatus) usageQuery = usageQuery.eq("settlement_state", usageStatus);
      if (from) usageQuery = usageQuery.gte("created_at", from.toISOString());
      if (through) {
        through.setUTCDate(through.getUTCDate() + 1);
        usageQuery = usageQuery.lt("created_at", through.toISOString());
      }
      if (summaryRequested || exportRequested) {
        // Fixed cutoff and stable ordering prevent new incoming requests from
        // moving the observed window. Settlement changes can still occur while
        // reading; the ledger remains the billing authority.
        const cutoff = new Date().toISOString();
        const batchSize = 250;
        const maximumRows = 5000;
        const history = [];
        const query = usageQuery
          .lte("created_at", cutoff)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false });
        for (let offset = 0; offset <= maximumRows; offset += batchSize) {
          request.signal.throwIfAborted();
          const page = await query
            .range(offset, offset + batchSize - 1)
            .abortSignal(AbortSignal.timeout(10000));
          if (page.error || !page.data) throw new Error("developer_storage_unavailable");
          if (history.length + page.data.length > maximumRows)
            throw new Error("developer_summary_range_too_large");
          history.push(...assertDeveloperUsageScope(page.data, usageScope));
          if (page.data.length < batchSize)
            return developerJson(
              exportRequested
                ? {
                    exportRows: history.map((row) => publicUsage(row, true)),
                    exportReadAt: cutoff,
                  }
                : {
                    summary: summarizeDeveloperUsage(history),
                    summaryReadAt: cutoff,
                  },
            );
        }
        throw new Error("developer_summary_range_too_large");
      }
      const serviceAccounts = serviceAccountsEnabled
        ? await db
            .from("developer_service_accounts_v1")
            .select("id,account_id,project_id,name,revoked_at")
            .in("account_id", ids)
            .order("created_at", { ascending: false })
            .limit(1000)
        : { data: [], error: null };
      if (serviceAccounts.error) throw new Error("developer_storage_unavailable");
      const rows = await Promise.all([
        db
          .from("developer_projects")
          .select("id,account_id,name" + (archiveEnabled ? ",archived_at" : ""))
          .in("account_id", ids)
          .limit(100),
        db
          .from("developer_billing_keys")
          .select(
            "id,account_id,project_id,name,secret_suffix,enabled,expires_at,revoked_at,capabilities" +
              (serviceAccountsEnabled ? ",service_account_id" : ""),
          )
          .in("account_id", ids)
          .is("revoked_at", null)
          .order("created_at", { ascending: false })
          .limit(1000),
        db
          .from("developer_billing_limits")
          .select("*")
          .in("account_id", ids)
          .order("account_id")
          .order("scope_type")
          .order("scope_id")
          .range(limitsPage * 100, limitsPage * 100 + 100),
        usageQuery
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(usagePage * 100, usagePage * 100 + 100),
        db
          .from("developer_credit_accounts")
          .select("id,organization_id,currency,available_amount,reserved_amount,suspended_at")
          .in("id", ids),
      ]);
      if (rows.some((row) => row.error)) throw new Error("developer_storage_unavailable");
      const usageRows = assertDeveloperUsageScope(rows[3].data, usageScope);
      return developerJson({
        enabled: developerEnabled(),
        workspaceV2,
        organizationSettings,
        archiveEnabled,
        serviceAccountsEnabled,
        serviceAccounts: serviceAccounts.data,
        moderationEnabled: developerModerationEnabled(),
        transcriptionEnabled: developerTranscriptionEnabled(),
        speechEnabled: developerSpeechEnabled(),
        realtimeEnabled: developerRealtimeEnabled(),
        translationEnabled: developerTranslationEnabled(),
        mcpReadEnabled: (
          await import("./developer-mcp-connections.server")
        ).developerMcpReadEnabled(),
        decisionsEnabled: developerDecisionsEnabled(),
        analysisEnabled: developerAnalysisEnabled(),
        computerEnabled: developerComputerEnabled(),
        browserEnabled: developerBrowserEnabled(),
        consumerCreditSharing,
        accounts: accounts.data,
        projects: rows[0].data,
        keys: rows[1].data,
        limits: rows[2].data?.slice(0, 100),
        limitsPage,
        limitsHasMore: (rows[2].data?.length ?? 0) > 100,
        usage: usageRows.slice(0, 100).map((row) => publicUsage(row, true)),
        usagePage,
        usageHasMore: (rows[3].data?.length ?? 0) > 100,
        balances: rows[4].data,
      });
    }
    const body = await readBoundedJsonObject(request, 8192);
    const operation = String(body.operation);
    if (operation === "grant_mcp_read" || operation === "revoke_mcp_read") {
      const { manageOwnerMcpConnections } = await import("./developer-mcp-connections.server");
      return developerJson(
        await manageOwnerMcpConnections(
          db,
          caller.userId,
          developerUuid(body.projectId),
          operation === "grant_mcp_read" ? "grant" : "revoke",
          body,
          request.signal,
        ),
      );
    }
    if (operation === "refresh_credit_wallet") {
      if (runtimeEnv("KOVA_DEVELOPER_CREDIT_LOTS_V2") !== "true")
        throw new Error("developer_workspace_upgrade_unavailable");
      const wallet = await db
        .rpc("developer_refresh_wallet_v2", {
          p_owner: caller.userId,
          p_account: developerUuid(body.accountId),
        })
        .abortSignal(AbortSignal.timeout(10000));
      if (wallet.error?.code === "42501") throw new Error("developer_owner_required");
      if (wallet.error?.message === "developer_credit_legacy_reconciliation_required")
        throw new Error("developer_credit_legacy_reconciliation_required");
      if (wallet.error) throw new Error("developer_storage_unavailable");
      return developerJson({ enabled: true, wallet: wallet.data, page: 0 });
    }
    if (operation === "create_service" || operation === "revoke_service") {
      if (!serviceAccountsEnabled) throw new Error("developer_workspace_upgrade_unavailable");
      const input =
        operation === "create_service"
          ? {
              accountId: developerUuid(body.accountId),
              projectId: developerUuid(body.projectId),
              name: body.name,
            }
          : {
              accountId: developerUuid(body.accountId),
              serviceAccountId: developerUuid(body.serviceAccountId),
            };
      const result = await db
        .rpc("manage_developer_service_v1", {
          p_owner: caller.userId,
          p_operation: operation,
          p_input: input,
        })
        .abortSignal(AbortSignal.timeout(10000));
      if (result.error?.code === "42501") throw new Error("developer_owner_required");
      if (result.error || !result.data) throw new Error("developer_change_unavailable");
      return developerJson(result.data);
    }
    if (operation === "manage_members") {
      const action = String(body.action);
      if (
        ![
          "invite",
          "set_role",
          "remove",
          "accept",
          "decline",
          "leave",
          "rename_member_project",
        ].includes(action)
      )
        throw new Error("developer_input_invalid");
      const input: Record<string, unknown> = { accountId: developerUuid(body.accountId) };
      if (["invite", "set_role", "remove"].includes(action))
        input.userId = developerUuid(body.userId);
      if (["invite", "set_role"].includes(action)) input.role = body.role;
      if (action === "rename_member_project")
        Object.assign(input, { projectId: developerUuid(body.projectId), name: body.name });
      return await manageMembers(action, input);
    }
    if (operation === "archive_workspace") {
      if (!archiveEnabled) throw new Error("developer_workspace_upgrade_unavailable");
      if (typeof body.archived !== "boolean") throw new Error("developer_input_invalid");
      const result = await db
        .rpc("manage_developer_archive_v1", {
          p_owner: caller.userId,
          p_account: developerUuid(body.accountId),
          p_project: body.projectId == null ? null : developerUuid(body.projectId),
          p_archive: body.archived,
        })
        .abortSignal(AbortSignal.timeout(10000));
      if (result.error?.message === "developer_workspace_archived")
        throw new Error("developer_workspace_archived");
      if (result.error?.code === "42501") throw new Error("developer_owner_required");
      if (result.error || !result.data) throw new Error("developer_change_unavailable");
      return developerJson(result.data);
    }
    if (operation === "set_content_retention") {
      if (runtimeEnv("KOVA_DEVELOPER_CONTENT_RETENTION_SCHEMA_READY") !== "true")
        throw new Error("developer_workspace_upgrade_unavailable");
      if (
        typeof body.days !== "number" ||
        !Number.isInteger(body.days) ||
        body.days < 1 ||
        body.days > 30
      )
        throw new Error("developer_input_invalid");
      return await manageSecurity("set_retention", {
        accountId: developerUuid(body.accountId),
        projectId: body.projectId == null ? null : developerUuid(body.projectId),
        days: body.days,
      });
    }
    if (operation === "set_security_policy") {
      if (
        typeof body.days !== "number" ||
        !Number.isInteger(body.days) ||
        body.days < 1 ||
        body.days > 90 ||
        typeof body.paused !== "boolean"
      )
        throw new Error("developer_input_invalid");
      return await manageSecurity("set_policy", {
        accountId: developerUuid(body.accountId),
        projectId: body.projectId == null ? null : developerUuid(body.projectId),
        days: body.days,
        paused: body.paused,
      });
    }
    if (operation === "rename_organization") {
      if (!organizationSettings) throw new Error("developer_workspace_upgrade_unavailable");
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.name.length > 80 ||
        Array.from(body.name).some(
          (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        )
      )
        throw new Error("developer_input_invalid");
      const result = await db
        .rpc("rename_developer_organization_v1", {
          p_owner: caller.userId,
          p_account: developerUuid(body.accountId),
          p_name: body.name.trim(),
        })
        .abortSignal(AbortSignal.timeout(10000));
      if (result.error?.code === "42501") throw new Error("developer_owner_required");
      if (result.error || !result.data) throw new Error("developer_change_unavailable");
      return developerJson(result.data);
    }
    let input: Record<string, unknown>;
    let secret: string | undefined;
    if (
      ["ensure_workspace", "create_project", "rename_project", "set_credit_sharing"].includes(
        operation,
      )
    ) {
      if (!workspaceV2) throw new Error("developer_workspace_upgrade_unavailable");
      if (operation === "set_credit_sharing" && typeof body.enabled !== "boolean")
        throw new Error("developer_input_invalid");
      const input =
        operation === "ensure_workspace"
          ? {}
          : operation === "set_credit_sharing"
            ? { enabled: body.enabled }
            : {
                accountId: developerUuid(body.accountId),
                projectId: developerUuid(body.projectId),
                name:
                  typeof body.name === "string" && body.name.trim() && body.name.length <= 80
                    ? body.name.trim()
                    : null,
              };
      if ("name" in input && !input.name) throw new Error("developer_input_invalid");
      const result = await db.rpc("manage_developer_workspace_v2", {
        p_owner: caller.userId,
        p_operation: operation,
        p_input: input,
      });
      if (result.error) {
        if (result.error.code === "42501") throw new Error("developer_owner_required");
        if (result.error.message === "developer_project_conflict")
          throw new Error("developer_project_conflict");
        throw new Error("developer_change_unavailable");
      }
      return developerJson(result.data);
    }
    if (operation === "create_account") {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.name.length > 80 ||
        typeof body.currency !== "string" ||
        !/^[A-Z]{3}$/.test(body.currency)
      )
        throw new Error("developer_input_invalid");
      input = { name: body.name.trim(), currency: body.currency };
    } else {
      input = { accountId: developerUuid(body.accountId) };
      if (operation === "revoke_key") input.keyId = developerUuid(body.keyId);
      else if (operation === "set_limits")
        Object.assign(input, {
          scope: body.scope,
          scopeId: body.scopeId ? developerUuid(body.scopeId) : null,
          limits: parseDeveloperLimits(body.limits),
        });
      else if (operation === "issue_key") {
        if (
          typeof body.name !== "string" ||
          !body.name.trim() ||
          body.name.length > 80 ||
          !Array.isArray(body.scopes) ||
          !body.scopes.length ||
          body.scopes.length > DEVELOPER_SCOPES.length ||
          body.scopes.some(
            (value) => typeof value !== "string" || !DEVELOPER_SCOPES.includes(value),
          ) ||
          new Set(body.scopes).size !== body.scopes.length ||
          (body.scopes.includes("moderation") && !developerModerationEnabled()) ||
          (body.scopes.includes("audio_transcription") && !developerTranscriptionEnabled()) ||
          (body.scopes.includes("audio_speech") && !developerSpeechEnabled()) ||
          (body.scopes.includes("realtime") && !developerRealtimeEnabled()) ||
          (body.scopes.includes("audio_translation") && !developerTranslationEnabled()) ||
          (body.scopes.includes("decisions") && !developerDecisionsEnabled()) ||
          (body.scopes.includes("file_analysis") && !developerAnalysisEnabled()) ||
          (body.scopes.includes("computer_use") && !developerComputerEnabled()) ||
          (body.scopes.includes("cloud_browser") && !developerBrowserEnabled()) ||
          (body.scopes.includes("mcp_read") &&
            !(await import("./developer-mcp-connections.server")).developerMcpReadEnabled())
        )
          throw new Error("developer_key_invalid");
        if (body.serviceAccountId) {
          if (!serviceAccountsEnabled) throw new Error("developer_workspace_upgrade_unavailable");
          input.serviceAccountId = developerUuid(body.serviceAccountId);
        }
        const lifetimeDays = body.lifetimeDays === undefined ? 89 : body.lifetimeDays;
        if (
          typeof lifetimeDays !== "number" ||
          !Number.isInteger(lifetimeDays) ||
          lifetimeDays < 1 ||
          lifetimeDays > 89
        )
          throw new Error("developer_input_invalid");
        const keyId = crypto.randomUUID();
        secret = `kova_${keyId}_${randomBytes(32).toString("base64url")}`;
        Object.assign(input, {
          keyId,
          projectId: developerUuid(body.projectId),
          name: body.name.trim(),
          digest: digest("key", secret),
          suffix: secret.slice(-6),
          scopes: [...new Set(body.scopes)],
          expiresAt: new Date(Date.now() + lifetimeDays * 86400000).toISOString(),
          limits:
            body.serviceAccountId && body.rotateKeyId ? null : parseDeveloperLimits(body.limits),
          rotateKeyId: body.rotateKeyId ? developerUuid(body.rotateKeyId) : null,
        });
      } else throw new Error("developer_operation_invalid");
    }
    const result = await db
      .rpc(
        serviceAccountsEnabled && ["issue_key", "revoke_key"].includes(operation)
          ? "manage_developer_service_v1"
          : "manage_developer_workspace",
        {
          p_owner: caller.userId,
          p_operation: operation,
          p_input: input,
        },
      )
      .abortSignal(AbortSignal.timeout(10000));
    if (result.error?.message === "developer_key_policy_denied")
      throw new Error("developer_key_policy_denied");
    if (result.error) throw new Error("developer_change_unavailable");
    return developerJson({ ...result.data, ...(secret ? { secret } : {}) });
  } catch (error) {
    return developerFailure(error);
  }
}
