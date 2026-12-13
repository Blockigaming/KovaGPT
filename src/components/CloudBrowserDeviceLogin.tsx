import { deviceLoginDestination, type DeviceLogin } from "../lib/chat-browser-passkey";
import { Button } from "./ui/button";

export function CloudBrowserDeviceLogin({
  kind,
  siteOrigin,
  hostname,
}: {
  kind: DeviceLogin;
  siteOrigin?: string;
  hostname?: string;
}) {
  const destination = deviceLoginDestination(siteOrigin, kind);
  if (!destination || new URL(destination).hostname !== hostname) return null;
  return (
    <section aria-label="Passkey sign-in" className="space-y-2 border-b p-3 text-sm">
      <p className="break-words">
        Open <strong>{hostname}</strong> on this device and choose your passkey if offered. Only
        approve a session you started. Check the site and account, then return here and reload the
        cloud page if needed.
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
    </section>
  );
}
