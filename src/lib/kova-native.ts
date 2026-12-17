export const KOVA_NATIVE_AUDIO_INTERRUPTION = "kova-native-audio-interruption";
export const KOVA_NATIVE_OPEN_VOICE = "kova-native-open-voice";
export const KOVA_NATIVE_BACK = "kova-native-back";

type NativeMessage =
  | { action: "device-lock" | "notifications" | "haptic" }
  | { action: "appearance"; mode: "light" | "dark" | "system" }
  | { action: "watch-back"; active: boolean }
  | { action: "share"; text: string }
  | { action: "carplay-voice-state"; state: "listening" | "working" | "speaking" | "ended" }
  | {
      action:
        "voice-reply-begin" | "voice-reply-end" | "android-voice-start" | "android-voice-stop";
      id: string;
    };

type NativeWindow = Window & {
  webkit?: { messageHandlers?: { kovaNative?: { postMessage: (message: NativeMessage) => void } } };
  kovaNative?: { postMessage: (message: string) => void };
};

export function nativeKovaPlatform(): "ios" | "android" | null {
  if (typeof window === "undefined") return null;
  const native = window as NativeWindow;
  if (native.webkit?.messageHandlers?.kovaNative) return "ios";
  return native.kovaNative ? "android" : null;
}

export function sendNativeKovaMessage(message: NativeMessage) {
  const platform = nativeKovaPlatform();
  if (!platform) return false;
  const native = window as NativeWindow;
  try {
    if (platform === "ios") native.webkit!.messageHandlers!.kovaNative!.postMessage(message);
    else native.kovaNative!.postMessage(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

type NativeDictationHandler = {
  postMessage: (message: {
    action: "start" | "start-voice" | "finish" | "cancel" | "mute" | "unmute";
    id: string;
  }) => Promise<boolean>;
};

export function nativeDictationHandler(): NativeDictationHandler | undefined {
  const native = window as Window & {
    webkit?: { messageHandlers?: { kovaDictation?: NativeDictationHandler } };
  };
  return native.webkit?.messageHandlers?.kovaDictation;
}

/** iOS presentation only. The server still enforces every account and API permission. */
const IOS_ASSISTANT_PATHS = new Set([
  "",
  "apps",
  "audit-log",
  "auth",
  "brain",
  "contact-support",
  "context-packs",
  "discovery",
  "files",
  "finances",
  "goals",
  "help",
  "images",
  "inbox",
  "knowledge-graph",
  "kovas",
  "library",
  "login",
  "maps",
  "memory",
  "notifications",
  "omega",
  "organization",
  "privacy",
  "projects",
  "prompt-studio",
  "reset-password",
  "scheduled-tasks",
  "share-inbox",
  "signup",
  "sites",
  "study",
  "summary",
  "refund",
  "terms",
  "trusted-contacts",
  "work",
  "write",
  "oauth/consent",
  "~oauth/callback",
  "policies/privacy-policy",
  "policies/terms-of-use",
]);

export function isIOSAssistantPath(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname.startsWith("//")) return false;
  let path: string;
  try {
    path = decodeURIComponent(pathname).replace(/^\/+|\/+$/g, "");
  } catch {
    return false;
  }
  if (IOS_ASSISTANT_PATHS.has(path)) return true;
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return false;
  if (parts[0] === "help") return parts.length >= 2;
  if (parts[0] === "projects") {
    return parts.length === 2 || (parts.length === 4 && parts[2] === "chat");
  }
  if (parts[0] === "settings" || parts[0] === "share") return parts.length === 2;
  if (parts[0] === "api" && parts.length >= 3) {
    return ["auth", "private-files", "project-files", "v1"].includes(parts[1]);
  }
  return false;
}
