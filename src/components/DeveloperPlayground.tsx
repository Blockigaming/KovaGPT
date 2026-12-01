import {
  connectRealtimeSession,
  connectBrowserSession,
  type RealtimeSession,
  type BrowserSession,
  type BrowserAction,
} from "../../sdk/javascript/realtime.mjs";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { resourceConsoleKey } from "@/lib/pricing/developer-resource-console.mjs";
import { createDeveloperPlaygroundStream } from "@/lib/pricing/developer-playground-stream.mjs";
import {
  developerPlaygroundAgentInput,
  developerPlaygroundExamples,
  parseDeveloperPlaygroundOptions,
} from "@/lib/pricing/developer-playground-options.mjs";

type Operation =
  | "responses"
  | "agent-turns"
  | "streaming"
  | "images"
  | "embeddings"
  | "moderations"
  | "search"
  | "audio/transcriptions"
  | "audio/translations"
  | "audio/speech"
  | "analysis"
  | "browser"
  | "realtime";
type Model = {
  id: string;
  capability: string;
  reasoningEfforts: string[];
  inlineImageInput: boolean;
  imageEdits: boolean;
  webSearch: boolean;
};
type Quote = {
  quoteToken: string;
  currency: string;
  maximumCharge: number;
  expiresAt: number;
  requestBody: string;
  requestKey: string;
  operation: Operation;
};

const capability: Record<Operation, string> = {
  responses: "chat",
  "agent-turns": "chat",
  streaming: "streaming",
  images: "image_generation",
  embeddings: "embeddings",
  moderations: "moderation",
  "audio/transcriptions": "audio_transcription",
  "audio/translations": "audio_translation",
  "audio/speech": "audio_speech",
  search: "chat",
  analysis: "file_analysis",
  browser: "cloud_browser",
  realtime: "realtime",
};

