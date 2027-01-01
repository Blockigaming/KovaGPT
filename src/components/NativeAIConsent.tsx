import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouterState } from "@tanstack/react-router";
import { useClerkSafe, useUser } from "@/components/auth/ClerkSafe";
import { useIOSApp } from "@/hooks/use-ios-app";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { nativeAIConsent, type NativeAIConsent as Consent } from "@/lib/native-ai-consent-client";
import { KOVA_NATIVE_AUDIO_INTERRUPTION } from "@/lib/kova-native";
import { toast } from "sonner";

type State = Consent | "unknown" | "loading" | null;
const Context = createContext<{ state: State; open: () => void } | null>(null);

export function NativeAIConsentProvider({ children }: { children: ReactNode }) {
  const ios = useIOSApp();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { isLoaded, user } = useUser();
  // Do not place a permission form on a CarPlay display. A driver can grant
  // permission from their iPhone, and every CarPlay AI request is still gated.
  const carPlay =
    typeof navigator !== "undefined" && /KovaGPTNative\/CarPlay(?:\s|$)/.test(navigator.userAgent);
  if (
    !ios ||
    !isLoaded ||
    !user?.id ||
    carPlay ||
    ["/privacy", "/terms", "/refund-policy", "/contact-support", "/help"].includes(pathname)
  )
    return children;
  return (
    <NativeAccountConsent key={user.id} owner={user.id}>
      {children}
    </NativeAccountConsent>
  );
}

function NativeAccountConsent({ owner, children }: { owner: string; children: ReactNode }) {
  const { signOut } = useClerkSafe();
  const [state, setState] = useState<State>("loading");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lifetime = useRef<AbortController | null>(null);
  const stateRef = useRef<State>("loading");
  const mutating = useRef(false);
  const generation = useRef(0);
  const update = useCallback((next: State) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const refresh = useCallback(
    async (signal: AbortSignal, showPrompt = true) => {
      const operation = ++generation.current;
      try {
        const result = await nativeAIConsent(owner, signal);
        if (signal.aborted || mutating.current || operation !== generation.current) return;
        const prior = stateRef.current;
        update(result);
        if (typeof prior === "object" && prior?.accepted && !result?.accepted) {
          window.dispatchEvent(new Event(KOVA_NATIVE_AUDIO_INTERRUPTION));
          window.location.reload();
          return;
        }
        if (showPrompt && result && !result.decided) setOpen(true);
      } catch {
        if (!signal.aborted && !mutating.current && operation === generation.current) {
          update("unknown");
          if (showPrompt) {
            setError(
              "AI permission status could not be verified. You can make your choice again or dismiss this dialog.",
            );
            setOpen(true);
          }
        }
      }
    },
    [owner, update],
  );
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void refresh(controller.signal);
    const foreground = () => {
      if (!mutating.current) void refresh(controller.signal);
    };
    window.addEventListener("kova-native-foreground", foreground);
    return () => {
      controller.abort();
      window.removeEventListener("kova-native-foreground", foreground);
    };
  }, [refresh]);
  async function submit(accepted: boolean) {
    if (!open || mutating.current || !lifetime.current || lifetime.current.signal.aborted) return;
    const controller = lifetime.current;
    mutating.current = true;
    generation.current++;
    setBusy(true);
    setError("");
    try {
      const previous = stateRef.current;
      const result = await nativeAIConsent(owner, controller.signal, accepted);
      if (controller.signal.aborted || !result || !result.decided || result.accepted !== accepted)
        return;
      update(result);
      setOpen(false);
      if (!accepted && typeof previous === "object" && previous?.accepted) {
        // Close in-flight voice sessions and browser-owned streams. A consent
        // revocation cannot retroactively retract an already transmitted request.
        window.dispatchEvent(new Event(KOVA_NATIVE_AUDIO_INTERRUPTION));
        window.location.reload();
      } else toast.success(accepted ? "AI processing allowed." : "AI processing remains off.");
    } catch {
      if (!controller.signal.aborted) setError("Your choice could not be verified. Try again.");
    } finally {
      if (!controller.signal.aborted) {
        mutating.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <Context.Provider
      value={{
        state,
        open: () => {
          setError("");
          setOpen(true);
        },
      }}
    >
      {state === "loading" ? (
        <main className="kova-state-screen" aria-busy="true">
          <section className="kova-state-panel">
            <p>Checking AI permission…</p>
          </section>
        </main>
      ) : state === "unknown" ? (
        <main className="kova-state-screen">
          <section className="kova-state-panel">
            <h1>AI permission unavailable</h1>
            <p>Your workspace is paused until your permission status can be verified.</p>
            <Button
              onClick={() => {
                if (lifetime.current) void refresh(lifetime.current.signal);
              }}
            >
              Try again
            </Button>
            <Button variant="outline" onClick={() => void signOut()}>
              Sign out
            </Button>
          </section>
        </main>
      ) : (
        children
      )}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!mutating.current) setOpen(next);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Allow third-party AI processing?</AlertDialogTitle>
            <AlertDialogDescription>
              When you use AI features, your prompts, relevant chats, selected files, images, search
              queries, recordings and connected content you choose to use may be shared with OpenAI
              or Microsoft Azure OpenAI, ElevenLabs for voice, and Firecrawl for web search. These
              providers process the information to deliver the requested features. Their retention
              and processing can differ. Only share information you are comfortable sending to them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="text-sm text-muted-foreground">
            You can decline and still use account, privacy and support controls. Change your choice
            in Settings, Data controls. Turning off permission also stops future AI processing by
            your saved scheduled tasks and background indexing, including web-created jobs on this
            account. Existing background work pauses while your choice is pending. Already submitted
            information cannot be recalled.
          </p>
          <p className="text-sm">
            <a href="/privacy" className="underline underline-offset-2">
              Privacy policy
            </a>
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void submit(false);
              }}
            >
              Do not allow
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void submit(true);
              }}
            >
              Allow AI processing
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Context.Provider>
  );
}

/** The existing Settings Data controls are always the revocation surface. */
export function NativeAIConsentSettings() {
  const context = useContext(Context);
  if (!context || context.state === null || context.state === "loading") return null;
  const status =
    context.state === "unknown"
      ? "Status unavailable"
      : context.state.accepted
        ? "Allowed"
        : "Not allowed";
  return (
    <div className="kova-settings-reference-row flex flex-wrap items-start justify-between gap-3 py-4">
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-sm font-medium">Third-party AI processing</div>
        <p className="mt-1 text-xs text-muted-foreground">
          {status}. Review or change permission for AI providers.
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={context.open}>
        Manage permission
      </Button>
    </div>
  );
}
