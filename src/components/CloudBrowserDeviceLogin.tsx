import { deviceLoginDestination, type DeviceLogin } from "../lib/chat-browser-passkey";
import { Button } from "./ui/button";

export function CloudBrowserDeviceLogin({
  kind,
  siteOrigin,
  hostname,
  reviewId,
  approvedProvider,
  onRefresh,
}: {
  kind: DeviceLogin;
  siteOrigin?: string;
  hostname?: string;
  reviewId?: string;
  approvedProvider?: { id: string; origin: string };
  onRefresh?: () => void;
}) {
  const destination = deviceLoginDestination(siteOrigin, kind);
  if (!destination) return null;
  const host = new URL(destination).hostname;
  if (reviewId) {
    if (reviewId !== approvedProvider?.id || approvedProvider.origin !== siteOrigin) return null;
  } else if (host !== hostname) return null;
  if (kind === "local")
    return (
      <details className="border-b px-3 py-2 text-sm">
        <summary className="cursor-pointer">Use a passkey on this device</summary>
        <p className="my-2 break-words">
          Open <strong>{host}</strong> in a new tab to sign in with your device. This sign-in stays
          on your device. It won’t sign in the cloud tab. To continue in Kova, copy the specific
          page text you want to share and paste it into your chat.
        </p>
        <Button asChild variant="outline">
          <a
            href={destination}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            Open site on this device
          </a>
        </Button>
      </details>
    );
  return (
    <section aria-label="Passkey sign-in" className="space-y-2 border-b p-3 text-sm">
      <p className="break-words">
        Open <strong>{host}</strong> on this device and choose your passkey if offered. Only approve
        a session you started. Check the site and account, then return here to check whether the
        cloud tab is signed in.
      </p>
      <Button asChild variant="outline">
        <a
          href={destination}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          {kind === "passkey" ? "Use a passkey" : "Sign in on this device"}
        </a>
      </Button>
      {onRefresh && (
        <Button type="button" variant="ghost" onClick={onRefresh}>
          Check sign-in
        </Button>
      )}
    </section>
  );
}
