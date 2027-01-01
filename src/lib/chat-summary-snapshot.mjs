import { withResponsePresentation } from "./spec400-response-preferences.mjs";
import { deriveTitle } from "./chat-store.ts";
import { boundedSummaryText } from "./chat-summary-text.mjs";
import { enqueueMemoryWrite } from "./memory-write-coordinator.mjs";

export { chatResponseError, cloudBrowserErrorKind, consumeChatSse } from "./chat-sse-client.mjs";

export function browserAddressReply(error) {
  if (error?.code !== "cloud_browser_url_required") return null;
  return {
    content: "Enter a public HTTPS address to open Cloud Browser.",
    activities: [
      {
        tool: "browser_open_request",
        label: "Choose a website to open",
        status: "done",
      },
    ],
  };
}

// Only a live chat request needs the stream dispatcher.
export function createHomeChatStreamReceiver({
  isCurrentRequest,
  receiveMemorySources,
  voiceRequest,
  updateAssistantMessage,
  normalizeResponseSources,
  markPendingImage,
  userKey,
  nextConvId,
  assistantMsg,
  getReplyLength,
  onVoiceReceipt,
  onConfirmation,
  onContent,
}) {
  return async (parsed) => {
    if (!isCurrentRequest()) {
      throw new DOMException("A newer chat request replaced this one.", "AbortError");
    }
    const delta = parsed.choices?.[0]?.delta;
    receiveMemorySources(delta);
    if (
      delta?.kind === "voice_model_receipt" &&
      typeof delta.receipt === "string" &&
      /^[A-Za-z0-9_-]{1,1800}\.[A-Za-z0-9_-]{43}$/u.test(delta.receipt)
    ) {
      onVoiceReceipt(delta.receipt);
      updateAssistantMessage((message) => ({
        ...message,
        voiceModelReceipt: delta.receipt,
      }));
    }
    voiceRequest?.onStream?.(delta);
    if (delta?.kind === "web_sources") {
      const sources = normalizeResponseSources(delta.sources);
      updateAssistantMessage((message) => ({
        ...message,
        ...(sources ? { sources } : {}),
      }));
    }
    if (delta?.kind === "image_pending") {
      markPendingImage();
    }

    if (delta?.kind === "activity" && delta?.label) {
      const { receiveMessageActivity } = await requestModule(
        "activity",
        () => import("./message-activity-list.mjs"),
      );
      if (!isCurrentRequest()) return;
      const appendActivity = receiveMessageActivity(delta, userKey, nextConvId, assistantMsg.id);
      // Remember how much reply text had arrived, so the step shows between paragraphs.
      const at = getReplyLength();
      updateAssistantMessage((message) => ({
        ...message,
        activities: appendActivity(message.activities).map((activity) =>
          activity.at === undefined ? { ...activity, at } : activity,
        ),
      }));
    }
    if (delta?.kind === "tool_confirm" && delta?.action_id) {
      onConfirmation();
      const confirmation = {
        actionId: String(delta.action_id),
        tool: String(delta.tool ?? ""),
        summary: String(delta.summary ?? "Confirm action"),
        argsPreview: delta.args_preview ?? {},
        status: "pending",
      };
      updateAssistantMessage((message) => {
        const pendingConfirms = message.pendingConfirms ?? [];
        if (pendingConfirms.some((item) => item.actionId === confirmation.actionId)) {
          return message;
        }
        return { ...message, pendingConfirms: [...pendingConfirms, confirmation] };
      }, false);
    }
    if (typeof delta?.content === "string" && delta.content) {
      onContent(delta.content);
    }
  };
}

// Keep request-only failure copy out of the home route.
export function homeChatFailureMessage(
  raw,
  category,
  sessionExpired,
  isSignedIn,
  canManualRetry,
  retryable,
  isNetwork,
) {
  return sessionExpired
    ? isSignedIn
      ? "Your session could not be verified. Sign in again to continue."
      : "Sign in is required for this request."
    : !canManualRetry
      ? raw
      : category === "rate_limit"
        ? "You're going a bit fast — try again in a moment."
        : category === "quota_exceeded"
          ? "You've hit your plan's limit. Try again later or upgrade."
          : category === "model_timeout"
            ? "The model took too long to respond. Tap retry."
            : category === "model_provider_failure"
              ? retryable === false
                ? raw
                : "KovaGPT is temporarily unavailable. Tap retry."
              : category === "streaming_interruption"
                ? "The connection dropped mid-response. Tap retry."
                : isNetwork
                  ? "Connection lost while generating a response. Check your internet and tap retry."
                  : raw;
}

