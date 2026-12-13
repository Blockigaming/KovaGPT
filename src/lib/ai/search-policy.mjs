// Only public factual queries should automatically leave the conversation.
export const SEARCH_TRIGGER =
  /\b(today|tonight|yesterday|tomorrow|this (week|month|year)|last (week|month|year)|latest|recent|recently|news|currently|right now|now|price|prices|cost|stock|stocks|score|scores|weather|forecast|who won|who is winning|update|updates|breaking|release|released|launch|launched|version|trending|happening|live|election|results|availability|specifications|reviews|rumors|rumours|leaks|recall|outage|schedule|standings|regulations)\b/i;

export function webSearchOptOut(value) {
  return (
    typeof value === "string" &&
    /\b(?:no (?:live |web |online )?(?:search|browsing)|offline only|use (?:only )?(?:your|existing) knowledge|(?:don't|do not|never|without)\s+(?:use|using|run|running|perform|performing|search|searching|browse|browsing|look up|looking up)(?:\s+(?:the|a|live|web|online|internet|external|sources?)){0,5}\b)/i.test(
      value,
    )
  );
}

export function isExplicitWebSearchRequest(value) {
  return (
    typeof value === "string" &&
    !webSearchOptOut(value) &&
    /\b(?:use|run|perform|do)\s+(?:a\s+)?(?:live\s+)?web\s+search\b|\bsearch\s+(?:the\s+)?(?:live\s+)?(?:web|internet|online)\b|\b(?:look\s+up|find)\b[^.!?\n]{0,180}\b(?:online|on the (?:web|internet))\b|^(?:please\s+)?(?:look up|research)\s+\S/i.test(
      value.trim(),
    )
  );
}

export function shouldAutoResearch(value, preference) {
  if (typeof value !== "string" || preference === false || webSearchOptOut(value)) return false;
  const query = value.trim();
  if (!query || query.length > 300 || /[\r\n]/u.test(query)) return false;
  // Do not send personal context, secrets, code, quoted drafts, or file contents
  // to an external search provider merely because a time-sensitive word occurs.
  if (
    /\b(?:my|mine|our|password|passcode|secret|credential|api[_ -]?key|access[_ -]?token|private key|social security|medical record|account number|home address|school address)\b/i.test(
      query,
    ) ||
    /https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[\x60{}<>]|(?:^|\s)--[\w-]+(?:=|\s)|\b(?:sk|ghp|gho|github_pat)_[\w-]+/i.test(
      query,
    )
  )
    return false;
  if (isExplicitWebSearchRequest(query)) return true;
  if (
    /^(?:hi|hello|hey|thanks|thank you|ok(?:ay)?|yes|no|good (?:morning|afternoon|evening)|stop|continue|got it)[!?. ]*$/i.test(
      query,
    ) ||
    /^(?:please\s+)?(?:write|draft|rewrite|summari[sz]e|translate|edit|proofread|format|brainstorm|compose|roleplay|imagine|pretend|create|draw|generate|code|implement|debug|calculate|compute|define)\b/i.test(
      query,
    ) ||
    /^(?:(?:what is|what's)\s+)?[-+]?\d+(?:\.\d+)?(?:\s*[+*/x×÷-]\s*[-+]?\d+(?:\.\d+)?)+\s*[?!.]?$/i.test(
      query,
    )
  )
    return false;
  if (SEARCH_TRIGGER.test(query)) return true;
  if (
    /^(?:tell me about|what do (?:we|you) know about|who (?:is|are|was|were)|what happened|when (?:is|will|does|did|was)|where (?:is|are|can|did)|how much does|compare)\b/i.test(
      query,
    )
  )
    return true;
  // A short product, game, company, person, or version name is often an
  // implicit lookup. Recognize the shape rather than hard-coding game titles.
  const topic = /^(?:what (?:is|are)\s+|what's\s+)?(.+?)[?.!]*$/i.exec(query)?.[1] ?? "";
  return (
    topic.length <= 80 &&
    topic.split(/\s+/u).length <= 6 &&
    /^[\p{L}\p{N}][\p{L}\p{N} .&'’+/-]*$/u.test(topic) &&
    (/\p{L}[\p{L} -]*\d/u.test(topic) ||
      /\b[A-Z]{2,}\b/u.test(topic) ||
      /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/u.test(topic) ||
      /\b(?:iphone|ipad|macbook|playstation|xbox|android|windows|openai|chatgpt|tesla|nintendo|samsung)\b/i.test(
        topic,
      ))
  );
}

const RESEARCH_PROFILES = Object.freeze({
  instant: { limit: 4, timeoutMs: 8_000, perspectives: [] },
  thinking: { limit: 6, timeoutMs: 10_000, perspectives: [] },
  high: { limit: 8, timeoutMs: 12_000, perspectives: ["official sources and primary evidence"] },
  extra_high: {
    limit: 10,
    timeoutMs: 14_000,
    perspectives: ["independent reporting, primary sources and conflicting claims"],
  },
  max: {
    limit: 12,
    timeoutMs: 17_000,
    perspectives: [
      "official sources and primary evidence",
      "independent reporting and corrections",
    ],
  },
  ultra: {
    limit: 16,
    timeoutMs: 18_000,
    perspectives: [
      "official sources and primary evidence",
      "independent reporting and corrections",
      "conflicting claims, uncertainty and evidence gaps",
    ],
  },
});

/** Use only the server-authorized effort. Each perspective is a bounded search. */
export function webResearchPlan(mode, value) {
  const profile = Object.hasOwn(RESEARCH_PROFILES, mode)
    ? RESEARCH_PROFILES[mode]
    : RESEARCH_PROFILES.instant;
  const query = typeof value === "string" ? value.trim().slice(0, 300) : "";
  const queries = query
    ? [
        query,
        ...profile.perspectives.map(
          (perspective) => query.slice(0, 300 - perspective.length - 2) + ": " + perspective,
        ),
      ]
    : [];
  return {
    queries,
    limit: profile.limit,
    perQueryLimit: Math.min(8, Math.ceil(profile.limit / Math.max(1, queries.length)) + 2),
    timeoutMs: profile.timeoutMs,
  };
}

/** Keep provider diagnostics useful without logging prompts or raw error bodies. */
export function classifySearchProviderError(error) {
  const allowedCodes = new Set([
    "invalid_api_key",
    "insufficient_quota",
    "rate_limit_exceeded",
    "model_not_found",
    "permission_denied",
    "invalid_request_error",
    "unsupported_model",
    "search_budget_exhausted",
    "search_budget_unavailable",
    "openai_not_configured",
    "generation_disabled",
    "operator_mode_active",
    "incomplete_provider_response",
    "search_not_completed",
    "provider_cleanup_unconfirmed",
  ]);
  const status = error && typeof error === "object" ? error.status : undefined;
  const code = error && typeof error === "object" ? (error.code ?? error.message) : undefined;
  return {
    status: Number.isInteger(status) && status >= 400 && status <= 599 ? status : null,
    code: allowedCodes.has(code) ? code : "provider_error",
  };
}
