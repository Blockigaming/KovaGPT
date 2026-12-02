import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BrowserWorkspace } from "./BrowserWorkspace";
import { CloudBrowserTakeover } from "./CloudBrowserTakeover";
import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";
import {
  normalizeBrowserActivity,
  type BrowserActivityMetadata,
} from "@/lib/browser-activity-contract.mjs";
import { cloudBrowserId, type CloudBrowserFrame } from "@/lib/cloud-browser-control";

export function ManualCloudBrowser({
  ownerId,
  url,
  onClose,
}: {
  ownerId: string;
  url: string;
  onClose: () => void;
}) {
  const [session, setSession] = useState<{
    browser: BrowserActivityMetadata;
    frame: CloudBrowserFrame;
  } | null>(null);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    const unavailable = "Cloud Browser is temporarily unavailable. Try again shortly.";
    void (async () => {
      try {
        const response = await fetchWithTimeoutAuthenticated(
          "/api/browser/open",
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Kova-Owner": ownerId },
            body: JSON.stringify({ url }),
            signal: controller.signal,
          },
          25_000,
        );
        const body = await response.json();
        const browser = normalizeBrowserActivity(body.browser);
        if (controller.signal.aborted) return;
        if (
          !response.ok ||
          !browser?.previewPath ||
          !body.frame ||
          !cloudBrowserId.test(body.frame.id)
        )
          throw new Error(typeof body.error === "string" ? body.error : unavailable);
        setSession({ browser, frame: body.frame });
      } catch (failure) {
        if (controller.signal.aborted) return;
        const message = failure instanceof Error ? failure.message : unavailable;
        setError(message);
        toast.error(message);
      }
    })();
    return () => controller.abort();
  }, [ownerId, url, started]);

  if (session)
    return (
      <CloudBrowserTakeover
        browser={session.browser}
        initialFrame={session.frame}
        ownerId={ownerId}
        description="You are controlling the Cloud Browser."
        onClose={onClose}
        onCloseAutoFocus={(event) => event.preventDefault()}
      />
    );

  return (
    <BrowserWorkspace title="Cloud browser" onClose={onClose}>
      {!started ? (
        <div className="kova-browser-dormant">
          <div className="kova-browser-dormant-preview" aria-hidden="true">
            <div className="kova-browser-dormant-mark">
              <img src="/kova-logo.png" alt="" />
              <span>Z</span>
              <span>Z</span>
              <span>Z</span>
            </div>
          </div>
          <p>Computer is idle</p>
          <p className="text-sm text-muted-foreground">No browser session is running yet.</p>
          <button type="button" className="kova-browser-wake" onClick={() => setStarted(true)}>
            Click to wake
          </button>
        </div>
      ) : (
        <div className="kova-browser-dormant">
          <p role="status" className="text-muted-foreground">
            {error || "Opening Cloud Browser…"}
          </p>
          {error && (
            <button
              type="button"
              className="kova-browser-wake"
              onClick={() => {
                setError("");
                setStarted(false);
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
    </BrowserWorkspace>
  );
}