async function digestMessages(messages) {
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      messages: messages.map(({ role, content }) => ({ role, content })),
    }),
  );
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function verifiedBase(messages, start, descriptor) {
  const count = descriptor?.completed_count;
  if (
    !descriptor ||
    descriptor.completed_start !== start ||
    !Number.isSafeInteger(count) ||
    count < 4 ||
    start + count > messages.length - 12 ||
    typeof descriptor.id !== "string"
  )
    return null;
  const digest = await digestMessages(messages.slice(start, start + count));
  return digest === descriptor.completed_digest
    ? { id: descriptor.id, start, count, digest }
    : null;
}

/** Hash the complete eligible prefix, but queue at most 88 new excerpts. */
export async function createChatSummarySnapshot(messages, memoryStartIndex = 0, descriptor = null) {
  if (
    !Array.isArray(messages) ||
    !Number.isSafeInteger(memoryStartIndex) ||
    memoryStartIndex < 0 ||
    memoryStartIndex > messages.length ||
    messages.length > 1000000
  )
    return null;
  const target = messages.length - 12 - memoryStartIndex;
  if (target < 4) return null;
  const base = await verifiedBase(messages, memoryStartIndex, descriptor);
  const baseCount = base?.count ?? 0;
  const count = Math.min(target, baseCount + 88);
  if (count <= baseCount) return null;
  const prefix = messages.slice(memoryStartIndex, memoryStartIndex + count);
  if (
    prefix.some(
      (message) =>
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string",
    )
  )
    return null;
  return {
    start: memoryStartIndex,
    count,
    digest: await digestMessages(prefix),
    messages: prefix
      .slice(baseCount)
      .map(({ role, content }) => ({ role, content: boundedSummaryText(content, 256) })),
    ...(base ? { baseCount, baseDigest: base.digest, baseId: base.id } : {}),
  };
}

export async function createMemoryWritePayload(active, descriptor = null) {
  if (!active || active.temporary || !Array.isArray(active.messages)) return null;
  const memoryStartIndex = active.memoryStartIndex ?? 0;
  if (
    !Number.isSafeInteger(memoryStartIndex) ||
    memoryStartIndex < 0 ||
    memoryStartIndex > active.messages.length
  )
    return null;
  const memoryMessages = active.messages.slice(memoryStartIndex);
  if (memoryMessages.length < 4) return null;
  const memoryTitle = deriveTitle(
    memoryMessages.find((message) => message.role === "user")?.content ?? "Saved chat",
  );
  return {
    chatId: active.id,
    title: memoryTitle.slice(0, 120),
    memoryEnabled: true,
    temporary: false,
    messages: memoryMessages
      .slice(-30)
      .map((message) => ({ role: message.role, content: message.content.slice(0, 2000) })),
    contextSummary: await createChatSummarySnapshot(active.messages, memoryStartIndex, descriptor),
  };
}

// Only module references survive a preload. Each send must still read the
// current account, settings, personality and voice preferences afresh.
const voiceImports = {};

// An import already in flight can finish before Firefox processes a second
// import() queued behind the first chat render. Retry a failed speculative
// load through the ordinary request path, including a failure during a send.
function requestModule(name, load) {
  return voiceImports[name]?.then((module) => module ?? load()) ?? load();
}

async function sessionFor(principal, dependencies) {
  const getSession =
    dependencies.getSession ??
    (async () => {
      const { supabase, getSupabaseClientConfigStatus } = await requestModule(
        "client",
        () => import("../integrations/supabase/client"),
      );
      if (!getSupabaseClientConfigStatus().configured) return { data: { session: null } };
      return supabase.auth.getSession();
    });
  const signal = dependencies.signal;
  signal?.throwIfAborted();
  let abort, timer;
  const canceled = new Promise((_, reject) => {
    abort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(
      () => reject(new DOMException("Session lookup timed out", "TimeoutError")),
      15000,
    );
  });
  let result;
  try {
    result = await Promise.race([getSession(), canceled]);
    signal?.throwIfAborted();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  const { data, error } = result;
  const session = data?.session;
  return !error && session?.user?.id === principal && session.access_token ? session : null;
}

async function descriptorFor(chatId, session, dependencies, timeoutMs = 5000) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(chatId) || !session)
    return { enabled: false, descriptor: null };
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = dependencies.signal ? AbortSignal.any([dependencies.signal, deadline]) : deadline;
  const response = await fetchForPrincipal(
    session.user.id,
    `/api/memory?contextChatId=${encodeURIComponent(chatId)}`,
    {
      signal,
    },
    dependencies,
  );
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("memory_descriptor_unavailable");
  }
  const value = await response.json();
  return value?.enabled === true ? value : { enabled: false, descriptor: null };
}

