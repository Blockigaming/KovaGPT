import { useState, useRef, useEffect, useId, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useUser, useClerkSafe } from "@/components/auth/ClerkSafe";
import { useTier } from "@/hooks/useTier";
import {
  CONSUMER_MODELS,
  DEFAULT_CONSUMER_MODEL,
  type ConsumerModel,
} from "@/lib/consumer-model-selection.mjs";
import { CAPABILITY_REGISTRY, type PublishedMode } from "@/lib/capability-registry";
import { safeBrowserStorage } from "@/lib/principal-browser-storage.mjs";
import {
  PUBLIC_MODEL_PROMPT_LIMIT,
  publicModelLaunchAllowed,
  writePublicModelLaunch,
} from "@/lib/public-model-launch.mjs";
import { NovaLogo } from "@/components/NovaLogo";
import "./public-try-kova.css";

export function PublicTryKova({
  model = CONSUMER_MODELS.find((entry) => entry.id === DEFAULT_CONSUMER_MODEL)!,
  configuration = CAPABILITY_REGISTRY.modesByTier.pro[0],
  example = "Explain a topic I am curious about.",
  search = false,
}: {
  model?: ConsumerModel;
  configuration?: PublishedMode;
  example?: string;
  search?: boolean;
}) {
  const { user, isLoaded, isSignedIn } = useUser();
  const { openSignIn } = useClerkSafe();
  const { tier, status } = useTier();
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const textareaId = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const label = search ? "web search" : model.label.replace(/^Kova /, "");
  const examplePrompt = search
    ? "Find recent information about a topic and cite the sources."
    : example;
  useEffect(() => {
    setError("");
  }, [model.id, configuration.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prompt.trim() || submitting.current) return;
    setError("");
    if (!isLoaded) {
      setError("Account is loading. Try again in a moment.");
      return;
    }
    if (!isSignedIn || !user?.id) {
      setError("Sign in to send this prompt. Your text stays here.");
      openSignIn();
      return;
    }
    if (status !== "ready") {
      setError("Your plan is not verified yet. Try again.");
      return;
    }
    const launch = {
      prompt,
      modelId: model.id,
      modeId: configuration.id,
      ...(search ? { tool: "web_search" as const } : {}),
    };
    if (!publicModelLaunchAllowed(launch, tier)) {
      setError(
        "Your current plan does not include this configuration. Choose an available configuration or compare plans.",
      );
      return;
    }
    submitting.current = true;
    setSending(true);
    const result = writePublicModelLaunch(
      safeBrowserStorage("sessionStorage"),
      user.id,
      launch,
      tier,
    );
    if (!result.ok) {
      submitting.current = false;
      setSending(false);
      setError("Could not transfer your prompt. Your text is still here.");
      return;
    }
    try {
      await navigate({ to: "/" });
    } catch {
      submitting.current = false;
      setSending(false);
      setError("Could not open KovaGPT. Try again.");
    }
  }
  return (
    <section className="public-try-kova" aria-label={`Try ${label}`}>
      <h2>Try {label}</h2>
      <div className="public-try-chat-pane">
        <div className="public-try-brand">
          <NovaLogo decorative className="public-try-logo" />
          <span>KovaGPT</span>
        </div>
        <div className="public-try-center">
          <div className="public-try-greeting">What can I help with?</div>
          <form className="public-try-composer" onSubmit={submit}>
            <label htmlFor={textareaId} className="public-try-sr-only">
              Type a prompt
            </label>
            <textarea
              ref={textarea}
              id={textareaId}
              name="prompt"
              placeholder={search ? "Search the web..." : "Ask anything"}
              value={prompt}
              rows={2}
              maxLength={PUBLIC_MODEL_PROMPT_LIMIT}
              onChange={(event) => setPrompt(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              disabled={sending}
              aria-label={`Message ${label}`}
            />
            <div className="public-try-composer-tools">
              <button
                type="button"
                className="public-try-plus"
                aria-label="Insert example prompt"
                title="Insert example prompt"
                disabled={
                  sending || prompt.length + examplePrompt.length + 2 > PUBLIC_MODEL_PROMPT_LIMIT
                }
                onClick={() => {
                  setPrompt((current) =>
                    current.trim() ? `${current.trimEnd()}\n\n${examplePrompt}` : examplePrompt,
                  );
                  textarea.current?.focus();
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
              <span
                className="public-try-pill"
                data-try-selection
                aria-label={search ? "Search enabled" : `${label} ${configuration.label}`}
              >
                {search ? (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
                    </svg>
                    Search
                  </>
                ) : (
                  <>
                    {label}
                    <span className="public-try-effort">{configuration.label}</span>
                  </>
                )}
              </span>
              <button
                className="public-try-send"
                type="submit"
                disabled={sending || !prompt.trim()}
                aria-label="Send prompt to KovaGPT"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 19V5m-6 6 6-6 6 6" />
                </svg>
              </button>
            </div>
            {error && (
              <p className="public-try-error" role="alert">
                {error}
              </p>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
