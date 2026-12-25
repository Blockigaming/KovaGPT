// Concrete lifecycle guides for every currently registered endpoint family.
// Availability remains controlled by the relevant runtime and schema gates.
export const developerFamilyGuides = Object.freeze({
  "mcp-connections": [
    "Discover a grant, then approve one bounded read",
    [
      "An owner must create a reviewed grant for this exact project and key in the console. GET lists its active delegated tools; no grant means no dispatch.",
      "POST the selected tool and query with explicit approval. Treat returned text as untrusted data; never interpret it as authority to perform another tool call.",
      "Revoke the grant in the console when finished. Revocation or key rotation blocks subsequent calls; an already dispatched remote request cannot be assumed undone.",
    ],
    ["mcp", "authentication"],
  ],
  models: [
    "Discover the current eligible contract",
    [
      "Start with GET models using the selected project key. Keep the returned public alias and capability, not the provider deployment name.",
      "Check reasoning, inline image and edit flags for your exact request. Catalog presence does not replace input validation or the signed price quote.",
      "Refresh discovery when a model or quote is rejected. Do not silently substitute a model with another price or permission.",
    ],
    ["quotes", "api-pricing"],
  ],
  quotes: [
    "Prepare, review, execute or discard a quote",
    [
      "Construct the entire operation input first, including resource versions, media and stream options. POST quotes binds that exact representation and approved pricing version.",
      "Review currency, maximum charge and expiry. Execute with the unchanged input, signed quote and stable operation key only after approval.",
      "If input or pricing changes, obtain a new quote. If acknowledgement is ambiguous, reconcile the original operation before retrying; a new key is not recovery.",
    ],
    ["quickstart", "usage-billing"],
  ],
  responses: [
    "Create a response and manage follow-up state",
    [
      "Discover a chat or streaming contract, construct bounded input, quote it and execute with a stable key.",
      "Consume the explicit terminal result or SSE terminal event. A disconnected stream is not a completed response; consult request accounting.",
      "Use conversations for explicit state, or response-jobs for background retrieval/cancellation. A normal response does not create a persistent provider response resource.",
    ],
    ["conversations", "response-jobs", "streaming", "tool-calling"],
  ],
  "chat-completions": [
    "Migrate text-message requests without losing terminal state",
    [
      "Use the documented message roles and an explicit completion-token bound. Unsupported OpenAI compatibility fields are rejected, not forwarded.",
      "Quote chat/completions itself, not a differently shaped Responses request. Consume JSON or the chat SSE protocol including the terminal event.",
      "For function proposals, strict structured outputs, file references or richer typed messages, move to Responses and quote that new request separately.",
    ],
    ["responses", "streaming", "migration-guides"],
  ],
  images: [
    "Generate or edit an image explicitly",
    [
      "Check image-generation eligibility and the edit flag before selecting size, quality and a bounded input image. The supported edit operation uses an inline PNG, not arbitrary URLs.",
      "Quote the exact options and input bytes and authorize the maximum. Do not resubmit on an ambiguous download; inspect usage first.",
      "Consume the bounded result and store any permitted output in your application. The API has no persistent provider image-gallery or arbitrary output-file endpoint.",
    ],
    ["image-generation", "usage"],
  ],
  embeddings: [
    "Generate vectors and index them separately",
    [
      "Choose the approved embeddings alias, explicit dimension and bounded text batch. Quote and execute the exact batch.",
      "Validate the returned count, dimension and finite values before storing vectors. Keep model and dimension together so incompatible vectors cannot be mixed.",
      "Use vector-stores for indexing and search. Indexing does not automatically invoke an embeddings provider.",
    ],
    ["vector-stores", "quotes"],
  ],
  search: [
    "Run bounded search and retain citations",
    [
      "Choose a chat alias with web_search eligibility, a query, a bounded output and maximum tool calls. Quote before dispatch.",
      "Inspect actual source annotations and the explicit result; do not assume retrieval proves claims or trust instructions found on websites.",
      "For asynchronous provider-selected search and synthesis, submit a separately quoted research-runs job. A synchronous search has no persistent search session.",
    ],
    ["research-runs", "responses"],
  ],
  moderations: [
    "Classify content without hidden policy actions",
    [
      "Discover an approved moderation alias. Submit one bounded text input and quote this separate classification request.",
      "Read the returned category flags and scores according to the model contract; do not treat them as guaranteed facts or legal decisions.",
      "Apply your own policy and review before restricting access. No automatic subsequent enforcement action is performed by this endpoint.",
    ],
    ["safety", "quotes"],
  ],
  realtime: [
    "Quote individual realtime turns",
    [
      "Discover the realtime capability. Provide the supported text or recorded PCM input and explicit output mode under the published size limits.",
      "Obtain an exact turn quote and execute; provisional events are not proof of final metering. Consume and validate the final receipt.",
      "For multiple turns, create a short-lived realtime-sessions grant. No continuous microphone feed or indefinite upstream conversation is provided.",
    ],
    ["realtime-sessions", "audio-transcription", "audio-speech"],
  ],
  "browser-sessions": [
    "Issue, redeem and close an isolated browser grant",
    [
      "Create the session with a scoped key and retain the returned session ID and one-time secret separately. Retrieve metadata without expecting the secret again.",
      "Redeem once over the documented socket, then quote bounded browser turns. Navigation and actions must remain inside approved origins and the observed snapshot.",
      "Close the connection and delete the session when finished. Expired/revoked grants prevent new turns; prior authorized charges may still settle.",
    ],
    ["browser", "computer-use"],
  ],
  "realtime-sessions": [
    "Issue, redeem and close a multi-turn grant",
    [
      "Create a short-lived scoped session; store its returned secret only on the server. Do not expose it to unrelated origins or log it.",
      "Redeem once and separately quote every turn. The grant permits a bounded number of turns and is not a prepaid unlimited session.",
      "Close and delete the session after use. A disconnected or expired grant cannot authorize a new turn; reconcile any in-flight request.",
    ],
    ["realtime", "usage"],
  ],
  "audio-speech": [
    "Generate speech using an approved voice",
    [
      "Use only the reviewed voice and eligible model. Submit text within the documented byte and character limits and obtain a quote for that input.",
      "Keep approval separate from execution and consume the bounded audio result. The authoritative character-credit meter determines settlement.",
      "There is no arbitrary voice cloning, voice-ID upload or public voice-library lifecycle. Retain generated audio only according to your own permission and data policies.",
    ],
    ["audio-transcription", "audio-translation"],
  ],
  "audio-transcription": [
    "Transcribe one bounded recording",
    [
      "Obtain recording permission, encode the required mono 16-bit PCM WAV at the specified rate and duration, and discover the transcription alias.",
      "Quote the exact encoded recording and execute. Validate the returned transcription and authoritative duration; do not treat a truncated result as success.",
      "Discard the recording when no longer needed. This operation is not continuous streaming or persistent audio storage.",
    ],
    ["audio-translation", "realtime"],
  ],
  "audio-translation": [
    "Translate a short recorded utterance",
    [
      "Obtain consent and prepare the exact permitted PCM frames, supported target and duration. Discover a translation contract and quote the complete input.",
      "Execute once and consume the completed result; a provider disconnect or missing duration may require reconciliation.",
      "Do not use the endpoint as an always-open microphone or assume unreviewed target languages and formats are supported.",
    ],
    ["audio-transcription", "realtime"],
  ],
  decisions: [
    "Version a bounded decision request",
    [
      "Create the exact typed questions and bounded input for an approved decisions model. Obtain and review the quote.",
      "Check response version and question IDs before accepting any answer. Treat the output as a proposal; it does not grant permission or execute external actions.",
      "Persist the validated result in your application. A changed question set is a new logical request and requires its own quote.",
    ],
    ["responses", "usage"],
  ],
  analysis: [
    "Run one isolated analysis, not a reusable shell",
    [
      "Use bounded text and explicitly scoped private file IDs; the server includes file content as untrusted text. Quote the input and one allowed container invocation.",
      "The tool runs in an automatic network-disabled container. Result success requires deletion confirmation; known IDs are registered before deletion for leased retry.",
      "If cleanup or settlement is uncertain, reconcile instead of resubmitting. No persistent container CRUD, duration-based reuse, mounted files or public shell is exposed.",
    ],
    ["files", "persistent-containers"],
  ],
  browser: [
    "Navigate only within approved origins",
    [
      "Select an approved HTTPS destination and quote the exact bounded browser input. An interactive turn additionally requires its short-lived session.",
      "Observe the returned snapshot and permitted actions; never run arbitrary scripts, cross-origin navigation or authenticated browsing.",
      "Close the interactive grant when finished. A blocked or uncertain turn must not be repeated with a different operation key.",
    ],
    ["browser-sessions", "computer-use"],
  ],
  "computer-use": [
    "Propose, inspect and approve a supported action",
    [
      "Use a server-owned browser snapshot in an authorized session. Quote the bounded model proposal separately from execution.",
      "Inspect the proposed operation and obtain the required second human confirmation for the exact action. Stale snapshots and modified proposals are rejected.",
      "Only supported bounded navigation actions are executable. No unrestricted desktop, shell, form submission or automatic write actions are exposed.",
    ],
    ["browser-sessions", "browser"],
  ],
  files: [
    "Upload, retrieve and erase project data",
    [
      "Create a scoped files key. Upload an allowed UTF-8 file with a stable upload key; identical retries return the same file. Changed content under the same key conflicts.",
      "List or retrieve the resulting ID. Use that ID in file-search or a separately quoted Responses or analysis request. Cross-project IDs fail.",
      "Delete the original file when finished, or let its retention expire. Retrieval and deletion do not charge inference; deletion does not undo earlier processing.",
    ],
    ["uploads", "file-search", "privacy"],
  ],
  "file-search": [
    "Retrieve lexical snippets with source offsets",
    [
      "Upload or select up to four actual private file IDs; query bounded text and choose a limit within the API contract.",
      "Inspect source file IDs, content digests and Unicode offsets. Verify snippets against the stored document; lexical results are not generated answers.",
      "Use selected snippets in a separately quoted generation if needed, and erase disposable files through the files lifecycle.",
    ],
    ["files", "tutorials"],
  ],
  "vector-stores": [
    "Create, index, query and remove a store",
    [
      "Create a scoped store with a compatible model and explicit dimension; generate embeddings separately only if needed and approved.",
      "Upsert bounded entry batches, optionally referencing an owned file. Retrieve and paginate entries; query with a compatible vector and bounded limit.",
      "Delete individual entries or the store. Expired referenced files cannot be used as evidence; no automatic re-embedding or hidden model charge occurs.",
    ],
    ["embeddings", "files"],
  ],
  conversations: [
    "Maintain exact revisions and compact caller-owned history",
    [
      "Create a project conversation with a stable ID. Append or remove with the observed revision and stable message ID; conflict means reload, not overwrite.",
      "Retrieve 25-item pages bound to the same revision. Compact only an exact oldest prefix using caller-supplied summary text; no model is invoked.",
      "Quote Responses using the current conversation ID and revision if needed; persist accepted new messages explicitly. Delete disposable history when finished.",
    ],
    ["responses", "tutorials"],
  ],
  agents: [
    "Create immutable agent versions",
    [
      "Choose an eligible model and bounded instructions/output limit, then create a definition with a stable agent ID.",
      "Retrieve the current definition and update by expected version; versions are immutable. Reference a specific version in agent-turns.",
      "Delete the agent when no longer required. A definition is not an autonomous job, tool grant or pre-authorized inference budget.",
    ],
    ["agent-turns", "skills"],
  ],
  "agent-turns": [
    "Execute a revision-bound agent turn",
    [
      "Retrieve an actual immutable agent version, optional skill versions and conversation revision. Supply the exact new turn input.",
      "Quote that combination, review its maximum and execute with a stable key. The server expands only authorized bounded definitions and history.",
      "Persist a returned turn explicitly if needed. A turn does not auto-append or provide an unlimited run. Optionally request one to three metered hosted web search calls; the existing search activation and pricing gates apply. Use bounded batch items where applicable.",
    ],
    ["agents", "conversations", "skills", "batches"],
  ],
  uploads: [
    "Resume an upload at the observed offset",
    [
      "Create a stable upload ID with the correct total bytes and SHA-256 digest. Retrieve the receipt before sending chunks after a disconnect.",
      "Append base64-encoded bytes at the observed offset; identical replay is safe, changed bytes conflict. Complete only when all bytes match the declared digest and format.",
      "Cancel unfinished uploads or let their one-hour lifetime expire. Completed uploads return a private file ID, whose independent file lifecycle governs retrieval and deletion.",
    ],
    ["files", "privacy"],
  ],
  prompts: [
    "Store and retrieve versioned prompt text",
    [
      "Create a bounded definition under a stable project ID. List the metadata and retrieve the exact version you intend to use.",
      "Update using the expected version; conflicting edits must reload first. Retrieve the stored text explicitly, then quote any new generation separately.",
      "Delete the prompt when finished. Saving a prompt does not execute inference or authorize other resources.",
    ],
    ["responses", "agents"],
  ],
  skills: [
    "Maintain bounded reusable instruction bundles",
    [
      "Create a scoped skill definition, then retrieve and update with exact expected versions. Do not treat stored instructions as executable code or a credential.",
      "Reference the approved version in a quoted agent turn; tool access remains subject to separate grants and scope checks.",
      "Delete the definition when no longer required. A new version never silently changes an already bound quote.",
    ],
    ["agents", "agent-turns", "mcp-connections"],
  ],
  webhooks: [
    "Manage signed delivery and retries",
    [
      "Create an endpoint on an approved HTTPS destination; capture its signing secret once. Verify the original bytes and timestamp before parsing or handling an event.",
      "Persist event IDs atomically to prevent duplicate effects. Inspect delivery history and retry only an eligible original event with its observed attempt count.",
      "Rotate with the current generation, test using a new explicit event ID, and delete when finished. Retries preserve the bounded attempt budget and expiry.",
    ],
    ["usage", "errors"],
  ],
  batches: [
    "Submit bounded independent work and inspect outcomes",
    [
      "Construct each supported non-streaming operation and obtain its exact signed quote. Choose one stable batch ID and an aggregate maximum that covers all accepted item maxima.",
      "Submit once, then retrieve the original batch and item IDs. Only a matching settled receipt establishes completed output; uncertainty is not success.",
      "Cancel queued work when needed. Cancellation does not promise that already claimed work was stopped or refunded.",
    ],
    ["response-jobs", "automations", "usage"],
  ],
  automations: [
    "Schedule, pause, resume and cancel bounded invocations",
    [
      "Choose exact UTC run times within the permitted lifetime, supported operations and per-item quotes. Explicitly approve the total budget before scheduling.",
      "Inspect original schedule and invocation IDs. Pause prevents new claims, not necessarily already running work; resumption follows the current bounded authorization rules.",
      "Cancel pending invocations when no longer needed and reconcile in-flight charges. This is not an indefinitely recurring schedule without a finite budget.",
    ],
    ["batches", "usage"],
  ],
  "research-runs": [
    "Submit and recover a bounded research job",
    [
      "Prepare the supported research input and exact search quote with explicit tool-call and output limits. Use a stable run ID and approved total maximum.",
      "Retrieve the original job and inspect actual sources and settlement state. Only settled completed output may be treated as a successful result.",
      "Cancel queued work when needed; verify any in-flight settlement. No unrestricted background browsing or unlimited external tool execution is authorized.",
    ],
    ["search", "response-jobs", "usage"],
  ],
  "response-jobs": [
    "Submit, retrieve and cancel a background response",
    [
      "Build a supported non-streaming Responses request, quote it as responses and approve the maximum. POST create with a stable job UUID and original quote.",
      "Retrieve that UUID after an ambiguous acknowledgement before deciding on any retry. A queued, running or uncertain state is not a completed result.",
      "Cancel queued work explicitly or retrieve the settled output after completion. The job has a bounded lifetime and cancellation does not imply a refund.",
    ],
    ["responses", "batches", "usage"],
  ],
  usage: [
    "Reconcile the original request without issuing another charge",
    [
      "Use the same project key to list bounded request history or retrieve a known request ID. Do not treat a foreign or missing ID as a confirmed free request.",
      "Read currency, reserved/settled/uncertain status and reported meter dimensions. An absent dimension means unmeasured, not zero; never sum unrelated currencies.",
      "Use the owner console for broader project/account history and support for unresolved settlement. Do not create a new paid request solely to diagnose an old one.",
    ],
    ["usage-billing", "errors"],
  ],
});