/** Keep a delayed snapshot and its token bound to the account that scheduled it. */
export async function writeMemoryForPrincipal(active, principal, dependencies = {}) {
  if (typeof principal !== "string" || !principal) return { continue: false };
  const session = await sessionFor(principal, dependencies);
  if (!session) return { continue: false };
  let memoryUpdated = false;
  if (
    dependencies.automaticMemory === true &&
    !active.temporary &&
    active.messages.length - (active.memoryStartIndex ?? 0) >= 2
  ) {
    dependencies.onNotes?.("running");
    const response = await fetchForPrincipal(
      principal,
      "/api/memory",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "update_conversation_notes",
          chatId: active.id,
          memoryEnabled: true,
          automaticMemory: true,
          temporary: false,
        }),
        signal: dependencies.signal,
      },
      dependencies,
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("memory_notes_write_failed");
    }
    const saved = await response.json();
    dependencies.onNotes?.(saved.saved ? "saved" : "unchanged");
    memoryUpdated = true;
    if (saved.saved && typeof window !== "undefined")
      window.dispatchEvent(new Event("kova-memory-sources-changed"));
  }
  if (dependencies.contextSummaries === false) return { continue: false, memoryUpdated };
  const state = await descriptorFor(active.id, session, dependencies);
  if (!state.enabled) return { continue: false };
  const payload = await createMemoryWritePayload(active, state.descriptor);
  if (!payload || dependencies.signal?.aborted) return { continue: false };
  const snapshot = payload.contextSummary;
  const unchanged =
    state.descriptor?.requested_digest === snapshot?.digest &&
    state.descriptor?.requested_start === snapshot?.start;
  const failed = unchanged && state.descriptor?.status === "failed";
  const needsMore = state.enabled && Boolean(snapshot) && !failed;
  if (unchanged) payload.contextSummary = null;
  if (!payload.contextSummary) return { continue: needsMore };
  const response = await fetchForPrincipal(
    principal,
    "/api/memory",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        contextOnly: true,
      }),
      signal: dependencies.signal,
    },
    dependencies,
  );
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("memory_write_failed");
  }
  await response.body?.cancel().catch(() => undefined);
  return { continue: needsMore };
}

/** Catch up incrementally while this conversation remains open and consented. */
export function startMemoryWrites(active, principal, automaticMemory = false) {
  const controller = new AbortController();
  let timer;
  let stopped = false;
  let failures = 0;
  const step = async () => {
    let more = false;
    try {
      const outcome = await enqueueMemoryWrite({
        principal,
        run: async () => {
          const result = await writeMemoryForPrincipal(active, principal, {
            signal: controller.signal,
            automaticMemory,
          });
          more = result.continue;
        },
      });
      if (outcome === "skipped") return;
      failures = 0;
    } catch {
      more = true;
      failures++;
    }
    if (!stopped && more)
      timer = setTimeout(step, Math.min(60000, 15000 * 2 ** Math.min(failures, 2)));
  };
  void step();
  return () => {
    stopped = true;
    clearTimeout(timer);
    controller.abort();
  };
}

export function scheduleMemoryWrites(active, principal, signal, automaticMemory = false) {
  if (
    signal.aborted ||
    active.temporary ||
    active.messages.length - (active.memoryStartIndex ?? 0) < 2
  )
    return;
  const last = active.messages.at(-1);
  if (
    last?.role !== "assistant" ||
    !last.content?.trim() ||
    last.generationStatus ||
    last.pendingImage
  )
    return;
  let cancel;
  const timer = setTimeout(() => {
    if (!signal.aborted) cancel = startMemoryWrites(active, principal, automaticMemory);
  }, 500);
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      cancel?.();
    },
    { once: true },
  );
}

export async function fetchForPrincipal(principal, input, init = {}, dependencies = {}) {
  // This transport is for these application APIs only, never external providers
  // or arbitrary URLs supplied by an imported document or custom Kova.
  const request = input instanceof Request ? input : null;
  const raw = request ? request.url : String(input);
  const origin = typeof window === "undefined" ? null : window.location.origin;
  if ((!origin && !raw.startsWith("/api/")) || raw.includes("\\"))
    throw new Error("Invalid application request destination.");
  const target = new URL(raw, origin ?? "https://kova.invalid");
  if (
    target.origin !== (origin ?? "https://kova.invalid") ||
    target.username ||
    target.password ||
    target.hash ||
    !/^\/api\/(?:chat|memory|kovas(?:\/directory)?|admin\/kovas)$/u.test(target.pathname)
  )
    throw new Error("Invalid application request destination.");
  const signal = init.signal ?? request?.signal ?? dependencies.signal;
  signal?.throwIfAborted();
  const headers = new Headers(init.headers ?? request?.headers);
  headers.delete("Authorization");
  headers.delete("X-Kova-Owner");
  if (principal) {
    const session = await sessionFor(principal, { ...dependencies, signal });
    if (!session) throw new DOMException("Account changed before request", "AbortError");
    headers.set("Authorization", `Bearer ${session.access_token}`);
    // The server compares this with the authoritative cookie account before
    // minting a data token. A newly set cookie cannot retarget an old request.
    headers.set("X-Kova-Owner", principal);
  }
  signal?.throwIfAborted();
  return (dependencies.fetchImpl ?? fetch)(input, {
    ...init,
    signal,
    credentials: principal ? "same-origin" : "omit",
    mode: "same-origin",
    redirect: "error",
    headers,
  });
}