function eligibleModel(item: Model, operation: Operation) {
  return item.capability === capability[operation] && (operation !== "search" || item.webSearch);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function safeError(value: unknown, status: number) {
  const code = record(record(value).error).code;
  return typeof code === "string" && /^developer_[a-z_]+$/.test(code)
    ? code.replaceAll("_", " ")
    : `API request failed (${status}).`;
}

export function DeveloperPlayground({ enabled, keyIds }: { enabled: boolean; keyIds: string[] }) {
  const [key, setKey] = useState("");
  const [models, setModels] = useState<Model[]>([]);
  const [operation, setOperation] = useState<Operation>("responses");
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("");
  const [agentFields, setAgentFields] = useState({
    agentId: "",
    version: "1",
    conversationId: "",
    revision: "0",
    skills: "",
    webSearchCalls: "",
  });
  const [maxOutput, setMaxOutput] = useState("256");
  const realtimeSession = useRef<RealtimeSession | BrowserSession | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [browserView, setBrowserView] = useState<{
    snapshot_id: string;
    screenshot: string;
    url: string;
  } | null>(null);
  const [browserPoint, setBrowserPoint] = useState<{ x: number; y: number } | null>(null);
  const [browserNext, setBrowserNext] = useState("");
  const [browserActionPending, setBrowserActionPending] = useState(false);
  const [computerModel, setComputerModel] = useState("");
  const [computerTask, setComputerTask] = useState("");
  const [computerQuote, setComputerQuote] = useState<{
    snapshotId: string;
    token: string;
    currency: string;
    maximumCharge: number;
    expiresAt: number;
  } | null>(null);
  const [computerProposal, setComputerProposal] = useState<{
    snapshotId: string;
    action: BrowserAction | null;
    text: string;
  } | null>(null);
  const [computerPending, setComputerPending] = useState(false);
  const currentSnapshot = useRef("");
  const [translationLanguage, setTranslationLanguage] = useState("en");
  const [realtimeOutput, setRealtimeOutput] = useState<"text" | "audio">("text");
  const [realtimeInput, setRealtimeInput] = useState<"text" | "audio">("text");
  const [maxSearchCalls, setMaxSearchCalls] = useState("1");
  const [analysisFileIds, setAnalysisFileIds] = useState("");
  const [effort, setEffort] = useState("");
  const [advanced, setAdvanced] = useState("");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState("1024x1024");
  const [quality, setQuality] = useState("medium");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [output, setOutput] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [audio, setAudio] = useState<string | null>(null);
  const [dispatched, setDispatched] = useState(false);
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const token = resourceConsoleKey(key, keyIds);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
      realtimeSession.current?.close();
    };
  }, []);

  useEffect(() => {
    if (enabled && token) return;
    active.current?.abort();
    realtimeSession.current?.close();
    realtimeSession.current = null;
    setSessionId("");
    setQuote(null);
    setModels([]);
    setModel("");
    setOutput("");
    setImages([]);
    setAudio(null);
    setBrowserView(null);
    setBrowserPoint(null);
    setComputerQuote(null);
    setComputerProposal(null);
  }, [enabled, token]);

  const submitBrowserAction = (
    action: BrowserAction,
    source: "browser" | "computer" = "browser",
  ) => {
    const session = realtimeSession.current;
    if (!browserView || !session || !("act" in session) || browserActionPending || computerPending)
      return;
    try {
      session.act({ snapshot_id: browserView.snapshot_id, approved: true, source, action });
      setBrowserActionPending(true);
    } catch {
      setError("Browser session unavailable. Check Logs before retrying.");
    }
  };
  const clearComputer = () => {
    setComputerQuote(null);
    setComputerProposal(null);
    setComputerPending(false);
  };
  const quoteComputer = () => {
    const session = realtimeSession.current;
    if (!browserView || !session || !("quoteComputer" in session) || computerPending) return;
    try {
      clearComputer();
      session.quoteComputer({
        snapshot_id: browserView.snapshot_id,
        model: computerModel,
        input: computerTask,
        max_output_tokens: 512,
      });
      setComputerPending(true);
    } catch {
      setError("Computer proposal quote unavailable.");
    }
  };
  const proposeComputer = () => {
    const session = realtimeSession.current;
    if (
      !computerQuote ||
      !browserView ||
      computerQuote.snapshotId !== browserView.snapshot_id ||
      computerQuote.expiresAt <= Date.now() ||
      !session ||
      !("proposeComputer" in session) ||
      computerPending
    )
      return;
    try {
      session.proposeComputer({
        snapshot_id: computerQuote.snapshotId,
        approved: true,
        quote_token: computerQuote.token,
        request_key: crypto.randomUUID(),
      });
      setComputerQuote(null);
      setComputerPending(true);
    } catch {
      setError("Computer proposal unavailable. Check Logs before retrying.");
    }
  };
  const resetQuote = () => {
    currentSnapshot.current = "";
    clearComputer();
    setQuote(null);
    setOutput("");
    setImages([]);
    setAudio(null);
    setBrowserView(null);
    setBrowserPoint(null);
    setBrowserActionPending(false);
    setError("");
  };

  const fetchRequest = async (
    path: "models" | "quotes" | "realtime-sessions" | "browser-sessions" | Operation,
    controller: AbortController,
    body?: string,
    headers?: Record<string, string>,
  ) => {
    const endpoint = path === "streaming" ? "responses" : path;
    const response = await fetch(`/api/v1/${endpoint}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      body,
    });
    if (!response.ok) {
      const value: unknown = await response.json().catch(() => null);
      throw new Error(safeError(value, response.status));
    }
    return response;
  };

  const request = async (
    path: "models" | "quotes" | "realtime-sessions" | "browser-sessions" | Operation,
    controller: AbortController,
    body?: string,
    headers?: Record<string, string>,
  ): Promise<unknown> => (await fetchRequest(path, controller, body, headers)).json();

  const perform = async (action: (controller: AbortController) => Promise<void>) => {
    if (active.current || !enabled || !token) return;
    const controller = new AbortController();
    active.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 120_000);
    setBusy(true);
    setError("");
    try {
      await action(controller);
    } catch (cause) {
      if (mounted.current) {
        setError(
          controller.signal.aborted
            ? "Request canceled or timed out. If you submitted a paid request, check Logs before trying again."
            : cause instanceof Error
              ? cause.message
              : "API request could not be completed.",
        );
      }
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) active.current = null;
      if (mounted.current) setBusy(false);
    }
  };

  const loadModels = () =>
    perform(async (controller) => {
      resetQuote();
      setModel("");
      setModels([]);
      setEffort("");
      setAdvanced("");
      setMediaFile(null);
      if (mediaInput.current) mediaInput.current.value = "";
      const result = record(await request("models", controller));
      const catalog = Array.isArray(result.data)
        ? result.data.flatMap((entry): Model[] => {
            const row = record(entry);
            return typeof row.id === "string" && typeof row.capability === "string"
              ? [
                  {
                    id: row.id,
                    capability: row.capability,
                    inlineImageInput: row.inline_image_input === true,
                    imageEdits: row.image_edits === true,
                    webSearch: row.web_search === true,
                    reasoningEfforts: Array.isArray(row.reasoning_efforts)
                      ? row.reasoning_efforts.filter(
                          (effort): effort is string =>
                            typeof effort === "string" &&
                            ["none", "minimal", "low", "medium", "high", "xhigh"].includes(effort),
                        )
                      : [],
                  },
                ]
              : [];
          })
        : [];
      if (!mounted.current || controller.signal.aborted) return;
      setModels(catalog);
      setModel(catalog.find((item) => eligibleModel(item, operation))?.id ?? "");
      if (!catalog.length) setError("No approved models are available for this key.");
    });

  const eligible = models.filter((item) => eligibleModel(item, operation));
  const selectedModel = eligible.find((item) => item.id === model);
  const efforts = selectedModel?.reasoningEfforts ?? [];
  const textOperation = operation === "responses" || operation === "streaming";
  const acceptsImage = textOperation && selectedModel?.inlineImageInput === true;
  const acceptsEdit = operation === "images" && selectedModel?.imageEdits === true;
  const acceptsAudio =
    operation === "audio/transcriptions" ||
    operation === "audio/translations" ||
    (operation === "realtime" && realtimeInput === "audio");
  const getQuote = () =>
    perform(async (controller) => {
      resetQuote();
      const extra = textOperation ? parseDeveloperPlaygroundOptions(advanced) : {};
      let responseInput: string | Record<string, unknown>[] = prompt;
      let sourceImage: string | undefined;
      let sourceAudio: string | undefined;
      if ((acceptsImage || acceptsEdit) && mediaFile) {
        if (mediaFile.type !== "image/png" || mediaFile.size < 1 || mediaFile.size > 32768)
          throw new Error("Select a PNG image of up to 32 KiB.");
        const bytes = new Uint8Array(await mediaFile.arrayBuffer());
        const dataUrl = "data:image/png;base64," + btoa(String.fromCharCode(...bytes));
        if (acceptsEdit) sourceImage = dataUrl;
        else
          responseInput = [
            {
              role: "user",
              content: [
                { type: "input_text", text: prompt },
                { type: "input_image", image_url: dataUrl, detail: "low" },
              ],
            },
          ];
      }
      if (acceptsAudio && (operation === "realtime" || operation === "audio/translations")) {
        const translation = operation === "audio/translations";
        if (
          !mediaFile ||
          mediaFile.size < (translation ? 9600 : 4800) ||
          mediaFile.size > (translation ? 480000 : 240000) ||
          mediaFile.size % (translation ? 9600 : 2) !== 0
        )
          throw new Error(
            translation
              ? "Select raw PCM16 mono audio at 24 kHz (0.2–10 seconds in 200 ms frames)."
              : "Select raw PCM16 mono audio at 24 kHz (0.1–5 seconds).",
          );
        const bytes = new Uint8Array(await mediaFile.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 16384)
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
        sourceAudio = btoa(binary);
      } else if (acceptsAudio) {
        if (!mediaFile || mediaFile.size < 3244 || mediaFile.size > 640044)
          throw new Error("Select a WAV recording of 0.1–20 seconds (16 kHz mono PCM).");
        const bytes = new Uint8Array(await mediaFile.arrayBuffer());
        // Chunking avoids argument-count limits for larger audio recordings.
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 16384)
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
        sourceAudio = "data:audio/wav;base64," + btoa(binary);
      }
      const input = textOperation
        ? {
            model,
            input: responseInput,
            max_output_tokens: Number(maxOutput),
            stream: operation === "streaming",
            ...extra,
            ...(effort && efforts.includes(effort) ? { reasoning: { effort } } : {}),
          }
        : operation === "images"
          ? { model, prompt, size, quality, n: 1, ...(sourceImage ? { image: sourceImage } : {}) }
          : operation === "search"
            ? {
                model,
                query: prompt,
                max_output_tokens: Number(maxOutput),
                max_tool_calls: Number(maxSearchCalls),
              }
            : operation === "realtime"
              ? {
                  model,
                  ...(acceptsAudio ? { audio: sourceAudio } : { input: prompt }),
                  output_modality: realtimeOutput,
                  max_output_tokens: Number(maxOutput),
                }
              : operation === "audio/translations"
                ? { model, audio: sourceAudio, target_language: translationLanguage }
                : acceptsAudio
                  ? { model, audio: sourceAudio }
                  : operation === "audio/speech"
                    ? { model, input: prompt, voice: "default", response_format: "mp3" }
                    : operation === "analysis"
                      ? {
                          model,
                          input: prompt,
                          max_output_tokens: Number(maxOutput),
                          ...(analysisFileIds.trim()
                            ? { file_ids: analysisFileIds.trim().split(/[\s,]+/) }
                            : {}),
                        }
                      : operation === "browser"
                        ? (() => {
                            const [url, ...navigate] = prompt
                              .split(/\r?\n/)
                              .map((value) => value.trim())
                              .filter(Boolean);
                            if (sessionId && navigate.length)
                              throw new Error("Interactive sessions accept one initial URL.");
                            return {
                              model,
                              url,
                              ...(sessionId
                                ? { interactive: true }
                                : navigate.length
                                  ? { navigate }
                                  : {}),
                            };
                          })()
                        : { model, input: prompt };
      const requestInput =
        operation === "agent-turns"
          ? developerPlaygroundAgentInput({ ...agentFields, prompt })
          : input;
      const requestBody = JSON.stringify(requestInput);
      const apiOperation = operation === "streaming" ? "responses" : operation;
      const quoteBody = JSON.stringify({ operation: apiOperation, input: requestInput });
      const session = ["realtime", "browser"].includes(operation) ? realtimeSession.current : null;
      if (session?.closed) throw new Error("Realtime session expired. Open a new session.");
      const closeOnAbort = () => session?.close();
      controller.signal.addEventListener("abort", closeOnAbort, { once: true });
      let result: Record<string, unknown>;
      try {
        result = record(
          session
            ? await session.quote(requestInput)
            : await request("quotes", controller, quoteBody),
        );
      } finally {
        controller.signal.removeEventListener("abort", closeOnAbort);
      }
      if (
        typeof result.quoteToken !== "string" ||
        typeof result.currency !== "string" ||
        !/^[A-Z]{3}$/.test(result.currency) ||
        typeof result.maximumCharge !== "number" ||
        !Number.isFinite(result.maximumCharge) ||
        result.maximumCharge < 0 ||
        typeof result.expiresAt !== "number" ||
        result.expiresAt <= Date.now()
      )
        throw new Error("The server did not return a valid price quote.");
      if (!mounted.current || controller.signal.aborted) return;
      setQuote({
        quoteToken: result.quoteToken,
        currency: result.currency,
        maximumCharge: result.maximumCharge,
        expiresAt: result.expiresAt,
        operation,
        requestBody,
        requestKey: crypto.randomUUID(),
      });
    });

  const run = () => {
    const accepted = quote;
    if (!accepted || dispatched || busy || !enabled || !token) return;
    if (accepted.expiresAt <= Date.now()) {
      setQuote(null);
      setError("Quote expired. Request a new quote.");
      return;
    }
    setDispatched(true);
    setQuote(null);
    void perform(async (controller) => {
      const headers = {
        "X-Kova-Quote": accepted.quoteToken,
        "Idempotency-Key": accepted.requestKey,
      };
      if (accepted.operation === "streaming") {
        const body = accepted.requestBody;
        const response = await fetchRequest("streaming", controller, body, headers);
        const isStream = response.headers.get("content-type")?.includes("text/event-stream");
        if (!response.body || !isStream) {
          throw new Error("Expected a response stream. Check Logs before retrying.");
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        const parser = createDeveloperPlaygroundStream();
        try {
          for (;;) {
            controller.signal.throwIfAborted();
            const next = await reader.read();
            if (next.done) break;
            const text = parser.push(decoder.decode(next.value, { stream: true }));
            if (mounted.current && !controller.signal.aborted) setOutput(text);
          }
          controller.signal.throwIfAborted();
          parser.push(decoder.decode());
          const result = parser.finish();
          if (mounted.current) {
            setOutput(result.output || "No text output.");
            if (result.status === "incomplete")
              setError("Response incomplete. Check Logs for usage and settlement.");
          }
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
        return;
      }
      const session = ["realtime", "browser"].includes(accepted.operation)
        ? realtimeSession.current
        : null;
      if (session?.closed) throw new Error("Realtime session expired. Open a new session.");
      let result: unknown;
      if (session && !session.closed) {
        let preview = "";
        const cancel = () => session.close();
        controller.signal.addEventListener("abort", cancel, { once: true });
        try {
          result = await session.execute(JSON.parse(accepted.requestBody), {
            quoteToken: accepted.quoteToken,
            requestKey: accepted.requestKey,
            onEvent: (event) => {
              if (mounted.current && accepted.operation === "browser") {
                if (
                  event.type === "turn.delta" &&
                  event.kind === "browser.snapshot" &&
                  typeof event.snapshot_id === "string" &&
                  typeof event.url === "string" &&
                  typeof event.screenshot === "string" &&
                  /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(event.screenshot) &&
                  event.screenshot.length <= 350000
                ) {
                  currentSnapshot.current = event.snapshot_id;
                  clearComputer();
                  setBrowserView({
                    snapshot_id: event.snapshot_id,
                    url: event.url,
                    screenshot: event.screenshot,
                  });
                  setBrowserPoint(null);
                  setBrowserActionPending(false);
                }
                if (
                  event.type === "turn.computer_quoted" &&
                  event.snapshot_id === currentSnapshot.current
                ) {
                  const q = record(event.result);
                  if (
                    typeof q.quoteToken === "string" &&
                    typeof q.currency === "string" &&
                    typeof q.maximumCharge === "number" &&
                    typeof q.expiresAt === "number" &&
                    q.expiresAt > Date.now()
                  ) {
                    setComputerQuote({
                      snapshotId: currentSnapshot.current,
                      token: q.quoteToken,
                      currency: q.currency,
                      maximumCharge: q.maximumCharge,
                      expiresAt: q.expiresAt,
                    });
                  }
                  setComputerPending(false);
                }
                if (
                  event.type === "turn.computer_proposed" &&
                  event.snapshot_id === currentSnapshot.current
                ) {
                  const p = record(event.result);
                  setComputerProposal({
                    snapshotId: currentSnapshot.current,
                    action:
                      p.status === "proposed" && p.action ? (p.action as BrowserAction) : null,
                    text: typeof p.text === "string" ? p.text : "No supported action proposed.",
                  });
                  setComputerPending(false);
                }
                if (event.type === "turn.computer_rejected") {
                  clearComputer();
                  setError("Computer request rejected or uncertain. Check Logs before retrying.");
                }
                if (event.type === "turn.action_rejected") {
                  setBrowserActionPending(false);
                  setError("Browser action rejected by session policy.");
                }
              }
              if (
                event.type === "turn.delta" &&
                event.kind === "text" &&
                typeof event.delta === "string"
              ) {
                preview += event.delta;
                if (mounted.current) setOutput(preview);
              }
            },
          });
        } finally {
          controller.signal.removeEventListener("abort", cancel);
          if (accepted.operation === "browser") {
            session.close();
            realtimeSession.current = null;
            if (mounted.current) {
              setSessionId("");
              currentSnapshot.current = "";
              clearComputer();
              setBrowserView(null);
              setBrowserActionPending(false);
            }
          }
        }
      } else result = await request(accepted.operation, controller, accepted.requestBody, headers);
      if (!mounted.current || controller.signal.aborted) return;
      if (accepted.operation === "realtime" || accepted.operation === "audio/translations") {
        const value = record(result);
        if (!["completed", "incomplete"].includes(String(value.status)))
          throw new Error("Realtime response did not complete. Check Logs before retrying.");
        if (typeof value.audio === "string") {
          if (
            value.format !== "pcm16" ||
            value.sample_rate !== 24000 ||
            value.audio.length > 1280000 ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(value.audio)
          )
            throw new Error("Invalid Realtime audio. Check Logs before retrying.");
          const raw = atob(value.audio);
          if (!raw.length || raw.length % 2 !== 0) throw new Error("Invalid Realtime audio.");
          const wave = new Uint8Array(44 + raw.length);
          const view = new DataView(wave.buffer);
          const put = (offset: number, text: string) => {
            for (let i = 0; i < text.length; i++) wave[offset + i] = text.charCodeAt(i);
          };
          put(0, "RIFF");
          view.setUint32(4, 36 + raw.length, true);
          put(8, "WAVEfmt ");
          view.setUint32(16, 16, true);
          view.setUint16(20, 1, true);
          view.setUint16(22, 1, true);
          view.setUint32(24, 24000, true);
          view.setUint32(28, 48000, true);
          view.setUint16(32, 2, true);
          view.setUint16(34, 16, true);
          put(36, "data");
          view.setUint32(40, raw.length, true);
          for (let i = 0; i < raw.length; i++) wave[44 + i] = raw.charCodeAt(i);
          let binary = "";
          for (let offset = 0; offset < wave.length; offset += 16384)
            binary += String.fromCharCode(...wave.subarray(offset, offset + 16384));
          setAudio(`data:audio/wav;base64,${btoa(binary)}`);
          setOutput(
            typeof value.transcript === "string"
              ? value.transcript
              : typeof value.text === "string"
                ? value.text
                : "AI-generated audio.",
          );
        } else setOutput(typeof value.text === "string" ? value.text : "No text output.");
        if (value.status === "incomplete")
          setError("Response incomplete. Check Logs for settlement.");
      } else if (accepted.operation === "audio/speech") {
        const encoded = record(result).audio;
        if (
          typeof encoded !== "string" ||
          encoded.length > 2796204 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
        )
          throw new Error("Invalid speech result. Check Logs before retrying.");
        setAudio(`data:audio/mpeg;base64,${encoded}`);
        setOutput("AI-generated speech. Review usage in Logs.");
      } else if (accepted.operation === "images") {
        const data = record(result).data;
        const previews = Array.isArray(data)
          ? data.flatMap((item): string[] => {
              const encoded = record(item).b64_json;
              return typeof encoded === "string" &&
                encoded.length <= 30_000_000 &&
                /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) &&
                encoded.startsWith("iVBOR")
                ? [`data:image/png;base64,${encoded}`]
                : [];
            })
          : [];
        setImages(previews);
        setOutput(
          previews.length
            ? "Image generation completed."
            : "Image response received. This playground only previews PNG image data; use your server integration for other response formats.",
        );
      } else if (accepted.operation === "browser") {
        const snapshot = record(record(result).result);
        const image = snapshot.screenshot;
        if (
          typeof image === "string" &&
          image.length <= 350000 &&
          /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)
        )
          setImages([image]);
        setOutput(
          [snapshot.url, snapshot.title, snapshot.text]
            .filter((v) => typeof v === "string")
            .join("\n\n") || "Browser session completed.",
        );
      } else {
        setOutput(JSON.stringify(result, null, 2));
      }
    });
  };

  return (
    <section className="min-w-0 space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Playground</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Test approved text, image, audio and embedding models with your scoped API key. Every paid
          run requires a fresh signed quote and explicit confirmation.
        </p>
      </header>
      {!enabled && (
        <p role="status" className="rounded-lg border border-border p-3 text-sm">
          Paid API execution is not enabled.
        </p>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-5 rounded-[var(--kova-radius-panel)] border border-border p-4">
          <label className="block space-y-1 text-sm">
            <span>API key</span>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              disabled={busy || !enabled}
              value={key}
              onChange={(event) => {
                realtimeSession.current?.close();
                realtimeSession.current = null;
                setSessionId("");
                setKey(event.target.value);
                setAgentFields({
                  agentId: "",
                  version: "1",
                  conversationId: "",
                  revision: "0",
                  skills: "",
                  webSearchCalls: "",
                });
                setModels([]);
                setModel("");
                setEffort("");
                setAdvanced("");
                setMediaFile(null);
                if (mediaInput.current) mediaInput.current.value = "";
                setDispatched(false);
                resetQuote();
              }}
              placeholder="kova_…"
            />
          </label>
          {key && !token && (
            <p role="alert" className="text-sm">
              Use an active API key belonging to this project.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            The key is held only in this mounted playground. Never paste it into a third-party
            website or application.
          </p>
          <Button
            variant="outline"
            disabled={!enabled || busy || !token}
            onClick={() => void loadModels()}
          >
            Load available models
          </Button>
          <label className="block space-y-1 text-sm">
            <span>Service</span>
            <select
              aria-label="Service"
              className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
              value={operation}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value as Operation;
                if (next !== operation) {
                  realtimeSession.current?.close();
                  realtimeSession.current = null;
                  setSessionId("");
                }
                setOperation(next);
                setModel(models.find((item) => eligibleModel(item, next))?.id ?? "");
                setEffort("");
                setAdvanced("");
                setMediaFile(null);
                if (mediaInput.current) mediaInput.current.value = "";
                setDispatched(false);
                resetQuote();
              }}
            >
              <option value="responses">Text responses</option>
              <option value="agent-turns">Versioned agent turn</option>
              <option value="streaming">Streaming responses</option>
              <option value="images">Images</option>
              <option value="embeddings">Embeddings</option>
              <option value="moderations">Moderation</option>
              <option value="search">Web search</option>
              <option value="analysis">Isolated code analysis</option>
              <option value="browser">Cloud Browser navigation</option>
              <option value="audio/speech">Speech generation</option>
              <option value="realtime">Native Realtime turn</option>
              <option value="audio/transcriptions">Audio transcription</option>
              <option value="audio/translations">Native audio translation</option>
            </select>
          </label>
          <div className="space-y-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                const example = developerPlaygroundExamples[operation];
                if (!example) return;
                realtimeSession.current?.close();
                realtimeSession.current = null;
                setSessionId("");
                setPrompt(example.prompt);
                setMaxOutput("128");
                setMaxSearchCalls("1");
                setEffort("");
                setAdvanced("");
                setAnalysisFileIds("");
                setMediaFile(null);
                if (mediaInput.current) mediaInput.current.value = "";
                setRealtimeInput("text");
                setRealtimeOutput("text");
                setSize("1024x1024");
                setQuality("medium");
                setDispatched(false);
                resetQuote();
              }}
            >
              Load example input
            </Button>
            {developerPlaygroundExamples[operation]?.prerequisite && (
              <p className="text-xs text-muted-foreground">
                {developerPlaygroundExamples[operation].prerequisite}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Examples only prepare fields. Select an eligible model or agent, get a quote, and
              confirm before execution.
            </p>
          </div>
          {operation === "agent-turns" ? (
            <fieldset className="space-y-3 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">Scoped agent and conversation</legend>
              <p className="text-xs text-muted-foreground">
                Create or inspect agents and conversations in their resource views first. The
                selected immutable agent version determines the model and output limit. Each turn is
                quoted separately and never automatically appends to the conversation.
              </p>
              {(
                [
                  ["agentId", "Agent ID"],
                  ["version", "Agent version"],
                  ["conversationId", "Conversation ID (optional)"],
                  ["revision", "Current conversation revision"],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="block space-y-1 text-sm">
                  <span>{label}</span>
                  <Input
                    value={agentFields[field]}
                    disabled={busy || (field === "revision" && !agentFields.conversationId.trim())}
                    maxLength={field === "agentId" || field === "conversationId" ? 36 : 3}
                    onChange={(event) => {
                      setAgentFields((old) => ({ ...old, [field]: event.target.value }));
                      setDispatched(false);
                      resetQuote();
                    }}
                  />
                </label>
              ))}
              <label className="block space-y-1 text-sm">
                <span>Versioned skill references (optional JSON array)</span>
                <Textarea
                  value={agentFields.skills}
                  disabled={busy}
                  rows={3}
                  maxLength={1024}
                  placeholder='[{"id":"…","version":1}]'
                  onChange={(event) => {
                    setAgentFields((old) => ({ ...old, skills: event.target.value }));
                    setDispatched(false);
                    resetQuote();
                  }}
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span>Hosted web search (optional)</span>
                <select
                  className="block min-h-11 w-full rounded-full border border-input bg-background px-4 text-base md:text-sm"
                  value={agentFields.webSearchCalls}
                  disabled={busy}
                  onChange={(event) => {
                    setAgentFields((old) => ({ ...old, webSearchCalls: event.target.value }));
                    setDispatched(false);
                    resetQuote();
                  }}
                >
                  <option value="">Disabled</option>
                  <option value="1">At most 1 search call</option>
                  <option value="2">At most 2 search calls</option>
                  <option value="3">At most 3 search calls</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  Requires an enabled hosted search provider and an approved agent model price.
                </p>
              </label>
            </fieldset>
          ) : (
            <label className="block space-y-1 text-sm">
              <span>Model</span>
              <select
                aria-label="Model"
                className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                value={model}
                disabled={busy}
                onChange={(event) => {
                  setModel(event.target.value);
                  setEffort("");
                  setAdvanced("");
                  setMediaFile(null);
                  if (mediaInput.current) mediaInput.current.value = "";
                  setDispatched(false);
                  resetQuote();
                }}
              >
                <option value="">Select an available model</option>
                {eligible.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
              </select>
            </label>
          )}
          {operation === "realtime" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span>Realtime input</span>
                <select
                  className="block min-h-11 w-full rounded-full border border-input bg-background px-4"
                  value={realtimeInput}
                  disabled={busy}
                  onChange={(event) => {
                    setRealtimeInput(event.target.value as "text" | "audio");
                    setMediaFile(null);
                    setDispatched(false);
                    resetQuote();
                  }}
                >
                  <option value="text">Text</option>
                  <option value="audio">Recorded PCM16 audio</option>
                </select>
              </label>
              <label className="block space-y-1 text-sm">
                <span>Realtime output</span>
                <select
                  className="block min-h-11 w-full rounded-full border border-input bg-background px-4"
                  value={realtimeOutput}
                  disabled={busy}
                  onChange={(event) => {
                    setRealtimeOutput(event.target.value as "text" | "audio");
                    setDispatched(false);
                    resetQuote();
                  }}
                >
                  <option value="text">Text</option>
                  <option value="audio">AI-generated speech</option>
                </select>
              </label>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Each turn requires its own quote and explicit payment confirmation. Open an optional
                five-minute session for up to eight independent turns with streamed events. No
                continuous microphone access.
              </p>
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <Button
                  variant="outline"
                  disabled={busy || !token}
                  onClick={() => {
                    realtimeSession.current?.close();
                    realtimeSession.current = null;
                    setSessionId("");
                    resetQuote();
                    setDispatched(false);
                    void perform(async (controller) => {
                      const grant = await request(
                        "realtime-sessions",
                        controller,
                        JSON.stringify({ origin: window.location.origin }),
                      );
                      const session = await connectRealtimeSession(grant, {
                        baseURL: window.location.origin,
                        signal: controller.signal,
                      });
                      realtimeSession.current = session;
                      setSessionId(session.id);
                    });
                  }}
                >
                  Open Realtime session
                </Button>
                {sessionId && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      realtimeSession.current?.close();
                      realtimeSession.current = null;
                      setSessionId("");
                      resetQuote();
                      setDispatched(false);
                    }}
                  >
                    Close session
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {sessionId
                  ? "Session opened. If it expires, open a new session."
                  : "Request-scoped mode"}
              </p>
            </div>
          )}
          {operation === "browser" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Open an optional one-use interactive session. Each navigation or viewport action
                requires confirmation; same-origin read-only sites only.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={busy || !token}
                  onClick={() => {
                    realtimeSession.current?.close();
                    realtimeSession.current = null;
                    setSessionId("");
                    resetQuote();
                    setDispatched(false);
                    void perform(async (controller) => {
                      const grant = await request(
                        "browser-sessions",
                        controller,
                        JSON.stringify({ origin: window.location.origin }),
                      );
                      const session = await connectBrowserSession(grant, {
                        baseURL: window.location.origin,
                        signal: controller.signal,
                      });
                      realtimeSession.current = session;
                      setSessionId(session.id);
                    });
                  }}
                >
                  Open interactive Browser
                </Button>
                {sessionId && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      realtimeSession.current?.close();
                      realtimeSession.current = null;
                      setSessionId("");
                      resetQuote();
                      setDispatched(false);
                    }}
                  >
                    Close session
                  </Button>
                )}
              </div>
              {sessionId && (
                <p className="text-xs text-muted-foreground">
                  Session opened. Enter one starting HTTPS URL and confirm the quote.
                </p>
              )}
            </div>
          )}
          {!acceptsAudio && (
            <label className="block space-y-1 text-sm">
              <span>
                {operation === "images"
                  ? "Image prompt"
                  : operation === "search"
                    ? "Search query"
                    : operation === "browser"
                      ? "Approved HTTPS pages (one per line, up to three on the same origin)"
                      : "Input"}
              </span>
              <Textarea
                rows={6}
                className="w-full min-w-0 resize-y"
                disabled={busy}
                value={prompt}
                onChange={(event) => {
                  setPrompt(event.target.value);
                  setDispatched(false);
                  resetQuote();
                }}
              />
            </label>
          )}
          {operation === "audio/translations" && (
            <label className="block space-y-1 text-sm">
              <span>Target language</span>
              <select
                value={translationLanguage}
                disabled={busy}
                onChange={(event) => {
                  setTranslationLanguage(event.target.value);
                  setDispatched(false);
                  resetQuote();
                }}
                className="w-full rounded-md border bg-background p-2"
              >
                {Object.entries({
                  en: "English",
                  es: "Spanish",
                  fr: "French",
                  de: "German",
                  it: "Italian",
                  pt: "Portuguese",
                  ja: "Japanese",
                  ko: "Korean",
                  zh: "Chinese",
                }).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {acceptsAudio && (
            <label className="block min-w-0 space-y-1 text-sm">
              <span>
                {operation === "realtime"
                  ? "Raw PCM16 recording (24 kHz mono, 0.1–5 seconds)"
                  : operation === "audio/translations"
                    ? "Raw PCM16 (24 kHz mono, 0.2–10 seconds, exact 200 ms frames)"
                    : "WAV recording (16 kHz mono PCM, 0.1–20 seconds)"}
              </span>
              <Input
                ref={mediaInput}
                type="file"
                accept={
                  operation === "realtime" || operation === "audio/translations"
                    ? ".pcm,.raw"
                    : ".wav,audio/wav,audio/x-wav"
                }
                disabled={busy}
                onChange={(event) => {
                  setMediaFile(event.target.files?.[0] ?? null);
                  setDispatched(false);
                  resetQuote();
                }}
              />
              <p className="text-xs text-muted-foreground">
                Only submit recordings you have permission to process.
              </p>
            </label>
          )}
          {(textOperation ||
            operation === "search" ||
            operation === "analysis" ||
            operation === "realtime") && (
            <label className="block space-y-1 text-sm">
              <span>Maximum output tokens</span>
              <Input
                type="number"
                min={1}
                max={operation === "realtime" ? 512 : operation === "analysis" ? 2048 : 32768}
                value={maxOutput}
                disabled={busy}
                onChange={(event) => {
                  setMaxOutput(event.target.value);
                  setDispatched(false);
                  resetQuote();
                }}
              />
            </label>
          )}
          {operation === "analysis" && (
            <label className="block space-y-1 text-sm">
              <span>Project text file IDs (optional, up to four)</span>
              <Input
                value={analysisFileIds}
                disabled={busy}
                placeholder="Comma-separated file IDs"
                onChange={(event) => {
                  setAnalysisFileIds(event.target.value);
                  setDispatched(false);
                  resetQuote();
                }}
              />
              <p className="text-xs text-muted-foreground">
                Requires files scope. Expanded text must fit 16,000 bytes. This is a temporary,
                network-disabled analysis session.
              </p>
            </label>
          )}
          {operation === "search" && (
            <label className="block space-y-1 text-sm">
              <span>Maximum search calls</span>
              <select
                className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                value={maxSearchCalls}
                disabled={busy}
                onChange={(event) => {
                  setMaxSearchCalls(event.target.value);
                  setDispatched(false);
                  resetQuote();
                }}
              >
                {["1", "2", "3"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Only models with an approved, enabled search contract appear here.
              </p>
            </label>
          )}
          {textOperation && (
            <details className="min-w-0 space-y-2">
              <summary className="cursor-pointer text-sm">Advanced request options</summary>
              <label className="block space-y-1 text-sm">
                <span>Additional Responses JSON</span>
                <Textarea
                  rows={5}
                  className="w-full min-w-0 font-mono text-xs"
                  value={advanced}
                  disabled={busy}
                  placeholder="Additional JSON options"
                  onChange={(event) => {
                    setAdvanced(event.target.value);
                    setDispatched(false);
                    resetQuote();
                  }}
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Configure schemas, tools and files. Client code runs custom functions.
              </p>
            </details>
          )}
          {(acceptsImage || acceptsEdit) && (
            <label className="block min-w-0 space-y-1 text-sm">
              <span>
                {acceptsEdit ? "Source image for editing" : "Image input"} (optional, PNG up to 32
                KiB and 512 × 512)
              </span>
              <Input
                ref={mediaInput}
                type="file"
                accept="image/png"
                disabled={busy}
                onChange={(event) => {
                  setMediaFile(event.target.files?.[0] ?? null);
                  setDispatched(false);
                  resetQuote();
                }}
              />
            </label>
          )}
          {textOperation && efforts.length > 0 && (
            <label className="block space-y-1 text-sm">
              <span>Reasoning effort</span>
              <select
                className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                value={effort}
                disabled={busy}
                onChange={(event) => {
                  setEffort(event.target.value);
                  setDispatched(false);
                  resetQuote();
                }}
              >
                <option value="">Model default</option>
                {efforts.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          )}
          {operation === "images" && (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span>Size</span>
                <select
                  className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                  value={size}
                  disabled={busy}
                  onChange={(event) => {
                    setSize(event.target.value);
                    setDispatched(false);
                    resetQuote();
                  }}
                >
                  {["1024x1024", "1024x1536", "1536x1024"].map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-sm">
                <span>Quality</span>
                <select
                  className="block min-h-11 w-full min-w-0 rounded-full border border-input bg-background px-4 text-base md:text-sm"
                  value={quality}
                  disabled={busy}
                  onChange={(event) => {
                    setQuality(event.target.value);
                    setDispatched(false);
                    resetQuote();
                  }}
                >
                  {["low", "medium", "high"].map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                !enabled ||
                !token ||
                busy ||
                (operation === "agent-turns" ? !agentFields.agentId.trim() : !model) ||
                (acceptsAudio ? !mediaFile : !prompt.trim()) ||
                dispatched
              }
              onClick={() => void getQuote()}
            >
              Get price quote
            </Button>
            {busy && (
              <Button
                variant="outline"
                onClick={() => {
                  realtimeSession.current?.cancel();
                  realtimeSession.current?.close();
                  active.current?.abort();
                }}
              >
                Cancel request
              </Button>
            )}
            {dispatched && !busy && (
              <Button
                variant="outline"
                onClick={() => {
                  setDispatched(false);
                  resetQuote();
                }}
              >
                Start another request
              </Button>
            )}
          </div>
          {quote && (
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className="text-sm font-medium">
                Maximum charge: {quote.maximumCharge} {quote.currency} minor units
              </p>
              <p className="text-xs text-muted-foreground">
                Expires at {new Date(quote.expiresAt).toLocaleTimeString()}. Actual settled charges
                may be lower.
              </p>
              <Button disabled={busy || !enabled || !token} onClick={run}>
                Confirm and run paid request
              </Button>
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-5 rounded-[var(--kova-radius-panel)] border border-border p-4">
          <h2 className="font-semibold">Response</h2>
          {error && (
            <p role="alert" className="break-words text-sm text-destructive">
              {error}
            </p>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              Request in progress…
            </p>
          )}
          {busy && browserView && (
            <div className="space-y-3">
              <p className="break-all text-xs text-muted-foreground">{browserView.url}</p>
              <button
                type="button"
                className="relative block w-full overflow-hidden rounded-lg border"
                disabled={browserActionPending || computerPending}
                aria-label="Select a point on the current browser screenshot"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  setBrowserPoint({
                    x: Math.max(
                      0,
                      Math.min(839, Math.floor(((event.clientX - rect.left) / rect.width) * 840)),
                    ),
                    y: Math.max(
                      0,
                      Math.min(539, Math.floor(((event.clientY - rect.top) / rect.height) * 540)),
                    ),
                  });
                }}
              >
                <img
                  src={browserView.screenshot}
                  alt="Current isolated browser viewport"
                  className="block h-auto w-full"
                />
                {browserPoint && (
                  <span
                    className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary"
                    style={{
                      left: `${(browserPoint.x / 840) * 100}%`,
                      top: `${(browserPoint.y / 540) * 100}%`,
                    }}
                  />
                )}
              </button>
              <label className="block text-sm">
                Next approved URL
                <Input
                  value={browserNext}
                  onChange={(e) => setBrowserNext(e.target.value)}
                  disabled={browserActionPending || computerPending}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={browserActionPending || computerPending || !browserNext.trim()}
                  onClick={() => submitBrowserAction({ type: "navigate", url: browserNext.trim() })}
                >
                  Confirm navigation
                </Button>
                <Button
                  variant="outline"
                  disabled={browserActionPending || computerPending || !browserPoint}
                  onClick={() =>
                    browserPoint &&
                    submitBrowserAction({ type: "click", ...browserPoint, button: "left" })
                  }
                >
                  Confirm link click
                </Button>
                {[-480, 480].map((scroll_y) => (
                  <Button
                    key={scroll_y}
                    variant="outline"
                    disabled={browserActionPending || computerPending}
                    onClick={() =>
                      submitBrowserAction({ type: "scroll", x: 420, y: 270, scroll_x: 0, scroll_y })
                    }
                  >
                    {scroll_y < 0 ? "Scroll up" : "Scroll down"}
                  </Button>
                ))}
                <Button
                  variant="outline"
                  disabled={browserActionPending || computerPending}
                  onClick={() => submitBrowserAction({ type: "screenshot" })}
                >
                  Refresh view
                </Button>
                <Button
                  disabled={browserActionPending || computerPending}
                  onClick={() => submitBrowserAction({ type: "finish" })}
                >
                  Finish session
                </Button>
              </div>
              {models.some((item) => item.capability === "computer_use") && (
                <div className="space-y-3 rounded-lg border p-3">
                  <h3 className="text-sm font-medium">Computer proposal</h3>
                  <label className="block text-sm">
                    Computer model
                    <select
                      className="block min-h-11 w-full rounded-full border bg-background px-4"
                      value={computerModel}
                      disabled={computerPending || !!computerQuote || !!computerProposal}
                      onChange={(event) => setComputerModel(event.target.value)}
                    >
                      <option value="">Select a model</option>
                      {models
                        .filter((item) => item.capability === "computer_use")
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.id}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    Read-only UI task
                    <Textarea
                      value={computerTask}
                      disabled={computerPending || !!computerQuote || !!computerProposal}
                      onChange={(event) => setComputerTask(event.target.value)}
                    />
                  </label>
                  <Button
                    variant="outline"
                    disabled={
                      computerPending ||
                      browserActionPending ||
                      !computerTask.trim() ||
                      !computerModel ||
                      !!computerQuote ||
                      !!computerProposal
                    }
                    onClick={quoteComputer}
                  >
                    Get proposal price
                  </Button>
                  {computerQuote && (
                    <div className="space-y-2 text-sm">
                      <p>
                        Maximum additional charge: {computerQuote.currency}{" "}
                        {computerQuote.maximumCharge}
                      </p>
                      <Button
                        disabled={computerPending || browserActionPending}
                        onClick={proposeComputer}
                      >
                        Confirm paid proposal
                      </Button>
                    </div>
                  )}
                  {computerProposal && (
                    <div className="space-y-2 text-sm">
                      <p className="whitespace-pre-wrap break-words">{computerProposal.text}</p>
                      {computerProposal.action && (
                        <>
                          <pre className="whitespace-pre-wrap break-all text-xs">
                            {JSON.stringify(computerProposal.action, null, 2)}
                          </pre>
                          <Button
                            disabled={computerPending || browserActionPending}
                            onClick={() => {
                              if (computerProposal.action)
                                submitBrowserAction(computerProposal.action, "computer");
                            }}
                          >
                            Approve exact proposed action
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    A separate paid model request proposes one action on the current snapshot. The
                    session never executes that action without your confirmation.
                  </p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Only same-origin link clicks and read-only viewport operations are permitted.
              </p>
            </div>
          )}
          {audio && (
            <audio
              controls
              preload="none"
              src={audio}
              className="w-full"
              aria-label="AI-generated speech"
            />
          )}
          {images.map((src, index) => (
            <img
              key={index}
              src={src}
              alt={`Generated image ${index + 1}`}
              className="h-auto max-w-full rounded-lg"
            />
          ))}
          {output ? (
            <pre className="max-h-[32rem] max-w-full overflow-auto whitespace-pre-wrap break-all rounded-[var(--kova-radius-output)] bg-muted/40 p-4 text-xs">
              {output}
            </pre>
          ) : (
            !busy &&
            !error && (
              <p className="text-sm text-muted-foreground">Your response will appear here.</p>
            )
          )}
          {dispatched && (
            <p className="text-xs text-muted-foreground">
              Check request logs for confirmed settlement before repeating a paid request,
              especially after an error.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
