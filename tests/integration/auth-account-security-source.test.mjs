import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

async function readOptional(path, context) {
  try {
    return await read(path);
  } catch (error) {
    if (error?.code === "ENOENT") {
      context.skip(`sparse local audit checkout does not contain ${path}`);
      return null;
    }
    throw error;
  }
}

test("both server auth boundaries revalidate the user and enforce MFA before privileged access", async () => {
  const [apiAuth, middleware] = await Promise.all([
    read("src/lib/api-auth.server.ts"),
    read("src/integrations/supabase/auth-middleware.ts"),
  ]);
  assert.match(apiAuth, /auth\.getUser\(token\)/);
  assert.match(apiAuth, /auth\.getClaims\(token\)/);
  assert.match(apiAuth, /evaluateAuthenticatedUser/);
  assert.match(apiAuth, /mfa_required/);
  assert.match(middleware, /import \{ optionalUser \} from "@\/lib\/api-auth\.server"/);
  assert.match(middleware, /const auth = await optionalUser\(request\)/);
  assert.match(middleware, /if \(!auth\) failAuthentication\(401, "Unauthorized"\)/);
  assert.match(middleware, /if \(auth instanceof Response\)/);
  assert.doesNotMatch(middleware, /createClient/);
  const authoritativeUserCheck = apiAuth.indexOf("verifier.auth.getUser(token)");
  const privilegedClient = apiAuth.indexOf(
    "const admin = createAdminClient()",
    authoritativeUserCheck,
  );
  assert.ok(authoritativeUserCheck >= 0);
  assert.ok(privilegedClient > authoritativeUserCheck);
  const ownedSessionDigest = apiAuth.indexOf(
    "const sessionDigest = digestKovaToken(credential.token)",
  );
  const ownedSessionCheck = apiAuth.indexOf(
    "const principal = await resolveSession(sessionDigest)",
  );
  const ownedRejection = apiAuth.indexOf("if (!principal) return unauthorized(", ownedSessionCheck);
  const ownedToken = apiAuth.indexOf("signKovaCompatibilityJwt(principal)", ownedRejection);
  assert.ok(ownedSessionDigest >= 0);
  assert.ok(ownedSessionCheck > ownedSessionDigest);
  assert.ok(ownedRejection > ownedSessionCheck);
  assert.ok(ownedToken > ownedRejection);
  assert.ok(apiAuth.indexOf("supabaseAdmin: createAdminClient()") > ownedToken);
  assert.match(
    apiAuth,
    /revalidateSession: async \(\) => \{\s*const current = await resolveSession\(sessionDigest\)/,
  );
  assert.doesNotMatch(middleware, /Missing Supabase environment variable\(s\).*throw new Error/s);
  assert.ok(
    middleware.indexOf("const auth = await optionalUser(request)") <
      middleware.indexOf("return next("),
  );
});

test("browser auth gates aal1 sessions and keeps normal sign-out device-local", async () => {
  const [provider, browserAuth, challenge, panel, client] = await Promise.all([
    read("src/components/auth/ClerkSafe.tsx"),
    read("src/lib/kova-auth-browser.ts"),
    read("src/components/auth/MfaChallengeDialog.tsx"),
    read("src/components/MfaPanel.tsx"),
    read("src/integrations/supabase/client.ts"),
  ]);
  assert.match(provider, /getAuthenticatorAssuranceLevel\(\s*candidate\.access_token/);
  assert.match(provider, /nextLevel === "aal2"/);
  assert.match(provider, /setPendingMfaSession\(candidate\)/);
  assert.match(provider, /signOut\(\{ scope: "local" \}\)/);
  assert.match(browserAuth, /response\.status === 401[\s\S]*new KovaSessionRejectedError\(\)/);
  assert.match(
    provider,
    /isKovaSessionRejectedError\(error\)[\s\S]*setKovaSessionActive\(true\)[\s\S]*setUseLegacy\(false\)[\s\S]*setIsLoaded\(true\)/,
  );
  assert.match(challenge, /verifyLegacyAuthMfa\(/);
  assert.match(client, /verifyLegacyAuthMfa[\s\S]*challengeAndVerify\(/);
  assert.match(challenge, /\^\\d\{6\}\$/);
  assert.match(challenge, /expires_at: Math\.round\(Date\.now\(\) \/ 1000\) \+ data\.expires_in/);
  // The challenge result itself remains the session, while separate getSession
  // calls now prove the pending owner before listing its factors.
  assert.doesNotMatch(challenge.slice(challenge.indexOf("async function verify")), /data\.session/);
  assert.match(panel, /signOut\(\{ scope: "others" \}\)/);
  assert.match(panel, /const useKovaAuth = isKovaSessionActive\(\)/);
  assert.match(panel, /!useKovaAuth \? <PasskeyPanel \/> : null/);
  assert.match(panel, /kovaAuthJson\("\/api\/auth\/sessions\/revoke-others", \{\}\)/);
});

test("GitHub modal sign-in and passkey credential management retain their own capability gates", async () => {
  const [client, providers, support, dialog, panel] = await Promise.all([
    read("src/integrations/supabase/client.ts"),
    read("src/lib/auth-providers.ts"),
    read("src/lib/passkey-support.ts"),
    read("src/components/auth/AuthDialog.tsx"),
    read("src/components/PasskeyPanel.tsx"),
  ]);
  assert.match(client, /experimental: \{ passkey: true \}/);
  assert.match(providers, /passkeys_enabled/);
  assert.match(providers, /passkeys: bool\(data\.passkeys_enabled\)/);
  assert.match(providers, /bool\(data\.passkey_enabled\)/);
  assert.match(support, /typeof navigator\.credentials\?\.create === "function"/);
  assert.match(support, /typeof navigator\.credentials\?\.get === "function"/);
  assert.match(dialog, /providers\.resolved && providers\.github/);
  assert.match(dialog, /browserKovaAuthMode\(\) !== "kova"/);
  assert.match(dialog, /resolveLegacyAuthContext\(\)/);
  assert.match(dialog, /context\.assertCurrent\(\)/);
  assert.match(dialog, /provider: "github"/);
  assert.match(dialog, /disabled=\{loading \|\| !githubAvailable\}/);
  assert.doesNotMatch(dialog, /signInWithPasskey|Continue with a passkey/);
  assert.match(panel, /auth\.registerPasskey\(\)/);
  assert.match(panel, /auth\.passkey\.list\(\)/);
  assert.match(panel, /auth\.passkey\.update\(/);
  assert.match(panel, /auth\.passkey\.delete\(/);
  assert.match(panel, /providers\.resolved && providers\.passkeys/);
  assert.match(panel, /const canLoad = enabled;/);
  assert.doesNotMatch(panel, /const canLoad = enabled && supported/);
  assert.match(panel, /you can still review, rename, or remove registered/);
  assert.match(panel, /disabled=\{Boolean\(busy\) \|\| !supported\}/);
  assert.match(panel, /const mutationInFlight = useRef\(false\)/);
  assert.match(panel, /if \(mutationInFlight\.current\) return false/);
  assert.match(panel, /if \(!beginMutation\(editing\.id\)\) return/);
  assert.match(panel, /if \(!beginMutation\(id\)\) return/);
  assert.doesNotMatch(panel, /disabled=\{itemBusy \|\| !editing\.name\.trim\(\)\}/);
  assert.doesNotMatch(panel, /toast\.error\([^\n]*error\.message/);
});

test("recovery and OAuth flows avoid open redirects, query-token consumption, and ordinary-session password changes", async () => {
  const [oauth, reset, callback] = await Promise.all([
    read("src/lib/oauth-session.ts"),
    read("src/routes/reset-password.tsx"),
    read("src/routes/~oauth.callback.tsx"),
  ]);
  assert.match(oauth, /safeRelativeRedirect/);
  assert.match(oauth, /const accessToken = hash\.get\("access_token"\)/);
  assert.doesNotMatch(oauth, /const accessToken = getOAuthParam/);
  assert.match(
    reset,
    /completeOAuthSessionFromUrl\("password recovery", controller\.signal,\s*\{\s*recoveryOnly: true/,
  );
  assert.match(oauth, /options\.recoveryOnly && redirectType !== "recovery"/);
  assert.match(
    oauth,
    /options\.recoveryOnly && \(!restored \|\| !hasRecentPasswordRecoveryFlow\(restored\.user\.id\)\)/,
  );
  assert.match(reset, /current\.data\.session\?\.user\.id !== boundary\.userId/);
  assert.doesNotMatch(reset, /recoveryExpected\s*=\s*hasOAuthResponseInUrl/);
  assert.match(reset, /signOut\(\{\s*scope: "others"/);
  assert.doesNotMatch(callback, /setError\(message\)/);
});

test("account and memory mutations are bounded, no-store, and cross-site guarded", async () => {
  const [account, lifecycle, policy, workerRoute, worker, finalizer, memory] = await Promise.all([
    read("src/routes/api/account.ts"),
    read("src/lib/account-lifecycle-handlers.mjs"),
    read("src/lib/account-lifecycle-policy.mjs"),
    read("src/routes/api/internal/account-deletions.ts"),
    read("src/lib/account-deletion-worker.server.ts"),
    read("src/lib/account-deletion-finalizer.server.ts"),
    read("src/routes/api/memory.ts"),
  ]);
  assert.match(account, /makeAccountLifecycleHandlers\(\{ authenticate: requireUser \}\)/);
  assert.match(lifecycle, /readUtf8BodyBounded\(request, 1024\)/);
  assert.match(lifecycle, /media !== "application\/json"/);
  assert.match(lifecycle, /isCrossSiteMutation\(request\)/);
  assert.match(lifecycle, /request\.headers\.get\("X-Kova-Expected-User"\) !== auth\.userId/);
  assert.match(lifecycle, /body\.confirmation !== "DELETE"/);
  assert.match(lifecycle, /DELETE: \(\{ request \}\) => handler\(request, "schedule"\)/);
  assert.match(lifecycle, /PATCH: \(\{ request \}\) => handler\(request, "recover"\)/);
  assert.match(lifecycle, /scheduleAccountPolicyDeletion\(auth\.supabaseAdmin, auth\.userId\)/);
  assert.match(lifecycle, /recoverAccountPolicy\(auth\.supabaseAdmin, auth\.userId\)/);
  assert.match(lifecycle, /action === "schedule" \? 202 : 200/);
  assert.match(lifecycle, /billingChanged: false/);
  assert.match(lifecycle, /"Cache-Control": "no-store"/);
  assert.doesNotMatch(account + lifecycle, /deleteUser|retireStripe|finalizeAccountAfterRecovery/);
  assert.doesNotMatch(account + lifecycle, /error instanceof Error \? error\.message/);
  assert.match(policy, /ACCOUNT_RECOVERY_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(policy, /"kova_policy_due_deletions"/);
  assert.match(policy, /"kova_policy_begin_finalization"/);
  assert.match(workerRoute, /runtimeEnv\("ACCOUNT_DELETION_WORKER_SECRET"\)/);
  assert.doesNotMatch(workerRoute, /runtimeEnv\("SCHEDULED_TASK_SECRET"\)/);
  assert.match(worker, /runAccountPolicyFinalizerBatch\(/);
  assert.match(worker, /finalizeAccountAfterRecovery\(/);
  assert.match(
    finalizer,
    /confirmAccountFinalization\(auth\.supabaseAdmin, auth\.userId, claim\.attemptId\)/,
  );
  assert.match(finalizer, /auth\.supabaseAdmin\.auth\.admin\.deleteUser\(auth\.userId\)/);
  assert.ok(
    finalizer.indexOf("confirmAccountFinalization(auth.supabaseAdmin") <
      finalizer.indexOf("auth.supabaseAdmin.auth.admin.deleteUser(auth.userId)"),
  );
  assert.equal(
    memory.match(/isCrossSiteMutation\(request, azureStagingMutationOrigin\(request\)\)/g)?.length,
    2,
  );
  assert.match(
    memory,
    /deleteChatMemory\(caller\.auth\.supabaseAdmin, caller\.auth\.userId, chatId\)/,
  );
});

test("auth UI does not enumerate duplicate signups or expose raw provider errors", async () => {
  const [dialog, forgot, mfa, settings, emailChange] = await Promise.all([
    read("src/components/auth/AuthDialog.tsx"),
    read("src/components/auth/ForgotPasswordDialog.tsx"),
    read("src/components/MfaPanel.tsx"),
    read("src/components/SettingsDialog.tsx"),
    read("src/components/EmailChangeForm.tsx"),
  ]);
  assert.doesNotMatch(dialog, /Already registered/);
  assert.doesNotMatch(dialog, /error\.message/);
  assert.doesNotMatch(dialog, /auth\.resend/);
  assert.doesNotMatch(dialog, /toast\.error\([^\n]*\.message/);
  assert.doesNotMatch(forgot, /toast\.error\(msg\)/);
  assert.doesNotMatch(mfa, /toast\.error\(\(e as Error\)\.message/);
  assert.doesNotMatch(settings, /onClick=\{\(\) => clerk\?\.openUserProfile\(\)\}/);
  assert.match(settings, /<EmailChangeForm key=\{userKey\} ownerId=\{userKey\}/);
  assert.match(emailChange, /principal\?\.accountId !== ownerId/);
  assert.match(emailChange, /"\/api\/auth\/change-email"/);
  assert.match(emailChange, /oldCode: oldCode\.trim\(\),\s*newCode: newCode\.trim\(\)/);
});

test("account deletion disclosures preserve the recovery window and retention exceptions", async () => {
  const settings = await read("src/components/SettingsDialog.tsx");
  const sections = settings.match(
    /<section\b[^>]*>\s*<h3>Account and data deletion<\/h3>[\s\S]*?<\/section>/g,
  );
  assert.equal(
    sections?.length,
    1,
    "The account-deletion notice remains in its named Settings section",
  );
  const notice = sections[0].replace(/\s+/g, " ");
  assert.match(
    notice,
    /Some billing, security, and backup records may be retained when required by law or operational policy\./,
  );
  assert.match(notice, /schedule deletion after a 30-day recovery window\./);
  assert.match(notice, /href="mailto:support@kovagpt\.com"/);
  assert.match(notice, /from the email connected to your account\./);

  assert.match(
    settings,
    /Legally required billing, security,\s+and backup records may be retained\./,
  );
  assert.match(settings, /requestAccountDeletion\(deletionUserKey, "DELETE"\)/);
  assert.match(settings, /requestAccountDeletion\(deletionUserKey, "PATCH"\)/);
  assert.match(
    settings,
    /Your account and data stay recoverable for 30 days before final deletion\./,
  );
  assert.match(settings, /Scheduling does not cancel billing or change your discount/);
});

test("RLS-facing library and project functions retain explicit ownership boundaries", async (context) => {
  const paths = [
    "src/lib/library.functions.ts",
    "src/lib/projects.functions.ts",
    "src/lib/project-workspace.functions.ts",
    "supabase/migrations/20260713010018_ae3321a8-3e87-46f9-9e37-867848dd48b6.sql",
  ];
  const sources = await Promise.all(paths.map((path) => readOptional(path, context)));
  if (sources.some((source) => source === null)) return;
  const [library, projects, workspace, migration] = sources;

  assert.match(library, /\.eq\("user_id", context\.userId\)/);
  assert.match(library, /const values = \{\s*user_id: context\.userId/s);
  assert.match(library, /\.insert\(\{\s*\.\.\.values,/s);
  assert.match(projects, /owner_id: context\.userId/);
  assert.match(projects, /middleware\(\[requireSupabaseAuth\]\)/);
  assert.match(workspace, /middleware\(\[requireSupabaseAuth\]\)/);
  assert.match(
    migration,
    /notes_select_members[\s\S]*is_project_member\(project_id, auth\.uid\(\)\)/,
  );
  assert.match(
    migration,
    /tasks_write_editors[\s\S]*can_edit_project\(project_id, auth\.uid\(\)\)/,
  );
  assert.match(
    migration,
    /project_id uuid NOT NULL REFERENCES public\.projects\(id\) ON DELETE CASCADE/,
  );
  assert.match(migration, /project_files_delete[\s\S]*can_edit_project/);
});

test("hosted recovery keeps the reset subtree mounted without changing ordinary principal keys", async () => {
  const provider = await read("src/components/auth/ClerkSafe.tsx");
  const hosted = provider.slice(provider.indexOf("function SupabaseClerkProvider("));
  assert.match(
    hosted,
    /window\.location\.pathname === "\/reset-password"\s*\? "hosted-password-recovery"\s*:\s*\(session\?\.user\.id \?\? "guest"\)/u,
  );
  const reset = await read("src/routes/reset-password.tsx");
  assert.match(reset, /current\.data\.session\?\.user\.id !== boundary\.userId/u);
  assert.match(reset, /boundary\.context\.assertCurrent\(\)/u);
});
