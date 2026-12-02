import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ChevronRight, Globe } from "lucide-react";
import type { Activity } from "@/lib/chat-store";
import { useCloudBrowserPreview } from "@/hooks/use-cloud-browser-preview";
import type { BrowserActivityMetadata } from "@/lib/browser-activity-contract.mjs";
import {
  browserActivityIsFresh,
  normalizeBrowserActivity,
} from "@/lib/browser-activity-contract.mjs";
import { chatBrowserDestination } from "@/lib/chat-browser-policy.mjs";
import { cloudBrowserId } from "@/lib/cloud-browser-control";
import {
  getLiveBrowserActivity,
  subscribeToLiveBrowserActivity,
} from "@/lib/message-activity-list.mjs";
import "./response-files.css";

const CloudBrowserTakeover = lazy(() =>
  import("./CloudBrowserTakeover").then((module) => ({ default: module.CloudBrowserTakeover })),
);

const ManualCloudBrowser = lazy(() =>
  import("./ManualCloudBrowser").then((module) => ({ default: module.ManualCloudBrowser })),
);

function BrowserDestinationCard({ ownerId }: { ownerId: string }) {
  const [input, setInput] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const fallback = useRef<HTMLButtonElement>(null);
  const destination = chatBrowserDestination(input.trim());
  return (
    <div className="my-3">
      <form
        className="kova-browser-destination-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (destination) {
            fallback.current = trigger.current;
            setUrl(destination.href);
          }
        }}
      >
        <label className="text-sm font-medium">
          <span>Cloud Browser</span>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="https://example.com"
            aria-label="Website address"
            required
          />
        </label>
        <button ref={trigger} type="submit" disabled={!destination}>
          Open browser
        </button>
        <button
          type="button"
          onClick={(event) => {
            fallback.current = event.currentTarget;
            setUrl("https://www.google.com/");
          }}
        >
          Start on Google
        </button>
      </form>
      {url && (
        <Suspense fallback={<p role="status">Opening browser…</p>}>
          <ManualCloudBrowser
            ownerId={ownerId}
            url={url}
            onClose={() => {
              setUrl(null);
              requestAnimationFrame(() => fallback.current?.focus());
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

function TakeoverPreview({
  browser,
  ownerId,
  opened,
}: {
  browser: BrowserActivityMetadata;
  ownerId: string;
  opened: boolean;
}) {
  const url = useCloudBrowserPreview(
    opened || browser.requiresSignIn ? null : browser,
    opened || browser.requiresSignIn ? null : ownerId,
  );
  return (
    <span className="kova-response-browser-preview">
      {url ? (
        <img src={url} alt="" />
      ) : (
        <span className="kova-response-browser-preview-message">
          {opened ? "Browser open in workspace" : "No browser preview available"}
        </span>
      )}
      <span className="kova-response-browser-action">Take control</span>
    </span>
  );
}

export function ResponseBrowserCard({
  activities,
  ownerId,
  chatId,
  messageId,
  handoff,
  onResumeBrowser,
}: {
  activities?: Activity[];
  ownerId: string;
  chatId?: string | null;
  messageId: string;
  handoff?: boolean;
  onResumeBrowser?: (sessionId: string, followLinks?: boolean) => boolean;
}) {
  const live = useSyncExternalStore(
    subscribeToLiveBrowserActivity,
    () => {
      const live = getLiveBrowserActivity();
      return live?.principal === ownerId &&
        live.conversationId === chatId &&
        live.messageId === messageId
        ? live.activity
        : null;
    },
    () => null,
  );
  const activity =
    live ??
    activities
      ?.slice()
      .reverse()
      .find((row) => row.tool === "browser_interact" && row.browser);
  const browser = useMemo(() => normalizeBrowserActivity(activity?.browser), [activity?.browser]);
  const handoffDescriptionId = useId();
  const [openSession, setOpenSession] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!browser) return;
    setNow(Date.now());
    const expires = browser.expiresAt ?? browser.observedAt + 300_000;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [browser]);

  if (
    !browser ||
    !cloudBrowserId.test(browser.sessionId) ||
    browser.previewPath !== `/api/browser/preview/${browser.sessionId}`
  ) {
    return activities?.some((row) => row.tool === "browser_open_request") ? (
      <BrowserDestinationCard ownerId={ownerId} />
    ) : null;
  }

  if (!browserActivityIsFresh(browser, now) && openSession !== browser.sessionId)
    return <p className="my-3 text-sm">The Cloud Browser session has ended.</p>;

  return (
    <div className="my-3">
      {browser.requiresSignIn ? (
        <p className="mb-2 text-sm" id={handoffDescriptionId}>
          This page requests sign-in. Open the browser to see which actions are available.
        </p>
      ) : handoff ? (
        <p className="mb-2 text-sm" id={handoffDescriptionId}>
          Click <strong>Take control</strong> to open the browser workspace.
        </p>
      ) : null}
      <button
        ref={trigger}
        type="button"
        className="kova-response-browser-card"
        title={browser.hostname ?? "Active browser session"}
        aria-label="Take control"
        aria-expanded={openSession === browser.sessionId}
        aria-describedby={handoff || browser.requiresSignIn ? handoffDescriptionId : undefined}
        onClick={() => setOpenSession(browser.sessionId)}
      >
        <span className="kova-response-browser-card-header">
          <span className="kova-response-browser-icon">
            <Globe className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="kova-response-browser-availability" aria-hidden="true" />
          </span>
          <span className="kova-response-browser-details">
            <span className="kova-response-browser-title">Ready for you</span>
            <span className="kova-response-browser-subtitle">Kova's browser</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </span>
        <TakeoverPreview
          browser={browser}
          ownerId={ownerId}
          opened={openSession === browser.sessionId}
        />
      </button>
      {openSession === browser.sessionId && (
        <Suspense fallback={<p role="status">Opening browser…</p>}>
          <CloudBrowserTakeover
            key={browser.sessionId}
            browser={browser}
            autoTakeover
            ownerId={ownerId}
            description={activity?.label ?? "Cloud Browser"}
            onResume={
              chatId && onResumeBrowser
                ? (followLinks) => onResumeBrowser(browser.sessionId, followLinks)
                : undefined
            }
            onClose={() => setOpenSession(null)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
