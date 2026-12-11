import { browserKovaAuthMode } from "@/lib/kova-auth-browser";
import { nativeKovaPlatform } from "@/lib/kova-native";

export type NativeHostedOAuthProvider = "google" | "github";
export type NativeHostedOAuthResult = { status: "signed-in" | "cancelled" };

/** Older native builds must fail visibly instead of opening an unusable web redirect. */
export function usesNativeHostedOAuth(): boolean {
  return nativeKovaPlatform() === "ios" && browserKovaAuthMode() !== "kova";
}

/** Load native PKCE and session verification only when a native sign-in starts. */
export async function startNativeHostedOAuth(
  provider: NativeHostedOAuthProvider,
  parentSignal: AbortSignal,
): Promise<NativeHostedOAuthResult> {
  parentSignal.throwIfAborted();
  const runtime = await import("./hosted-native-oauth-runtime");
  parentSignal.throwIfAborted();
  return runtime.startNativeHostedOAuth(provider, parentSignal);
}