/** Preserve the archive; only the bounded transport window is shortened. */
export async function createChatHistoryPayload(messages, memoryStartIndex = 0, options = {}) {
  const historyOffset = Math.max(0, messages.length - 100);
  const payload = { messages: messages.slice(historyOffset), historyOffset, memoryStartIndex };
  // With the complete prefix in the request, acceptChatSummary verifies
  // its digest on the server. Voice can skip a separate descriptor round trip.
  // Truncated history still needs the client's proof of the missing prefix.
  if (options.voice === true && historyOffset === 0) return payload;
  // A proof needs at least four messages before the twelve-message recent window.
  if (
    messages.length - memoryStartIndex < 16 ||
    options.temporary ||
    !options.memoryEnabled ||
    !options.principal ||
    !options.chatId
  )
    return payload;
  try {
    const session = await sessionFor(options.principal, options);
    const state = await descriptorFor(options.chatId, session, options, 2000);
    if (state.enabled) {
      const proof = await verifiedBase(messages, memoryStartIndex, state.descriptor);
      if (proof) payload.summaryProof = proof;
    }
  } catch {
    /* Recent chat remains usable if optional summary metadata is unavailable. */
  }
  return payload;
}

/** Build the optional profile only when the caller permits personalized context. */
export function chatRequestProfile(settings) {
  return {
    name: settings.displayName,
    pronouns: settings.preferredPronouns,
    email: settings.email,
    phone: settings.phone,
    address: [
      settings.addressLine1,
      settings.addressLine2,
      settings.city,
      settings.region,
      settings.postalCode,
      settings.country,
    ]
      .filter(Boolean)
      .join(", "),
    extraFacts: settings.extraFacts,
    customInstructions: settings.customInstructions,
    mood: settings.mood,
    responseLength: settings.responseLength,
    language: settings.language,
    rememberAcross: settings.rememberAcross,
    webSearch: settings.webSearch,
  };
}

export { withResponsePresentation } from "./spec400-response-preferences.mjs";

/**
 * Starts loading the modules a chat request needs on its first send, so a turn
 * that must answer quickly (live voice) does not wait on them one after another.
 */
export function preloadChatRequest({ voice = false } = {}) {
  const warm = (name, load) => {
    if (!voice) return load().catch(() => undefined);
    return (voiceImports[name] ??= load().catch(() => {
      delete voiceImports[name];
    }));
  };
  // Activity labels are only needed if the server actually sends one.
  // Slow or missing activity code must not hold back speech or authentication.
  const activity = warm("activity", () => import("./message-activity-list.mjs"));
  return Promise.all([
    warm("personality", () => import("../components/PersonalitySliders.tsx")),
    voice ? warm("preferences", () => import("./voice/preference.ts")) : null,
    warm("client", () => import("../integrations/supabase/client")),
    voice ? null : activity,
  ]).then(() => undefined);
}

export async function chatRequestUser(settings, cleanTemporaryChat, webSearch, owner, tier, voice) {
  if (cleanTemporaryChat)
    return {
      ...(voice ? { voice: true } : {}),
      user: webSearch === undefined ? undefined : { webSearch },
    };
  // These modules are independent. On a cold first turn, start both imports
  // together rather than adding a second chunk-load wait on the voice path.
  const personality = () => import("../components/PersonalitySliders.tsx");
  const [{ loadPersonality, personalityToInstruction }, voicePreferences] = await Promise.all([
    voice ? requestModule("personality", personality) : personality(),
    voice ? requestModule("preferences", () => import("./voice/preference.ts")) : null,
  ]);
  if (voicePreferences) settings = voicePreferences.applyLiveVoiceReply(settings, owner);
  return {
    voice: voice || undefined,
    user: withResponsePresentation(
      chatRequestProfile(webSearch === undefined ? settings : { ...settings, webSearch }),
      settings,
    ),
    personality: personalityToInstruction(loadPersonality(owner), owner, tier) || undefined,
  };
}

export { completedChatReply } from "./response-followups.mjs";

export function chatRequestHeaders(requestId, messageId, voiceRequest) {
  return {
    "Content-Type": "application/json",
    "Idempotency-Key": requestId,
    "X-Kova-Assistant-Message-Id": messageId,
    // A recorded opening the live voice answer starts with (validated server-side).
    ...(typeof voiceRequest?.openingId === "string" &&
    /^starter-\d{2}$/u.test(voiceRequest.openingId)
      ? { "X-Kova-Voice-Opening": voiceRequest.openingId }
      : {}),
  };
}
