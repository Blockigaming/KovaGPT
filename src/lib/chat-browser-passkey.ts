import { cloudBrowserOrigin } from "./cloud-browser-rules.mjs";

// The site pairs the two browsers. Only a small identifier travels in the frame.
// Never accept a destination, challenge, session identifier or return URL from the page.
const paths = {
  passkey: "/login/passkey/device",
  device: "/login/device",
  activate: "/activate",
} as const;
export type DeviceLogin = keyof typeof paths | "local";

// A provider may opt in explicitly, or already offer a device sign-in link.
// Do not infer device authorization from a generic "Sign in" or "Activate" link.
const label =
  ':text-matches("^(sign in (on|with) another device|sign in with a passkey on another device|link (this|a) device)$", "i")';
export const deviceLoginMarker = [
  'a[rel~="kova-passkey-device"]',
  'a[href$="/login/device"]' + label,
  'a[href$="/activate"]' + label,
].join(", ");

export function deviceLoginDestination(siteOrigin: string | undefined, kind: DeviceLogin) {
  if (!siteOrigin || (kind !== "local" && !Object.hasOwn(paths, kind))) return;
  try {
    if (cloudBrowserOrigin(siteOrigin) === siteOrigin)
      return siteOrigin + (kind === "local" ? "/" : paths[kind]);
  } catch {
    return;
  }
}

export async function offeredDeviceLogin(page: import("playwright").Page, siteOrigin: string) {
  if (new URL(page.url()).origin !== siteOrigin) return;
  const links = page.locator(deviceLoginMarker).filter({ visible: true });
  const kind = await links.evaluateAll(
    (nodes, options) => {
      if (nodes.length !== 1 || location.origin !== options.origin) return;
      const link = nodes[0];
      if (!(link instanceof HTMLAnchorElement)) return;
      for (const [id, path] of Object.entries(options.paths)) {
        if (
          link.href === options.origin + path &&
          link.relList.contains("kova-passkey-device") === (id === "passkey")
        )
          return id as DeviceLogin;
      }
    },
    { origin: siteOrigin, paths },
  );
  if (kind && deviceLoginDestination(siteOrigin, kind)) return kind;
}
