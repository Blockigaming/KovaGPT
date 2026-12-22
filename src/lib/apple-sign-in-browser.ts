import { browserKovaAuthMode } from "./kova-auth-browser";

type AppleCredential = {
  status: "authorized";
  identityToken: string;
  authorizationCode: string;
  displayName?: string;
};
type AppleBridge = {
  postMessage(message: Record<string, string>): Promise<AppleCredential | { status: "cancelled" }>;
};

export function nativeAppleSignInBridge(): AppleBridge | undefined {
  if (typeof window === "undefined" || browserKovaAuthMode() === "kova") return;
  return (window as Window & { webkit?: { messageHandlers?: { kovaAppleSignIn?: AppleBridge } } })
    .webkit?.messageHandlers?.kovaAppleSignIn;
}

export async function startNativeAppleSignIn(
  parentSignal: AbortSignal,
): Promise<{ status: "cancelled" } | { status: "signed-in" } | { status: "mfa" }> {
  if (!nativeAppleSignInBridge())
    throw new Error("Apple sign-in is available in the KovaGPT iOS app.");
  parentSignal.throwIfAborted();
  const runtime = await import("./apple-sign-in-browser-runtime").catch(() => {
    parentSignal.throwIfAborted();
    throw new Error("Apple sign-in could not load. Please try again.");
  });
  parentSignal.throwIfAborted();
  return runtime.startNativeAppleSignIn(parentSignal);
}
