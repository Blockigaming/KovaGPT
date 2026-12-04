import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeOrganizationDomain } from "@/lib/organization-policy.mjs";

export const Route = createFileRoute("/enterprise-sso")({
  head: () => ({
    meta: [{ title: "Enterprise sign-in | KovaGPT" }, { name: "robots", content: "noindex" }],
  }),
  component: EnterpriseSso,
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { startEnterpriseSso } = await import("@/lib/enterprise-sso.server");
        return startEnterpriseSso(request);
      },
    },
  },
});

function EnterpriseSso() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <main className="mx-auto grid min-h-[60dvh] w-full max-w-md content-center gap-5 px-6 py-10">
      <h1 className="text-2xl font-semibold">Enterprise sign-in</h1>
      <p className="text-sm text-muted-foreground">
        Enter your work email to continue to your organization’s identity provider.
      </p>
      <form
        className="grid gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const domain = normalizeOrganizationDomain(email.split("@").at(-1));
            const { resolveLegacyAuthContext } = await import("@/integrations/supabase/client");
            const { getOAuthRedirectUri } = await import("@/lib/oauth-session");
            const context = await resolveLegacyAuthContext();
            const reply = await fetch("/enterprise-sso", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ domain }),
              signal: AbortSignal.timeout(12000),
            });
            const payload = await reply.json();
            if (!reply.ok || typeof payload.providerId !== "string")
              throw new Error("sso_unavailable");
            context.assertCurrent();
            const callback = new URL(getOAuthRedirectUri());
            callback.searchParams.set("return_to", "/organization");
            const { data, error } = await context.auth.signInWithSSO({
              providerId: payload.providerId,
              options: { redirectTo: callback.href, skipBrowserRedirect: true },
            });
            context.assertCurrent();
            if (error || !data?.url) throw new Error("sso_unavailable");
            const target = new URL(data.url);
            if (target.protocol !== "https:" || target.username || target.password)
              throw new Error("sso_redirect_invalid");
            window.location.assign(target.href);
            return;
          } catch {
            setError(
              "Enterprise sign-in could not start. Check your work email or contact your workspace administrator.",
            );
          }
          setBusy(false);
        }}
      >
        <label className="text-sm font-medium" htmlFor="work-email">
          Work email
        </label>
        <Input
          id="work-email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button disabled={busy} type="submit">
          {busy ? "Connecting…" : "Continue with SSO"}
        </Button>
      </form>
      <a
        href="/?sign-in=1"
        className="inline-flex min-h-11 w-fit items-center rounded-md px-1 text-sm font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        Back to log in
      </a>
    </main>
  );
}
