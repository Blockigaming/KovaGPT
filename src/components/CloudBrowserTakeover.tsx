import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Plus, RefreshCw, X } from "lucide-react";
import { CloudBrowserDeviceLogin } from "./CloudBrowserDeviceLogin";
import { BrowserWorkspace } from "./BrowserWorkspace";
import { BrowserDormantScreen } from "./BrowserDormantScreen";
import { CloudBrowserPreview } from "./CloudBrowserPreview";
import { CloudBrowserViewport } from "./CloudBrowserViewport";
import { Button } from "@/components/ui/button";
import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";
import {
  browserActivityIsFresh,
  type BrowserActivityMetadata,
} from "@/lib/browser-activity-contract.mjs";
import {
  cloudBrowserTabLimit,
  sameShareableBrowserFrame,
  resolveCloudBrowserAddress,
  type CloudBrowserControl,
  type CloudBrowserFrame,
  type CloudBrowserSize,
} from "@/lib/cloud-browser-control";

export function CloudBrowserTakeover({
  browser,
  ownerId,
  description,
  onClose,
  onCloseAutoFocus,
  initialFrame,
  autoTakeover = false,
  onResume,
}: {
  browser: BrowserActivityMetadata;
  ownerId: string;
  description: string;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  initialFrame?: CloudBrowserFrame;
  autoTakeover?: boolean;
  onResume?: (followLinks?: boolean) => boolean;
}) {
  const [frame, setFrame] = useState<CloudBrowserFrame | null>(initialFrame ?? null);
  const [size, setSize] = useState<CloudBrowserSize>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [holding, setHolding] = useState(Boolean(initialFrame));
  const [address, setAddress] = useState("");
  const [addressError, setAddressError] = useState("");
  const [navigating, setNavigating] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const controller = useRef<AbortController | null>(null);
  const leaving = useRef(false);
  const acquired = useRef(Boolean(initialFrame));
  const pending = useRef(0);
  const refreshRequest = useRef<Promise<boolean> | null>(null);
  const refreshedFrame = useRef<CloudBrowserFrame | null>(null);
  const sharing = useRef(false);
  const [approvedProvider, setApprovedProvider] = useState<CloudBrowserFrame["identityRedirect"]>();
  const path = browser.previewPath;

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    return () => {
      abort.abort();
      if (initialFrame && acquired.current && !leaving.current) {
        void request({ kind: "release" }, true).catch(() => undefined);
      }
    };
    // The selected browser dialog is remounted for a new session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, path]);

  function request(action: CloudBrowserControl, keepalive = false) {
    if (!path || !/^\/api\/browser\/preview\/[0-9a-f-]{36}$/i.test(path))
      return Promise.reject(new Error("This browser session has ended."));
    return fetchWithTimeoutAuthenticated(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Kova-Owner": ownerId },
        body: JSON.stringify(action),
        cache: "no-store",
        keepalive,
        signal: keepalive ? undefined : controller.current?.signal,
      },
      10000,
    );
  }

  function send(action: CloudBrowserControl) {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || leaving.current) return Promise.resolve(false);
    if ((action.kind === "scroll" && pending.current >= 2) || pending.current >= 20)
      return Promise.resolve(false);
    pending.current++;
    const next = queue.current
      .then(async () => {
        if (signal.aborted || leaving.current) return false;
        try {
          const response = await request(action);
          const body = await response.json().catch(() => null);
          if (signal.aborted || leaving.current) return false;
          if (!response.ok || !body?.frame) {
            const text = body?.message ?? "This browser session has ended.";
            setMessage(text);
            if (response.status === 404 || response.status === 403) {
              setFrame(null);
              setHolding(false);
            }
            return false;
          }
          setMessage("");
          refreshedFrame.current = body.frame as CloudBrowserFrame;
          setFrame(refreshedFrame.current);
          return true;
        } catch {
          if (!signal.aborted && !leaving.current)
            setMessage("Cloud Browser could not complete that action.");
          return false;
        }
      })
      .finally(() => pending.current--);
    queue.current = next;
    if (action.kind === "frame") refreshRequest.current = next;
    return next;
  }

  useEffect(() => {
    if (!frame || !holding || frame.sleeping || navigating) return;
    const needsResize = size && (size.width !== frame.width || size.height !== frame.height);
    const refreshFrame = () => {
      if (document.visibilityState === "visible" && !sharing.current && !pending.current)
        void send({ kind: "frame", ...size });
    };
    const refresh = window.setTimeout(refreshFrame, needsResize ? 100 : 2500);
    document.addEventListener("visibilitychange", refreshFrame);
    return () => {
      window.clearTimeout(refresh);
      document.removeEventListener("visibilitychange", refreshFrame);
    };
    // The next rendered frame schedules a fresh passive refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, holding, size, message, navigating]);

  async function takeOver() {
    if (busy || holding) return;
    setBusy(true);
    acquired.current = true;
    setMessage("");
    const success = await send({ kind: "takeover" });
    if (!leaving.current && !controller.current?.signal.aborted) setHolding(success);
    setBusy(false);
  }

  useEffect(() => {
    if (!autoTakeover || initialFrame) return;
    const start = window.setTimeout(() => void takeOver(), 0);
    return () => window.clearTimeout(start);
    // A remount acquires the same owner-bound lease. Retries remain explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTakeover, initialFrame, ownerId, path]);

  async function navigate(action: CloudBrowserControl) {
    if (navigating || !holding) return;
    setAddressError("");
    setNavigating(true);
    const succeeded = await send(action);
    if (action.kind === "approve-identity-redirect") {
      setApprovedProvider(
        succeeded && action.redirectId === frame?.identityRedirect?.id
          ? frame.identityRedirect
          : undefined,
      );
    } else if (action.kind === "dismiss-identity-redirect") setApprovedProvider(undefined);
    if (!leaving.current) setNavigating(false);
  }

  const hostname = frame?.siteOrigin ? new URL(frame.siteOrigin).hostname : browser.hostname;
  const identityRedirect = frame?.identityRedirect;
  const canSharePage =
    hostname === browser.hostname &&
    !identityRedirect &&
    !frame?.deviceReviewId &&
    (!frame?.deviceLogin || frame.deviceLogin === "local");

  function submitAddress() {
    if (!hostname || identityRedirect) return;
    const destination = resolveCloudBrowserAddress(hostname, address);
    if (!destination) {
      setAddressError("Enter an address on this site or a path beginning with /.");
      return;
    }
    void navigate({
      kind: "navigate",
      path: destination.pathname + destination.search + destination.hash,
    });
  }

  function close(release: boolean) {
    leaving.current = true;
    if (release && acquired.current) void request({ kind: "release" }, true).catch(() => undefined);
    onClose();
  }

  async function resume(followLinks = false) {
    if (sharing.current || leaving.current) return;
    if (!onResume || !holding || navigating || !canSharePage || !frame || frame.sleeping) {
      setMessage("Finish the current browser action before continuing.");
      return;
    }
    // A passive screenshot can be in flight when the owner clicks Share.
    // Only carry consent across an unchanged frame, never across user input.
    if (pending.current > 0) {
      const refresh = refreshRequest.current;
      if (!refresh || pending.current !== 1 || queue.current !== refresh) {
        setMessage("Finish the current browser action before continuing.");
        return;
      }
      const signal = controller.current?.signal;
      sharing.current = true;
      const ok = await refresh;
      sharing.current = false;
      if (!signal || signal.aborted || leaving.current || !ok) return;
      if (queue.current !== refresh || !sameShareableBrowserFrame(frame, refreshedFrame.current)) {
        setMessage("The page changed. Review it before sharing again.");
        return;
      }
    }
    if (onResume(followLinks)) close(false);
    else setMessage("Finish the current chat request before sharing this page.");
  }

  const tabIds = frame?.tabIds ?? [];
  const activeTabId = frame?.activeTabId;
  const sleeping = frame?.sleeping === true;
  return (
    <BrowserWorkspace
      title="Cloud browser"
      description={frame ? undefined : description}
      overlayHeader={Boolean(frame && !sleeping)}
      onClose={() => close(Boolean(initialFrame))}
      onCloseAutoFocus={onCloseAutoFocus}
      onEscapeKeyDown={(event) => {
        if (
          event.target instanceof HTMLTextAreaElement &&
          event.target.classList.contains("kova-cloud-browser-keyboard")
        )
          event.preventDefault();
      }}
      actions={
        holding ? (
          <>
            {!sleeping && (
              <button
                type="button"
                className="kova-browser-workspace-close"
                aria-label="Pause browser"
                title="Pause browser"
                disabled={navigating}
                onClick={() => void navigate({ kind: "sleep" })}
              >
                <Pause aria-hidden="true" />
              </button>
            )}
            <Button type="button" variant="ghost" onClick={() => close(true)}>
              End browser session
            </Button>
          </>
        ) : browserActivityIsFresh(browser) ? (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void takeOver()}>
            {busy ? "Opening…" : "Take over"}
          </Button>
        ) : null
      }
    >
      {frame && holding && sleeping ? (
        <BrowserDormantScreen
          sleeping
          busy={navigating}
          onWake={() => void navigate({ kind: "wake" })}
        />
      ) : frame && holding ? (
        <>
          {identityRedirect && (
            <section
              className="space-y-2 border-b p-3 text-sm"
              aria-label="Review sign-in destination"
            >
              <p className="font-medium">This website wants to continue on another origin.</p>
              <p className="break-all font-mono">{identityRedirect.origin}</p>
              <p className="text-muted-foreground">
                Approve only if you recognize this sign-in provider. No request has been sent there.
              </p>
              <div className="kova-browser-share-actions">
                <Button
                  type="button"
                  disabled={navigating}
                  onClick={() =>
                    void navigate({
                      kind: "approve-identity-redirect",
                      redirectId: identityRedirect.id,
                    })
                  }
                >
                  Continue to this site
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={navigating}
                  onClick={() =>
                    void navigate({
                      kind: "dismiss-identity-redirect",
                      redirectId: identityRedirect.id,
                    })
                  }
                >
                  Stay here
                </Button>
              </div>
            </section>
          )}
          {tabIds.length > 0 && (
            <div className="kova-browser-tabstrip" role="group" aria-label="Browser tabs">
              {tabIds.map((id, index) => (
                <div
                  key={id}
                  className="kova-browser-tab"
                  data-active={id === activeTabId || undefined}
                >
                  <button
                    type="button"
                    aria-pressed={id === activeTabId}
                    disabled={navigating || Boolean(identityRedirect)}
                    onClick={() => void navigate({ kind: "switch-tab", tabId: id })}
                  >
                    Tab {index + 1}
                  </button>
                  <button
                    type="button"
                    aria-label={`Close tab ${index + 1}`}
                    disabled={navigating || Boolean(identityRedirect) || tabIds.length <= 1}
                    onClick={() => void navigate({ kind: "close-tab", tabId: id })}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                aria-label="New tab"
                title="Open another tab on this site"
                disabled={
                  navigating || Boolean(identityRedirect) || tabIds.length >= cloudBrowserTabLimit
                }
                onClick={() => void navigate({ kind: "new-tab" })}
              >
                <Plus aria-hidden="true" />
              </button>
            </div>
          )}
          <form
            className="kova-browser-navigation"
            onSubmit={(event) => {
              event.preventDefault();
              submitAddress();
            }}
          >
            <div className="kova-browser-navigation-buttons">
              <button
                type="button"
                aria-label="Go back"
                disabled={navigating || Boolean(identityRedirect)}
                onClick={() => void navigate({ kind: "back" })}
              >
                <ArrowLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Go forward"
                disabled={navigating || Boolean(identityRedirect)}
                onClick={() => void navigate({ kind: "forward" })}
              >
                <ArrowRight aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Reload page"
                disabled={navigating || Boolean(identityRedirect)}
                onClick={() => void navigate({ kind: "reload" })}
              >
                <RefreshCw aria-hidden="true" />
              </button>
            </div>
            <div className="kova-browser-address">
              <input
                type="text"
                inputMode="url"
                aria-label="Browser address"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={
                  hostname === "www.google.com"
                    ? "? Search Google, or enter an address"
                    : hostname || "Site address"
                }
                value={address}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setAddressError("");
                }}
                disabled={!hostname || navigating || Boolean(identityRedirect)}
              />
              <button
                type="submit"
                aria-label="Navigate to address"
                disabled={!address.trim() || !hostname || navigating || Boolean(identityRedirect)}
              >
                <ArrowUpRight aria-hidden="true" />
              </button>
            </div>
            {addressError && <p role="alert">{addressError}</p>}
          </form>
          {frame.deviceLogin && !identityRedirect && !navigating && (
            <CloudBrowserDeviceLogin
              kind={frame.deviceLogin}
              siteOrigin={frame.siteOrigin}
              hostname={browser.hostname}
              reviewId={frame.deviceReviewId}
              approvedProvider={approvedProvider}
              onRefresh={() => void navigate({ kind: "reload" })}
            />
          )}
          {onResume && canSharePage && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 text-sm">
              <p className="text-muted-foreground">
                Share the current page's visible text with Kova to continue your request. Finish
                signing in first.
              </p>
              <div className="kova-browser-share-actions">
                <Button
                  type="button"
                  disabled={navigating || Boolean(identityRedirect)}
                  onClick={() => void resume(false)}
                >
                  Share page and continue
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={navigating || Boolean(identityRedirect)}
                  onClick={() => void resume(true)}
                >
                  Share page and allow up to 3 reading steps
                </Button>
              </div>
            </div>
          )}
          <CloudBrowserViewport
            frame={frame}
            enabled={!navigating && !identityRedirect}
            onInput={(action) => void send(action)}
            onSizeChange={setSize}
          />
        </>
      ) : browserActivityIsFresh(browser) && !message ? (
        <div className="kova-browser-workspace-page">
          {autoTakeover || browser.requiresSignIn ? (
            <p className="kova-cloud-browser-status" role="status">
              Connecting to your browser…
            </p>
          ) : (
            <CloudBrowserPreview browser={browser} ownerId={ownerId} />
          )}
        </div>
      ) : (
        <p className="kova-cloud-browser-status" role="status">
          {message || "This browser session has ended."}
        </p>
      )}
      {frame && message && (
        <p className="kova-browser-action-error" role="alert">
          {message}
        </p>
      )}
    </BrowserWorkspace>
  );
}
