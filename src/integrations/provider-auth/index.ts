import type { Provider, Session } from "@supabase/supabase-js";
import { supabase } from "../supabase/client";
import { startNativeHostedOAuth, usesNativeHostedOAuth } from "@/lib/hosted-native-oauth";

type OAuthProvider = "google" | "apple" | "microsoft";

type SignInOptions = {
  redirect_uri?: string;
  extraParams?: Record<string, string>;
  signal?: AbortSignal;
};

type OAuthResult =
  | {
      redirected: boolean;
      error?: undefined;
      data?: unknown;
      nativeResult?: "signed-in" | "cancelled";
    }
  | { redirected: false; error: Error; data?: unknown };

const providerMap: Record<OAuthProvider, Provider> = {
  google: "google",
  apple: "apple",
  microsoft: "azure",
};

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export const providerAuth = {
  auth: {
    signInWithOAuth: async (
      provider: OAuthProvider,
      opts?: SignInOptions,
    ): Promise<OAuthResult> => {
      const mappedProvider = providerMap[provider];
      try {
        if (usesNativeHostedOAuth()) {
          if (mappedProvider !== "google")
            throw new Error("This sign-in method is unavailable in the iOS app.");
          if (!opts?.signal) throw new Error("The sign-in request is no longer active.");
          const result = await startNativeHostedOAuth(mappedProvider, opts.signal);
          return { redirected: false, nativeResult: result.status };
        }
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: mappedProvider,
          options: {
            redirectTo: opts?.redirect_uri,
            scopes: opts?.extraParams?.scope,
            queryParams: opts?.extraParams,
          },
        });

        if (error) return { redirected: false, error: normalizeError(error), data };
        return { redirected: Boolean(data?.url), data };
      } catch (error) {
        return { redirected: false, error: normalizeError(error) };
      }
    },

    setSession: async (session: Session) => supabase.auth.setSession(session),
  },
};
